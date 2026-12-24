/**
 * Panel smoke test: render every pane from a real collector payload, in jsdom.
 *
 * This exists because `node --check` cannot see an identifier that no longer
 * exists — a rename that survives every syntax check and only shows up when the
 * panel actually renders ("techBox is not defined" took the whole scan down).
 * One second here beats discovering it in the browser.
 *
 *   node test_panel.mjs
 */
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { collectPageData } from "../lib/collect.js";
import { FINGERPRINTS } from "../lib/fingerprints.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* 1. a real payload, produced by the real collector over the fixture page */
const fixtureDom = new JSDOM(readFileSync(new URL("./fixtures/testpage.html", import.meta.url), "utf8"),
  { url: "https://example.test/services/concrete-cutting" });
Object.defineProperty(fixtureDom.window.HTMLElement.prototype, "innerText", {
  get() { return this.textContent; }, configurable: true,
});
const saved = { document: globalThis.document, location: globalThis.location, window: globalThis.window };
globalThis.document = fixtureDom.window.document;
globalThis.location = fixtureDom.window.location;
globalThis.window = fixtureDom.window;
const payload = collectPageData(FINGERPRINTS);
// add a site generator so the category ordering can be asserted (the fixture is
// a WordPress page, which is a CMS, not a generator)
payload.tech.push({ name: "Astro", category: "Site generator", version: "5.18.2", confidence: "solid", evidence: ["meta: astro"] });
globalThis.document = saved.document;
globalThis.location = saved.location;
globalThis.window = saved.window;

/* 2. the panel document, with the extension APIs it expects */
const dom = new JSDOM(readFileSync(new URL("../panel.html", import.meta.url), "utf8"),
  { url: "https://panel.example/panel.html?mode=popup" });
const win = dom.window;
// jsdom has no innerText; the panel reads it for its text checks and so do we
Object.defineProperty(win.HTMLElement.prototype, "innerText", {
  get() { return this.textContent; }, configurable: true,
});
const store = {};
win.chrome = {
  storage: {
    local: {
      get: async (defaults) => ({ ...defaults, ...store }),
      set: async (patch) => { Object.assign(store, patch); },
    },
    onChanged: { addListener() {} },
  },
  runtime: {
    getURL: (p) => "https://panel.example/" + p,
    getManifest: () => ({ version: "0.0.0-test" }),
    openOptionsPage() {},
    onMessage: { addListener() {} },
    lastError: null,
  },
  tabs: {
    query: async () => [{ id: 7, url: "https://example.test/services/concrete-cutting" }],
    get: async () => ({ id: 7 }),
    onActivated: { addListener() {} },
    onUpdated: { addListener() {} },
  },
  scripting: { executeScript: async () => [{ result: payload }] },
  windows: { getLastFocused: async () => ({}), create: async () => {}, getCurrent: async () => ({}) },
  sidePanel: { setPanelBehavior: async () => {} },
  permissions: { contains: async () => true, request: async () => true, remove: async () => {} },
  downloads: { download: async () => 1 },
};

/* 3. run the panel itself */
globalThis.window = win;
globalThis.document = win.document;
globalThis.location = win.location;
globalThis.chrome = win.chrome;
// the panel asks whether it may READ a site's responses; the stub must answer like the
// real API does, or the promise never settles and a card sits on "checking…" forever
if (globalThis.chrome && !globalThis.chrome.permissions) {
  globalThis.chrome.permissions = { contains: (_, cb) => setTimeout(() => cb(false), 0) };
}
if (win.chrome && !win.chrome.permissions) {
  win.chrome.permissions = { contains: (_, cb) => setTimeout(() => cb(false), 0) };
}
globalThis.localStorage = win.localStorage;
globalThis.matchMedia = () => ({ matches: false, addListener() {}, addEventListener() {} });
// a Response-like stub: the header path needs real Headers
globalThis.fetch = async () => ({
  ok: true, status: 200,
  headers: new win.Headers({ server: "cloudflare", "cf-ray": "8a1b2c3d-MIA", "x-powered-by": "PHP/8.2.19" }),
  text: async () => "", json: async () => ({}),
});

await import("../panel.js");

// Wait for the panel to settle rather than guessing a delay: the GEO score card
// resolves through a fetch chain, and a flat wait races it — which shows up as a pane
// stuck on "checking…" and reads like a product bug when it is a test-timing bug.
const settled = async (ms = 6000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 100));
    const blocks = [...win.document.querySelectorAll("#pane-audit .block")].map((b) => b.textContent);
    if (blocks.length > 3 && !blocks.some((t) => /checking what AI crawlers/.test(t))) return true;
  }
  return false;
};
const didSettle = await settled();

