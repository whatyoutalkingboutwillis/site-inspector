/**
 * Finding a business's email addresses honestly, in one place.
 *
 * Three sources, in order of reliability:
 *   1. structured data — JSON-LD Organization/LocalBusiness `email`
 *   2. links and markup  — `mailto:` hrefs, Cloudflare-obfuscated `data-cfemail`
 *   3. visible text      — an address printed as plain text, no link at all
 *
 * Pure functions only: the collector runs inside the page and hands its raw
 * ingredients to the panel, which parses them here (and the unit tests pin it).
 */

/** Addresses that appear in page markup but belong to a platform, not a business. */
const JUNK_DOMAINS = new Set([
  "sentry.io", "sentry.wixpress.com", "sentry-next.wixpress.com", "wixpress.com",
  "example.com", "example.org", "example.net", "domain.com", "yourdomain.com",
  "your-domain.com", "email.com", "test.com", "site.com", "name.com", "company.com",
  "sentry-cdn.com", "googlemail.com.invalid",
]);
/** Automated senders — an address, but not one a person writes to. */
const JUNK_SENDER = /^(no-?reply|do-?not-reply|postmaster|abuse@|hostmaster@|webhook|bounce)/i;
const FILE_LIKE = /\.(png|jpe?g|gif|svg|webp|css|js|json|woff2?|ttf|ico|mp4|webm)$/i;

/** Scanning regex (global, for matchAll/match). */
export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+/g;
/** Validation regex — anchored and NOT global: a /g regex carries lastIndex
 *  between .test() calls and silently alternates between true and false. */
const EMAIL_VALID = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/** Keep the addresses a person would actually write to. */
export function isUsefulEmail(addr) {
  const a = String(addr || "").trim().replace(/^mailto:/i, "").split("?")[0].toLowerCase();
  if (!a || a.length > 254 || a.includes("..")) return false;
  const at = a.lastIndexOf("@");
  if (at < 1 || at === a.length - 1) return false;
  const domain = a.slice(at + 1);
  if (!domain.includes(".") || JUNK_DOMAINS.has(domain)) return false;
  if (FILE_LIKE.test(a) || JUNK_SENDER.test(a)) return false;
  if (/\.(?:local|invalid|test|example)$/.test(domain)) return false;
  return EMAIL_VALID.test(a);
}

/* ------------------------------------------------------------------ phones --
 * A phone number printed as plain text is the norm on hand-built sites: no
 * tel: link, no schema, just "786 442-1975" in a footer. North-American
 * numbers are formatted a dozen ways, so the scan is anchored on the shape
 * NNN-NNN-NNNN with any separator, then checked against NANP rules to keep
 * things like "2024-10-16" or a 10-digit order id out of the results.
 */
export const PHONE_RE = /(?:\+?1[\s.-]?)?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-](\d{4})(?!\d)/g;

/** Keep the numbers a person could actually dial. */
export function isUsefulPhone(candidate) {
  const s = String(candidate || "").trim();
  const digits = s.replace(/\D/g, "");
  if (digits.length !== 10 && digits.length !== 11) return false;
  const d = digits.length === 11 ? digits.slice(1) : digits;
  if (digits.length === 11 && digits[0] !== "1") return false;
  const area = d.slice(0, 3);
  const exch = d.slice(3, 6);
  // NANP: neither the area code nor the exchange may start with 0 or 1
  if (/^[01]/.test(area) || /^[01]/.test(exch)) return false;
  return true;
}

/** Display form: (786) 442-1975 — the way a person writes it. */
export function formatPhone(candidate) {
  const digits = String(candidate || "").replace(/\D/g, "");
  const d = digits.length === 11 ? digits.slice(1) : digits;
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(candidate || "");
}

/** Every useful number in a blob of visible text (JSON-LD excluded by caller). */
export function phonesFromText(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || "").matchAll(PHONE_RE)) {
    const raw = m[0].trim();
    if (!isUsefulPhone(raw)) continue;
    const digits = raw.replace(/\D/g, "").slice(-10);
    if (seen.has(digits)) continue;
    seen.add(digits);
    out.push({ number: digits, display: formatPhone(digits) });
  }
  return out;
}

/** Every useful number in a document: tel: links first, then plain text. */
export function phonesFromHtml(html) {
  const src = String(html || "");
  const found = [];
  const seen = new Set();
  const push = (raw) => {
    if (!isUsefulPhone(raw)) return;
    const digits = String(raw).replace(/\D/g, "").slice(-10);
    if (seen.has(digits)) return;
    seen.add(digits);
    found.push({ number: digits, display: formatPhone(digits) });
  };
  for (const m of src.matchAll(/(?:href|content)=["'"']tel:([^"'"']+)["'"']/gi)) push(m[1]);
  for (const p of phonesFromText(src)) push(p.number);
  return found;
}

/** Cloudflare "email protection": hex of (key byte + address bytes XOR key). */
export function decodeCfEmail(hex) {
  const clean = String(hex || "").replace(/[^0-9a-f]/gi, "");
  if (clean.length < 4 || clean.length % 2) return "";
  const bytes = clean.match(/../g).map((h) => parseInt(h, 16));
  const key = bytes[0];
  return bytes.slice(1).map((b) => String.fromCharCode(b ^ key)).join("");
}

/** Every useful address in a blob of visible text. */
export function emailsFromText(text) {
  const out = [];
  for (const m of String(text || "").match(EMAIL_RE) || []) {
    if (isUsefulEmail(m) && !out.includes(m.toLowerCase())) out.push(m.toLowerCase());
  }
  return out;
}

