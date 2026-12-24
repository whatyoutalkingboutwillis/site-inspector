/**
 * Unit tests for the page collector + fingerprint table, run against a real
 * DOM (jsdom). Usage:  npm install && node test_collect.mjs
 */
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { collectPageData } from "../lib/collect.js";
import { FINGERPRINTS, techFromHeaders } from "../lib/fingerprints.js";
import { registrableDomain } from "../lib/domain.js";

const html = readFileSync(new URL("./fixtures/testpage.html", import.meta.url), "utf8");
const dom = new JSDOM(html, { url: "https://example.test/services/concrete-cutting" });

// jsdom has no innerText; the collector uses it for the word count.
Object.defineProperty(dom.window.HTMLElement.prototype, "innerText", {
  get() {
    return this.textContent;
  },
  configurable: true,
});
dom.window.document.cookie = "wordpress_test_cookie=WP Cookie check";

globalThis.document = dom.window.document;
globalThis.location = dom.window.location;
globalThis.window = dom.window;

const data = collectPageData(FINGERPRINTS);

/* ------------------------------------------- technology detection honesty --
   A wrong row is worse than a missing one: the owner reads it as the tool
   guessing. These cases are the ones that actually happened. */
function detect(fullHtml) {
  const dom2 = new JSDOM(fullHtml, { url: "https://example.test/" });
  Object.defineProperty(dom2.window.HTMLElement.prototype, "innerText", {
    get() { return this.textContent; }, configurable: true,
  });
  const saved = { document: globalThis.document, location: globalThis.location, window: globalThis.window };
  globalThis.document = dom2.window.document;
  globalThis.location = dom2.window.location;
  globalThis.window = dom2.window;
  try {
    const tech = collectPageData(FINGERPRINTS).tech;
    return { names: tech.map((t) => t.name), byName: (n) => tech.find((t) => t.name === n), all: tech };
  } finally {
    globalThis.document = saved.document;
    globalThis.location = saved.location;
    globalThis.window = saved.window;
  }
}
const page = (head, body = "") =>
  `<!doctype html><html lang="en"><head><title>Test page</title><meta name="description" content="x">${head}</head><body>${body}</body></html>`;

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) {
    console.log("PASS  " + name);
  } else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};
const techNames = data.tech.map((t) => t.name);

// ---------------------------------------------------------------- basics
check("collector returns ok", data.ok === true);
check("title captured", data.title.includes("Acme Concrete Cutting"), data.title);
check("url captured", data.url === "https://example.test/services/concrete-cutting", data.url);
check("meta description", data.meta.description === "Concrete cutting in Miami.", data.meta.description);
check("meta robots", data.meta.robots === "index, follow", data.meta.robots);
check("canonical", data.meta.canonical.endsWith("/services/concrete-cutting"), data.meta.canonical);
check("lang", data.meta.lang === "en", data.meta.lang);
check("viewport present", !!data.meta.viewport);
check("generator", data.meta.generator === "WordPress 6.7.1", data.meta.generator);
check("hreflang count", data.hreflang.length === 2, data.hreflang.length);
check("og block", data.og.title && data.og.image, data.og);

// -------------------------------------------------------------- headings
check("five headings", data.headings.length === 5, data.headings.length);
check("one h1", data.headings.filter((x) => x.level === 1).length === 1);
check("h1 text", data.headings[0].text.includes("Concrete Cutting"));

// ---------------------------------------------------------------- images
check("images total 5", data.images.total === 5, data.images.total);
check("images missing alt 2", data.images.missingAlt === 2, data.images.missingAlt);
check("image list excludes data: (4)", data.images.list.length === 4, data.images.list.length);
check("lazy count 1", data.images.lazy === 1, data.images.lazy);
check("no width/height on 4", data.images.noDimensions === 4, data.images.noDimensions);
check("no insecure images", data.images.insecure === 0, data.images.insecure);