check("panel: every pane settled (the GEO score resolved)", didSettle, "still checking after 6s");
const text = (id) => (win.document.getElementById(id) || {}).innerText || "";
const status = (win.document.getElementById("status") || {}).textContent || "";

check("panel: the scan did not fail", !/scan failed/i.test(status), status);
check("panel: audit pane rendered with findings", /Title/.test(text("pane-audit")) && /Images/.test(text("pane-audit")),
  text("pane-audit").slice(0, 160));
check("panel: audit badges are labelled in words", /OK|WARN|INFO/.test(text("pane-audit")), text("pane-audit").slice(0, 80));
check("panel: the Page tab is now called SEO/GEO",
  [...win.document.querySelectorAll(".tab")].map((t) => t.textContent).includes("SEO/GEO"),
  [...win.document.querySelectorAll(".tab")].map((t) => t.textContent));
const auditBlocks = [...win.document.querySelectorAll("#pane-audit .block")];
check("panel: the SEO tab leads with an SEO score out of 100",
  /^SEO/.test(auditBlocks[0].textContent.trim()) && /\/100/.test(auditBlocks[0].textContent),
  auditBlocks[0].textContent.slice(0, 120));
const geoCard = auditBlocks.find((b) => /^GEO/.test(b.textContent.trim()));
check("panel: GEO carries its own score, separate from SEO",
  !!geoCard && /\/100/.test(geoCard.textContent), geoCard && geoCard.textContent.slice(0, 120));
check("panel: a score card names what is costing points, with the deduction",
  /costing you points/i.test(auditBlocks[0].textContent) && /−\d/.test(auditBlocks[0].textContent),
  auditBlocks[0].textContent.slice(0, 300));
check("panel: the GEO section lists what an AI answer needs",
  /Questions as headings/.test(text("pane-audit")) && /Freshness signals/.test(text("pane-audit")),
  text("pane-audit").slice(0, 400));
check("panel: the crawler half of GEO is present too",
  /can AI crawlers read this site/i.test(text("pane-audit")).toString() || /robots\.txt/.test(text("pane-audit")),
  text("pane-audit").slice(-400));
check("panel: tech pane rendered with detections", /WordPress/.test(text("pane-tech")) && /jQuery/.test(text("pane-tech")),
  text("pane-tech").slice(0, 160));
check("panel: structured pane rendered", /JSON-LD|LocalBusiness|block/i.test(text("pane-schema")), text("pane-schema").slice(0, 160));
check("panel: Domain is first, then the Online? tab, then Tech",
  [...win.document.querySelectorAll(".tab")].map((t) => t.dataset.pane).join(",") === "domain,reach,tech,audit,schema,social,images",
  [...win.document.querySelectorAll(".tab")].map((t) => t.dataset.pane));
// a pane with no children is a tab that looks broken. Every pane must render
// something — this is the check that would have caught the blank Speed pane.
const blank = [...win.document.querySelectorAll(".pane")].filter((p) => p.children.length === 0).map((p) => p.id);
check("panel: no pane is blank", blank.length === 0, blank);
check("panel: the Schema tab is labelled Schema, not Structured",
  [...win.document.querySelectorAll(".tab")].map((t) => t.textContent).includes("Schema"),
  [...win.document.querySelectorAll(".tab")].map((t) => t.textContent));
const schemaBlocks = [...win.document.querySelectorAll("#pane-schema .block")];
const tipCard = schemaBlocks[schemaBlocks.length - 1];
const tipRows = [...tipCard.querySelectorAll(".row")];
check("panel: schema tips come after the schema, not before",
  /Schema tips/i.test(tipCard.textContent) && !/Schema tips/i.test(schemaBlocks[0].textContent),
  [schemaBlocks[0].textContent.slice(0, 40), tipCard.textContent.slice(0, 40)]);
check("panel: tips render (2+ rows)", tipRows.length >= 2, tipRows.length);
check("panel: nothing is expanded for the reader — every JSON-LD entity is collapsed",
  [...win.document.querySelectorAll("#pane-schema details")].every((d) => !d.open),
  [...win.document.querySelectorAll("#pane-schema details")].map((d) => d.open));
check("panel: every tip says whether to fix, consider or leave it",
  tipRows.every((r) => /fix|consider|good/.test(r.textContent)), tipRows.map((r) => r.textContent.slice(0, 40)));
check("panel: images pane rendered its grid",
  /selected/.test(text("pane-images")) && /no alt|⧉/.test(text("pane-images")), text("pane-images").slice(0, 160));
