/**
 * Unit tests for lib/contacts.js — the address hunter, which runs over the page
 * being inspected and over the site's own contact pages.
 *   node test_contacts.mjs
 */
import {
  phonesFromText, phonesFromHtml, isUsefulPhone, formatPhone,
  decodeCfEmail, emailsFromText, emailsFromHtml, isUsefulEmail,
  contactPageCandidates, mergeEmails, parseSitemap,
} from "../lib/contacts.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------- Cloudflare obfuscated addresses */
// "sales@acme.example" XORed with key 0x5a — the same string sits in the fixture
const cf = "5a293b363f291a3b39373f74393537";
check("cfemail: decodes to the real address", decodeCfEmail(cf) === "sales@acme.com", decodeCfEmail(cf));
check("cfemail: tolerates uppercase + separators", decodeCfEmail(cf.toUpperCase()) === "sales@acme.com");
check("cfemail: rejects junk", decodeCfEmail("zz") === "" && decodeCfEmail("5") === "" && decodeCfEmail("") === "");

/* --------------------------------------------------------- plain text scan */
check("text: finds an address in prose",
  emailsFromText("write to info@acme.com for a quote").includes("info@acme.com"));
check("text: finds several", emailsFromText("a@one.com or b@two.com").length === 2);
check("text: dedupes", emailsFromText("x@a.com x@a.com").length === 1);
check("text: lowercase", emailsFromText("Info@Acme.COM").includes("info@acme.com"));

/* ------------------------------------------------------------ junk filters */
check("junk: platform noise rejected", !isUsefulEmail("logs@sentry.io") && !isUsefulEmail("a@sentry-next.wixpress.com"));
check("junk: placeholder domains rejected", !isUsefulEmail("info@example.com") && !isUsefulEmail("a@yourdomain.com"));
check("junk: file-like matches rejected", !isUsefulEmail("app@2x.png"));
check("junk: no-reply rejected", !isUsefulEmail("no-reply@acme.com"));
check("junk: localhost/invalid TLDs rejected", !isUsefulEmail("root@localhost.local") && !isUsefulEmail("a@thing.invalid"));
check("junk: real ones kept", isUsefulEmail("ray@concretecutting.miami") && isUsefulEmail("sales@acme.com"));
check("junk: malformed rejected", !isUsefulEmail("not-an-address") && !isUsefulEmail("@acme.com") && !isUsefulEmail("a@b"));

/* --------------------------------------------------------- whole documents */
const doc = `
  <script type="application/ld+json">{"@type":"Organization","name":"Acme","email":"schema@acme.com"}</script>
  <a href="mailto:link@acme.com?subject=hi">mail us</a>
  <a class="__cf_email__" data-cfemail="${cf}">[email protected]</a>
  <p>Office: office@acme.com</p>
  <script>var key="secret@tracker.sentry.io";</script>
  <style>body{background:url(a@b.png)}</style>
`;
const found = emailsFromHtml(doc);
check("html: finds schema, link, obfuscated and text addresses",
  ["schema@acme.com", "link@acme.com", "sales@acme.com", "office@acme.com"].every((e) => found.includes(e)), found);
check("html: ignores script and style noise", !found.some((e) => /sentry|\.png/.test(e)), found);
check("html: strips mailto query strings", !found.some((e) => e.includes("?")), found);
check("html: empty input safe", emailsFromHtml("").length === 0 && emailsFromHtml(null).length === 0);

/* ---------------------------------------------------------- page candidates */
const origin = "https://acme.example";
const hrefs = [
  "/contact-us/", "https://acme.example/about", "https://other.example/contact",
  "/blog/post", "mailto:x@acme.example", "#anchor", "/contact-us/", "/support/", "/team",
];
const cands = contactPageCandidates(hrefs, origin);
check("candidates: only same-site contact-ish pages", cands.every((u) => u.startsWith(origin)), cands);
check("candidates: never leaves the site", !cands.some((u) => u.includes("other.example")), cands);
check("candidates: never more than six pages", cands.length <= 6, cands.length);
check("candidates: deduped", new Set(cands).size === cands.length, cands);
check("candidates: keeps the interesting ones", cands.some((u) => /contact-us/.test(u)), cands);
check("candidates: falls back to guessed paths when nothing is linked",
  contactPageCandidates(["/blog"], "https://acme.example").length === 5, contactPageCandidates(["/blog"], "https://acme.example"));