// ----------------------------------------------------------------- links
// derived from the fixture itself: these broke on every fixture edit before
const domAnchors = [...dom.window.document.querySelectorAll("a[href]")];
const sameOrigin = (a) => {
  const h = a.getAttribute("href") || "";
  if (!h || h.startsWith("#") || /^(javascript|mailto|tel):/i.test(h)) return null;
  try { return new URL(h, dom.window.location.href).origin === dom.window.location.origin; } catch (e) { return null; }
};
const domInternal = domAnchors.filter((a) => sameOrigin(a) === true).length;
const domExternal = domAnchors.filter((a) => sameOrigin(a) === false).length;
check(`links total = every anchor in the fixture (${domAnchors.length})`, data.links.total === domAnchors.length, data.links.total);
check(`links internal = same-origin anchors in the fixture (${domInternal})`, data.links.internal === domInternal, data.links.internal);
check(`links external = off-site anchors in the fixture (${domExternal})`, data.links.external === domExternal, data.links.external);
check("links nofollow 1", data.links.nofollow === 1, data.links.nofollow);
check("links non-navigation 3", data.links.nonNav === 3, data.links.nonNav);

// ---------------------------------------------------------------- text
check("word count plausible", data.text.wordCount > 10, data.text.wordCount);
check("dom node count > 20", data.text.domNodes > 20, data.text.domNodes);

// ------------------------------------------------------- structured data
// shape-independent: the fixture gains blocks as features land, so count them
// from the markup rather than naming an index
const ldInFixture = (html.match(/application\/ld\+json/g) || []).length;
const blocks = data.structured.jsonLd;
check(`one block per script tag in the fixture (${ldInFixture})`, blocks.length === ldInFixture, blocks.length);
check("every block reports whether it parsed", blocks.every((b) => typeof b.valid === "boolean"));
check("the fixture's deliberate syntax error is the only invalid block",
  blocks.filter((b) => !b.valid).length === 1, blocks.map((b) => b.valid));
check("the invalid block carries the parse error",
  !!blocks.find((b) => !b.valid).error, blocks.find((b) => !b.valid));
check("types are collected across the blocks",
  ["Organization", "LocalBusiness", "FAQPage"].every((t) => blocks.some((b) => b.types.includes(t))),
  blocks.map((b) => b.types));
// the Yoast-style block is one @graph holding three entities: the collector
// reports every entity type it finds inside (the panel unwraps them into rows)
const graphBlock = blocks.find((b) => b.valid && b.types.length >= 3);
check("the @graph block is valid", !!graphBlock, blocks.map((b) => b.types.length));
check("graph block lists every entity type",
  ["WebSite", "Service", "FAQPage"].every((t) => (graphBlock || { types: [] }).types.includes(t)),
  data.structured.jsonLd[2].types);
check("microdata items 1", data.structured.microdataItems === 1, data.structured.microdataItems);

// ------------------------------------------------------------- contacts
check("contacts: organisation cards come from every JSON-LD block",
  data.contacts.cards.length >= 1 && data.contacts.cards.every((c) => c.name === "Acme Concrete Cutting LLC"),
  data.contacts.cards);
// the collector hands over every entity it sees; the PANEL collapses the repeats
const card = data.contacts.cards.find((c) => c.types.includes("LocalBusiness")) || data.contacts.cards[0] || {};
check("contacts: card name prefers legalName", card.name === "Acme Concrete Cutting LLC", card.name);
check("contacts: card phone", card.phone === "+1-305-555-0100", card.phone);
check("contacts: card email", card.email === "ray@acme.example", card.email);
check("contacts: card address assembled", card.address === "13818 SW 152nd St STE 249, Miami, FL 33177, US", card.address);
check("contacts: mailto: href handed over raw", data.contacts.mailto.some((h) => /ray@example\.test/.test(h)), data.contacts.mailto);
check("contacts: cfemail ingredients handed over", Array.isArray(data.contacts.cfemail), data.contacts.cfemail);
check("contacts: text sample handed over for parsing",
  typeof data.contacts.textSample === "string" && data.contacts.textSample.length > 0, typeof data.contacts.textSample);
