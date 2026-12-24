/**
 * Social profiles a business publishes — from the site's own links and from
 * `sameAs` in its structured data.
 *
 * Pure functions: the collector hands over raw anchors, the panel and the unit
 * tests resolve them here. No network, no vendor list, no icon downloads — each
 * platform carries a brand colour and a monogram so the pane can render a badge
 * without shipping (or fetching) a single brand asset.
 */

export const SOCIAL_SITES = [
  { id: "facebook", name: "Facebook", hosts: ["facebook.com", "fb.com", "fb.me"], color: "#1877f2", mark: "f",
    skip: /^\/(tr|plugins|sharer|dialog|share\.php|connect|login|privacy|policies|help|groups\/feed)/i },
  { id: "instagram", name: "Instagram", hosts: ["instagram.com", "instagr.am"], color: "#c13584", mark: "ig",
    skip: /^\/(p|reel|reels|explore|tv|stories)\//i },
  { id: "x", name: "X (Twitter)", hosts: ["twitter.com", "x.com"], color: "#0f1419", mark: "X",
    skip: /^\/(intent|share|home|search|hashtag|i\/)\b/i },
  { id: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be"], color: "#ff0033", mark: "▶",
    skip: /^\/(watch|embed|shorts|playlist|results)\b/i },
  { id: "linkedin", name: "LinkedIn", hosts: ["linkedin.com"], color: "#0a66c2", mark: "in",
    skip: /^\/(shareArticle|sharing|cws|feed)\b/i },
  { id: "tiktok", name: "TikTok", hosts: ["tiktok.com"], color: "#111827", mark: "tt", skip: null },
  { id: "pinterest", name: "Pinterest", hosts: ["pinterest.com", "pinterest.co.uk"], color: "#e60023", mark: "p",
    skip: /^\/(pin|search)\//i },
  { id: "yelp", name: "Yelp", hosts: ["yelp.com", "yelp.ca", "yelp.co.uk"], color: "#d32323", mark: "y",
    skip: /^\/(search|biz_attribute)\b/i },
  { id: "whatsapp", name: "WhatsApp", hosts: ["wa.me", "whatsapp.com", "api.whatsapp.com"], color: "#25d366", mark: "wa",
    skip: /^\/(send|share)\b/i },
  { id: "telegram", name: "Telegram", hosts: ["t.me", "telegram.me"], color: "#229ed9", mark: "tg", skip: null },
  { id: "threads", name: "Threads", hosts: ["threads.net"], color: "#101010", mark: "@", skip: null },
  { id: "github", name: "GitHub", hosts: ["github.com"], color: "#24292f", mark: "gh",
    skip: /^\/(features|pricing|login|search|orgs)\b/i },
  { id: "vimeo", name: "Vimeo", hosts: ["vimeo.com"], color: "#1ab7ea", mark: "v", skip: /^\/(channels|watch)\b/i },
  { id: "nextdoor", name: "Nextdoor", hosts: ["nextdoor.com"], color: "#8ed500", mark: "nd", skip: null },
  { id: "houzz", name: "Houzz", hosts: ["houzz.com"], color: "#4dbc15", mark: "hz", skip: null },
  { id: "angi", name: "Angi", hosts: ["angi.com", "angieslist.com"], color: "#ff6153", mark: "a", skip: null },
  { id: "trustpilot", name: "Trustpilot", hosts: ["trustpilot.com"], color: "#00b67a", mark: "tp", skip: null },
  { id: "bbb", name: "Better Business Bureau", hosts: ["bbb.org"], color: "#0f4f8f", mark: "bbb", skip: null },
  { id: "google-business", name: "Google Business Profile", hosts: ["g.page", "maps.app.goo.gl", "goo.gl"], color: "#4285f4", mark: "G", skip: null },
  { id: "snapchat", name: "Snapchat", hosts: ["snapchat.com"], color: "#f7c948", mark: "sc", skip: null },
];

const HOSTS = (() => {
  const map = new Map();
  for (const site of SOCIAL_SITES) for (const h of site.hosts) map.set(h, site);
  return map;
})();

/** The platform a URL belongs to, ignoring subdomains (www, m, business…). */
export function platformFor(href) {
  let u;
  try {
    u = new URL(href, "https://example.invalid");
  } catch (e) {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|business|web|link)\./, "");
  const site = HOSTS.get(host);
  if (!site) {
    // path-based matches (google.com/maps/…) need a second look
    for (const s of SOCIAL_SITES) {
      if (s.id === "google-business" && /^google\.[a-z.]+$/.test(host) && /^\/maps/.test(u.pathname)) {
        // /maps/search, /maps/@lat,lng and a bare /maps are searches or views,
        // not the business's own profile — the owner's link is /maps/place/…
        if (/^\/maps\/?$|^\/maps\/(search|dir)\b|^\/maps\/@/.test(u.pathname)) return null;
        return s;
      }
    }
    return null;
  }
  return site;
}

/** @handle-style label from a profile URL, when there is one to show. */
/**
 * A query is not a profile. Google/Yelp/etc. "search" URLs appear in footers,
 * widgets and sameAs lists, and listing them as the business's own profile is
 * simply wrong — the panel said "Google Business Profile @maps" because of this.
 */
export function isSearchUrl(href) {
  let u;
  try {
    u = href instanceof URL ? href : new URL(href, "https://example.invalid");
  } catch (e) {
    return false;
  }
  const p = u.pathname.toLowerCase();
  if (/\/(search|results|sr|find|explore)\/?$/.test(p)) return true;
  if (/\/maps\/(search|dir)\b/.test(p) || /^\/maps\/?$/.test(p)) return true;
  for (const key of ["q", "query", "search_query", "find_desc"]) if (u.searchParams.has(key)) return true;
  return false;
}

/** Business listings (GMB, Yelp, BBB…) — not social feeds, and shown apart. */
export const isListing = (platformOrName) => /google business|yelp|better business|\bbbb\b|angi|houzz|trustpilot|yellow ?pages?/i
  .test(String((platformOrName && platformOrName.name) || platformOrName || ""));

export function profileLabel(site, url) {
  try {
    const u = new URL(url, "https://example.invalid");
    const parts = u.pathname.split("/").filter(Boolean);
    if (!parts.length) return site.name;
    if (site.id === "whatsapp" && /^\+?\d[\d-]+$/.test(parts[0])) return "+" + parts[0].replace(/[^\d+]/g, "");
    if (site.id === "linkedin" && parts.length > 1) return parts[1];
    if (site.id === "youtube" && /^@/.test(parts[0])) return parts[0];
    if (parts[0] === "profile.php") return site.name;
    // platform path prefixes that are not part of the handle
    if (/^(pages|company|channel|c|user|in|b|biz|profile|people|store|shop)$/i.test(parts[0]) && parts[1]) return parts[1];
    return /^@/.test(parts[0]) ? parts[0] : "@" + parts[0];
  } catch (e) {
    return site.name;
  }
}

/** One anchor → one profile, or null when it is not a profile link at all. */
export function socialProfile(href, text = "") {
  const site = platformFor(href);
  if (!site) return null;
  try {
    const u = new URL(href, "https://example.invalid");
    if (site.skip && site.skip.test(u.pathname)) return null;   // share buttons, pixels, login walls
    if (isSearchUrl(u)) return null;                            // a search result is not a profile
    const clean = new URL(u.href);
    clean.hash = "";
    clean.search = "";
    const url = clean.href.replace(/\/$/, "");
    return {
      id: site.id,
      platform: site.name,
      color: site.color,
      mark: site.mark,
      url,
      handle: profileLabel(site, url),
      label: String(text || "").trim().slice(0, 60),
    };
  } catch (e) {
    return null;
  }
}

/**
 * Every profile in a list of anchors: [{ href, text }]. Deduped per platform +
 * path, first label wins so a site's own wording survives.
 */
export function socialFromLinks(links) {
  const out = [];
  const seen = new Set();
  for (const link of links || []) {
    const profile = socialProfile(link && (link.href || link.url), link && (link.text || link.label));
    if (!profile) continue;
    const key = profile.id + "|" + profile.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(profile);
  }
  return out;
}

/** `sameAs` entries from JSON-LD blocks — the most reliable source of all. */
export function socialFromHtml(html) {
  const src = String(html || "");
  const links = [];
  for (const block of src.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const m of block[1].matchAll(/"sameAs"\s*:\s*(\[[^\]]*\]|"[^"]*")/gi)) {
      const raw = m[1];
      for (const u of raw.matchAll(/"(https?:\/\/[^"]+)"/g)) links.push({ href: u[1], text: "" });
    }
  }
  // social links in the raw markup still count when a page renders its footer oddly
  for (const m of src.matchAll(/(?:href|content)=["'](https?:\/\/(?:www\.)?(?:facebook|instagram|twitter|x|youtube|linkedin|tiktok|pinterest|yelp|wa\.me|t\.me|threads|github|vimeo|nextdoor|houzz|angi|trustpilot|bbb|g\.page)\.[a-z.]+\/[^"']*)["']/gi)) {
    links.push({ href: m[1], text: "" });
  }
  return socialFromLinks(links);
}