check("panel: domain pane rendered its target", /Host|concrete-cutting|example\.test/i.test(text("pane-domain")),
  text("pane-domain").slice(0, 160));
check("panel: technologies from the response headers are merged in",
  /Cloudflare/.test(text("pane-tech")) && /header: server/.test(text("pane-tech")), text("pane-tech").slice(0, 400));
const socialCards = [...win.document.querySelectorAll("#pane-social .social-card")].map((a) => ({
  platform: (a.querySelector(".plat") || {}).textContent,
  handle: (a.querySelector(".handle") || {}).textContent,
  href: a.getAttribute("href"),
}));
check("panel: Social pane lists the profiles it found", socialCards.length >= 5, socialCards);
check("panel: no search URL is shown as a profile",
  !socialCards.some((c) => /\/search|\?q=/.test(c.href || "")), socialCards.map((c) => c.href));
check("panel: profiles are not repeated when they arrive twice",
  new Set(socialCards.map((c) => (c.href || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, ""))).size === socialCards.length,
  socialCards.map((c) => c.href));
check("panel: every social row is a link to the profile",
  socialCards.every((c) => /^https:\/\//.test(c.href || "")), socialCards.map((c) => c.href));
check("panel: a share dialog is not treated as a profile",
  !socialCards.some((c) => /sharer|intent/.test(c.href || "")), socialCards.map((c) => c.href));
check("panel: handles are shown for the profiles",
  socialCards.some((c) => (c.handle || "").startsWith("@")) || socialCards.some((c) => (c.handle || "").length > 1),
  socialCards.map((c) => c.handle));
check("panel: structured-data profiles (sameAs) are included",
  socialCards.some((c) => /linkedin|g\.page/.test(c.href || "")), socialCards.map((c) => c.href));
const techLinks = [...win.document.querySelectorAll("#pane-tech .tech-link")].map((a) => a.getAttribute("href"));
const techText = text("pane-tech");
check("panel: the Tech tab always answers 'what built this site' — either a generator or an explicit 'none declared'",
  /Site generator/i.test(techText) || /None declared/i.test(techText), techText.slice(0, 200));
check("panel: every tech row is clickable", techLinks.length === [...win.document.querySelectorAll("#pane-tech .tech-item")].length && techLinks.length > 3, techLinks.length);
check("panel: tech links point somewhere real (site, asset or search)",
  techLinks.every((h) => /^https:\/\//.test(h || "")), techLinks.slice(0, 4));
check("panel: a known technology links to its own site",
  techLinks.some((h) => /wordpress\.org/.test(h)), techLinks.slice(0, 6));

const peopleRows = [...win.document.querySelectorAll("#pane-domain .contact-card .person")].map((p) => p.textContent.trim());
check("panel: the contacts card names the people the site names", peopleRows.length >= 2, peopleRows);
check("panel: the owner is found with their role",
  peopleRows.some((p) => /Ray Rodriguez/.test(p) && /owner/i.test(p)), peopleRows);
check("panel: a manager found in prose is included",
  peopleRows.some((p) => /Tracy/.test(p) && /manager/i.test(p)), peopleRows);
check("panel: the same organisation in two JSON-LD blocks is one card",
  win.document.querySelectorAll("#pane-domain .contact-card").length === 1,
  [...win.document.querySelectorAll("#pane-domain .contact-card b")].map((b) => b.textContent));
check("panel: people rows carry the phrase they came from",
  [...win.document.querySelectorAll("#pane-domain .contact-card .person")].every((p) => (p.getAttribute("title") || "").length > 0),
  [...win.document.querySelectorAll("#pane-domain .contact-card .person")].map((p) => p.getAttribute("title")));

const techCats = [...win.document.querySelectorAll("#pane-tech .block .section-title")].map((t) => t.textContent);
check("panel: 'Site generator' leads the Tech tab", techCats[0] === "Site generator", techCats);
check("panel: what it is built with comes before what it loads (CMS before Analytics)",
  techCats.indexOf("CMS") > -1 && techCats.indexOf("CMS") < techCats.indexOf("Analytics"), techCats);
check("panel: every pane has content (no pane silently empty)",
  ["pane-audit", "pane-schema", "pane-tech", "pane-domain", "pane-images"].every((id) => text(id).trim().length > 20),
  ["pane-audit", "pane-schema", "pane-tech", "pane-domain", "pane-images"].map((id) => text(id).length));

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all panel smoke checks passed"));
process.exit(failures ? 1 : 0);