/**
 * Every useful address in a document (or a fetched page): structured data first,
 * then links, then obfuscated markup, then plain text.
 */
export function emailsFromHtml(html) {
  const src = String(html || "");
  const found = [];
  const push = (addr) => {
    const a = String(addr || "").replace(/^mailto:/i, "").split("?")[0].trim().toLowerCase();
    if (isUsefulEmail(a) && !found.includes(a)) found.push(a);
  };

  // 1. structured data
  for (const m of src.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (node) => {
        if (Array.isArray(node)) { node.forEach(walk); return; }
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node["@graph"])) node["@graph"].forEach(walk);
        if (typeof node.email === "string") push(node.email);
        Object.values(node).forEach((v) => { if (v && typeof v === "object") walk(v); });
      };
      walk(JSON.parse(m[1]));
    } catch (e) { /* the schema pane reports it */ }
  }

  // 2. mailto: links
  for (const m of src.matchAll(/mailto:([^"'>\s?]+)/gi)) push(decodeURIComponent(m[1]));

  // 3. Cloudflare-obfuscated addresses
  for (const m of src.matchAll(/data-cfemail=["']([0-9a-f]+)["']/gi)) push(decodeCfEmail(m[1]));

  // 4. plain text, with tags stripped so attributes cannot masquerade as text
  push(...emailsFromText(src.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")));
  return found;
}

/** URLs inside a sitemap, and whether it is an index of further sitemaps. */
export function parseSitemap(xml) {
  const src = String(xml || "");
  const urls = [...src.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].trim());
  return { urls, isIndex: /<sitemapindex/i.test(src), isSitemap: /<urlset/i.test(src) };
}

/** Paths that look like a person's contact details live here. Ordered: the
 *  page most likely to carry an address first. A business's terms page often
 *  prints the owner's address where the contact page only has a form. */
const CONTACT_PATHS = [
  /(contact|kontakt|contact-us|contactenos|reach-us|get-in-touch|hire-us)/i,
  /(about|team|company|who-we-are|impressum|imprint)/i,
  /(terms|privacy|legal|policy|disclaimer|licen[cs]e|faq|support|quote|estimate|service-?area|careers)/i,
];
/** Paths that are legal/administrative whatever else they mention:
 *  /about/privacy/cookies/ is a privacy page, not an About page. */
const LEGAL_PATH = /(terms|privacy|legal|policy|disclaimer|licen[cs]e|cookies|gdpr)/i;
/** Crawl noise: an email on a blog archive is not worth a request. */
const NOT_WORTH_FETCHING = /(\/(blog|news|category|tag|author|feed|page\/\d+|wp-json|wp-admin|comment)(\/|$)|\/\d{4}(\/|$))/i;
const MAX_CONTACT_PAGES = 6;

/**
 * Which of the site's own pages to read when hunting for an address: the links
 * on the page we are inspecting, plus whatever the site's sitemap lists — the
 * page's links rarely include the terms page that prints an owner's email.
 */
export function contactPageCandidates(hrefs, origin, sitemapUrls = []) {
  const pool = [];
  const seen = new Set();
  for (const href of [...(sitemapUrls || []), ...(hrefs || [])]) {
    try {
      const u = new URL(href, origin || undefined);
      if (origin && u.origin !== origin) continue; // never leave the site
      if (/\.(pdf|jpe?g|png|gif|svg|zip|docx?|xlsx?|mp4|webp|avif|xml|json|txt)$/i.test(u.pathname)) continue;
      if (NOT_WORTH_FETCHING.test(u.pathname)) continue;
      const key = u.origin + u.pathname.replace(/\/$/, "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      pool.push(u);
    } catch (e) { /* not a URL we can use */ }
  }
  const out = [];
  for (const [gi, re] of CONTACT_PATHS.entries()) {
    // the legal/privacy group is a long tail (/about/privacy/cookies/ …), so cap
    // it and prefer shallow paths: /terms beats /about/privacy/data-export/
    const cap = gi === CONTACT_PATHS.length - 1 ? 3 : MAX_CONTACT_PAGES;
    const depth = (u) => u.pathname.split("/").filter(Boolean).length;
    const matches = pool
      .filter((u) => re.test(u.pathname))
      // legal pages belong to the legal group even when they mention "about"
      .filter((u) => gi === CONTACT_PATHS.length - 1 || !LEGAL_PATH.test(u.pathname))
      .sort((a, b) => depth(a) - depth(b));
    let taken = 0;
    for (const u of matches) {
      if (out.length >= MAX_CONTACT_PAGES || taken >= cap) break;
      if (out.some((x) => x.href === u.href)) continue;
      out.push(u);
      taken += 1;
    }
    if (out.length >= MAX_CONTACT_PAGES) break;
  }
  // nothing linked and no sitemap? try the paths every business site has
  if (!out.length && origin) {
    for (const p of ["contact", "contact-us", "about", "terms", "privacy"]) {
      if (out.length >= MAX_CONTACT_PAGES) break;
      out.push(new URL(p, origin));
    }
  }
  return out.slice(0, MAX_CONTACT_PAGES).map((u) => u.href);
}

/** Merge address lists, keeping the first spelling seen and its sources. */
export function mergeEmails(entries) {
  const byAddress = new Map();
  for (const { emails, source } of entries) {
    for (const e of emails || []) {
      const key = String(e).toLowerCase();
      if (!byAddress.has(key)) byAddress.set(key, { email: key, sources: [] });
      const rec = byAddress.get(key);
      if (source && !rec.sources.includes(source)) rec.sources.push(source);
    }
  }
  return [...byAddress.values()];
}