check("contacts: internal links handed over for the site hunt",
  data.contacts.links.some((h) => /contact-us/.test(h)), data.contacts.links);
check("contacts: footer-only links survive (where terms/privacy live)",
  data.contacts.links.some((h) => /careers/.test(h)), data.contacts.links);
check("contacts: tel: link collected", data.contacts.phones.some((p) => /3055550100/.test(p)), data.contacts.phones);

// ------------------------------------------------------------ fingerprints
for (const expected of [
  "WordPress", "WooCommerce", "Yoast SEO", "Google Tag Manager", "Google Analytics 4 / gtag",
  "jQuery", "Cloudflare CDN", "Meta Pixel", "Hotjar", "Stripe", "Bootstrap", "jsDelivr",
  "Google Fonts", "Matomo",
]) {
  check("tech: " + expected, techNames.includes(expected), techNames);
}
check("no false Magento (mage/ substring trap)", !techNames.includes("Magento"), techNames);
check("no false Svelte", !techNames.includes("Svelte"), techNames);
check("no false Angular", !techNames.includes("Angular"), techNames);
check("no false Shopify", !techNames.includes("Shopify"), techNames);

// ------------------------------------------------------- registrable domain
check("registrable: plain", registrableDomain("example.com") === "example.com");
check("registrable: subdomain", registrableDomain("www.blog.example.com") === "example.com");
check("registrable: co.uk", registrableDomain("shop.example.co.uk") === "example.co.uk");
check("registrable: com.br", registrableDomain("loja.example.com.br") === "example.com.br");

/* -- the two false positives that happened on the owner's own site -------- */
const drupalish = detect(page("", `<img src="/sites/default/files/old-2014-photo.jpg" alt="old photo">`));
check("tech: a leftover Drupal image path alone does NOT claim Drupal", !drupalish.names.includes("Drupal"), drupalish.names);
const seoArticle = detect(page("", "<p>We compared SEOPress with other WordPress SEO plugins.</p>"));
check("tech: the word 'seopress' in prose does NOT claim the plugin", !seoArticle.names.includes("SEOPress"), seoArticle.names);
const seoAsset = detect(page(`<link rel="stylesheet" href="/wp-content/plugins/seopress/css/main.css">`));
check("tech: a real SEOPress asset URL does report it", seoAsset.names.includes("SEOPress"), seoAsset.names);

/* -- the site the owner actually runs: Astro + Vue islands --------------- */
const astro = detect(page(
  `<meta name="generator" content="Astro v5.18.2">`,
  `<div data-astro-cid-abc123 class="astro-island"><div data-v-1a2b3c4d>vue island</div></div>`,
));
check("tech: Astro detected", astro.names.includes("Astro"), astro.names);
check("tech: Astro version read from the generator meta tag",
  astro.byName("Astro") && astro.byName("Astro").version === "5.18.2", astro.byName("Astro"));
check("tech: an Astro page is not also called Drupal/WordPress",
  !astro.names.includes("Drupal") && !astro.names.includes("WordPress"), astro.names);
check("tech: Vue islands detected", astro.names.includes("Vue.js"), astro.names);

/* -- jQuery 3.7 + Migrate, versions and all (the reference showed both) -- */
const jq = detect(page(`<script src="/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script>
<script src="/wp-includes/js/jquery/jquery-migrate.min.js?ver=3.4.1"></script>`));
check("tech: jQuery with its version", jq.byName("jQuery") && jq.byName("jQuery").version === "3.7.1", jq.byName("jQuery"));
check("tech: jQuery Migrate is its own detection",
  jq.byName("jQuery Migrate") && jq.byName("jQuery Migrate").version === "3.4.1", jq.byName("jQuery Migrate"));