check("candidates: no origin, no guessing", contactPageCandidates([], "").length === 0);

/* --------------------------------------------------------------- sitemaps */
const index = `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://acme.com/page-sitemap.xml</loc></sitemap>
  <sitemap><loc>https://acme.com/post-sitemap.xml</loc></sitemap>
</sitemapindex>`;
const urlset = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://acme.com/</loc></url>
  <url><loc>https://acme.com/terms/</loc></url>
</urlset>`;
const pIdx = parseSitemap(index);
check("sitemap: an index is recognised, with its children", pIdx.isIndex && pIdx.urls.length === 2, pIdx);
check("sitemap: a urlset is recognised", parseSitemap(urlset).isSitemap && parseSitemap(urlset).urls.length === 2);
check("sitemap: junk returns empty rather than throwing",
  parseSitemap("<html>nope</html>").urls.length === 0
  && parseSitemap(null).urls.length === 0 && parseSitemap(undefined).urls.length === 0);
check("sitemap: whitespace inside <loc> tolerated",
  parseSitemap("<urlset><url><loc> https://a.com/x </loc></url></urlset>").urls[0] === "https://a.com/x");

/* ---------------------------------- candidates: the pages worth reading next */
const sm = [
  "https://acme.com/blog/hello", "https://acme.com/2024/03/x", "https://acme.com/terms/",
  "https://acme.com/about/privacy/cookies/", "https://acme.com/legal/", "https://acme.com/contact/",
];
const picked = contactPageCandidates([], "https://acme.com", sm);
check("candidates: contact wins even when the sitemap lists it last",
  picked[0] === "https://acme.com/contact/", picked);
check("candidates: a terms page is considered at all (the ray@ case)",
  picked.some((u) => /terms/.test(u)), picked);
check("candidates: blog and date archives are skipped", !picked.some((u) => /blog|\/2024\//.test(u)), picked);
check("candidates: shallow legal pages beat deep ones",
  picked.indexOf("https://acme.com/legal/") < picked.indexOf("https://acme.com/about/privacy/cookies/"), picked);
check("candidates: never more than six pages", picked.length <= 6, picked.length);
check("candidates: sitemap URLs never leave the origin",
  picked.every((u) => u.startsWith("https://acme.com")), picked);

/* ---------------------------------------------------------------- merging */
const merged = mergeEmails([
  { emails: ["a@acme.example"], source: "structured data" },
  { emails: ["A@acme.example", "b@acme.example"], source: "page text" },
]);
check("merge: case-insensitive dedupe", merged.length === 2, merged);
check("merge: sources collected from every input", merged[0].sources.includes("structured data")
  && merged[0].sources.includes("page text"), merged[0]);
check("merge: empty input safe", mergeEmails([]).length === 0 && mergeEmails([{ emails: null }]).length === 0);

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all contact checks passed"));
/* ------------------------------------------------------------- phones ----- */
check("phones: '786 442-1975' printed as plain text is found",
  phonesFromText("Call Ray at 786 442-1975 today").some((p) => p.number === "7864421975"),
  phonesFromText("Call Ray at 786 442-1975 today"));
check("phones: the (xxx) yyy-zzzz form is found",
  phonesFromText("Office: (305) 555-0142").some((p) => p.number === "3055550142"));
check("phones: the same number in two formats collapses to one",
  phonesFromText("(888) 828-8646 or +1 888-828-8646").length === 1,
  phonesFromText("(888) 828-8646 or +1 888-828-8646"));
check("phones: a date is not a phone number", phonesFromText("updated 2026-10-16").length === 0);
check("phones: a 10-digit id with an impossible area code is rejected",
  phonesFromText("order 1234567890").length === 0);
check("phones: an exchange starting with 0 is rejected", !isUsefulPhone("305-012-3456"));
check("phones: a zip code is not a phone number", phonesFromText("Miami, FL 33177").length === 0);
check("phones: tel: links are read", phonesFromHtml('<a href="tel:+17864421975">call</a>')[0].number === "7864421975");
check("phones: tel: and text forms of one number are not duplicated",
  phonesFromHtml('<a href="tel:7864421975">c</a> 786 442-1975').length === 1);
check("phones: the display form is how a person writes it",
  formatPhone("17864421975") === "(786) 442-1975", formatPhone("17864421975"));

process.exit(failures ? 1 : 0);