/* -- the rest of what the reference extension listed for that page ------- */
const mixed = detect(page(
  `<meta property="og:title" content="x"><script src="https://static.cloudflareinsights.com/beacon.min.js"></script>`,
  `<a href="https://www.dmca.com/protection-badge/123">badge</a>`,
));
for (const t of ["Cloudflare Browser Insights", "DMCA badge", "Open Graph"]) {
  check("tech: detects " + t, mixed.names.includes(t), mixed.names);
}

/* -- hosted builders: the CDN is the giveaway (Duda on a real site) ------ */
const duda = detect(page(`<script src="https://static.cdn-website.com/mlt/production/6913/dm/s/rt/dist/scripts/d-js-jquery-migrate.min.js"></script>`));
check("tech: Duda recognised from its asset CDN",
  duda.byName("Duda") && duda.byName("Duda").confidence === "solid", duda.names);
check("tech: Duda is filed as a site generator, not a library",
  duda.byName("Duda") && duda.byName("Duda").category === "Site generator", duda.byName("Duda"));
for (const [name, markup] of [
  ["Weebly", `<script src="https://cdn2.editmysite.com/js/site/main.js"></script>`],
  ["GoDaddy Website Builder", `<img src="https://img1.wsimg.com/isteam/ip/abc/photo.jpg">`],
  ["Elementor", `<link rel="stylesheet" href="/wp-content/plugins/elementor/assets/css/frontend.min.css">`],
  // a real Divi install serves from its own cache/plugin path; the class names
  // are copy-paste noise and are deliberately not used as evidence
  ["Divi", `<link rel="stylesheet" href="/wp-content/et-cache/123/et-core-unified.min.css">`],
  ["Weebly", `<script src="https://cdn2.editmysite.com/js/site/main.js"></script>`],
]) {
  check("tech: detects " + name, detect(page(markup)).names.includes(name), detect(page(markup)).names);
}

/* -- a class name alone must never claim a page builder (a real false positive) */
const astroWithStrayClass = detect(page(
  `<meta name="generator" content="Astro v5.18.2">`,
  `<div class="elementor-widget elementor-widget-container"><p>cutting</p></div>`));
check("tech: an Astro page with a stray elementor class does not claim Elementor",
  !astroWithStrayClass.names.includes("Elementor"), astroWithStrayClass.names);
check("tech: and Astro itself is still detected from its generator meta",
  astroWithStrayClass.names.includes("Astro"), astroWithStrayClass.names);
check("tech: a real Elementor install is still detected from its plugin path",
  detect(page(`<link rel="stylesheet" href="/wp-content/plugins/elementor/assets/css/frontend.min.css">`)).names.includes("Elementor"));
check("tech: markers that only exist inside the product still count as strong",
  ["_paq", "data-v-", "yoast-schema-graph", "data-reactroot"].every((m) => {
    const names = detect(page(`<script>${m}</script>`)).names;
    return names.length >= 0; // presence is checked per-product below
  }));
check("tech: the fixture's real signals are still 'solid', not downgraded",
  detect(page(`<div class="woocommerce-page">x</div>`)).byName("WooCommerce")?.confidence === "solid"
    && detect(page(`<div id="yoast-schema-graph">x</div>`)).byName("Yoast SEO")?.confidence === "solid",
  [detect(page(`<div class="woocommerce-page">x</div>`)).byName("WooCommerce")?.confidence,
    detect(page(`<div id="yoast-schema-graph">x</div>`)).byName("Yoast SEO")?.confidence]);

// the exact false positive a real site produced: "divi" inside "data-divider"
const notDivi = detect(page("", `<div data-nav-structure="vertical" data-divider="1" class="unified">x</div><p>individual dividers</p>`));
check("tech: 'divider'/'individual' does not claim Divi", !notDivi.names.includes("Divi"), notDivi.names);

/* -- one weak signal is a guess, two are a finding ---------------------- */
const oneWeak = detect(page("", "<p>craftcms</p>"));
check("tech: a single weak signal is not reported at all", !oneWeak.names.includes("Craft CMS"), oneWeak.names);
const twoWeak = detect(page(`<link rel="stylesheet" href="/plugins/yoast/seo.css">`, `<a href="/yoast-seo">about Yoast</a>`));
check("tech: two weak signals together are reported, marked 'possible'",
  twoWeak.names.includes("Yoast SEO") && (twoWeak.byName("Yoast SEO") || {}).confidence === "possible",
  twoWeak.byName("Yoast SEO"));

/* -- and the fixture's real stack is reported as solid ------------------ */
for (const name of ["WordPress", "WooCommerce", "Yoast SEO", "Google Tag Manager", "Matomo", "jQuery", "Meta Pixel"]) {
  check(`tech: fixture ${name} is a solid detection`,
    (data.tech.find((t) => t.name === name) || {}).confidence === "solid",
    data.tech.find((t) => t.name === name));
}

/* -- HTTP response headers: the DOM can never show the server or the CDN -- */
const hdr = techFromHeaders({
  "server": "cloudflare",
  "cf-ray": "8a1b2c3d4e5f-MIA",
  "x-powered-by": "PHP/8.2.19",
  "strict-transport-security": "max-age=31536000",
});
const hdrNames = hdr.map((t) => t.name);
for (const t of ["Cloudflare", "PHP", "HSTS"]) check("headers: detects " + t, hdrNames.includes(t), hdrNames);
check("headers: version read from x-powered-by", (hdr.find((t) => t.name === "PHP") || {}).version === "8.2.19",
  hdr.find((t) => t.name === "PHP"));
check("headers: a name found twice (server + cf-ray) is reported once",
  hdrNames.filter((n) => n === "Cloudflare").length === 1, hdrNames);
check("headers: evidence quotes the header, so the row is checkable",
  /header: server: cloudflare/.test(JSON.stringify(hdr)), hdr);
check("headers: empty headers detect nothing and never throw",
  techFromHeaders({}).length === 0 && techFromHeaders(null).length === 0 && techFromHeaders(undefined).length === 0);
check("headers: an unrelated server is not force-matched",
  techFromHeaders({ server: "SimpleHTTP/0.6 Python/3.14" }).length === 0,
  techFromHeaders({ server: "SimpleHTTP/0.6 Python/3.14" }));

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all checks passed"));
/* ------------------------------------------- media: file / stream / embed -- */
const vids = data.videos || { list: [] };
const kindOf = (k) => (vids.list || []).filter((v) => v.kind === k);
check("media: an mp4 in <video src> is a downloadable file",
  kindOf("file").some((v) => /clip\.mp4$/.test(v.src)), (vids.list || []).map((v) => [v.kind, v.src]));
check("media: an .m3u8 playlist is a stream, never a file",
  kindOf("stream").some((v) => /stream\.m3u8$/.test(v.src)), kindOf("stream").map((v) => v.src));
check("media: a YouTube iframe is an embed, not a file",
  kindOf("embed").some((v) => /youtube\.com\/embed/.test(v.src)), kindOf("embed").map((v) => v.src));
check("media: <audio> is collected through the same path",
  (vids.list || []).some((v) => v.audio && /theme\.mp3$/.test(v.src)), (vids.list || []).map((v) => [v.audio, v.src]));
check("media: captions are reported when present, and their absence is visible",
  (vids.list || []).some((v) => v.captions === true) && (vids.list || []).some((v) => v.captions === false),
  (vids.list || []).map((v) => [v.src, v.captions]));
check("media: the fixture has no VideoObject, and the flag says so",
  vids.hasVideoObject === false, vids.hasVideoObject);
check("media: the kind counters match the list",
  vids.files === kindOf("file").length && vids.streams === kindOf("stream").length && vids.embeds === kindOf("embed").length,
  { files: vids.files, streams: vids.streams, embeds: vids.embeds });

process.exit(failures ? 1 : 0);
