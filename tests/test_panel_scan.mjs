/**
 * Panel behaviour that only appears across TWO scans, or after a click — the
 * paths the one-shot smoke test (test_panel.mjs) never exercises.
 *
 * Each check below pins a defect that shipped:
 *   1. the Media grid claimed "showing 200 of N" but rendered every card
 *      (the cap sat after the append and capped nothing)
 *   2. an invalid JSON-LD block named itself with an empty snippet
 *      (the audit read b.snippet, a field the collector never sets)
 *   3. "Check again" on the Online? tab dropped the readable flag, so a re-check
 *      degraded to "answered" instead of the real HTTP status
 *   4. a rescan onto another page kept the previous site's reachability ladder
 *      (state.reachDone was never reset)
 *   5. a tab the extension cannot read cleared only the reach pane, leaving the
 *      previous site's tech/contacts on screen
 *
 *   node test_panel_scan.mjs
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

const PAGE_URL = "https://example.test/services/concrete-cutting";
const IMG_MARK = "capfixture";
const JSON_MARK = "NOT_JSON_MARKER";

/* 1. a real collector payload, then inflated the way a heavy page would be */
const fixtureDom = new JSDOM(readFileSync(new URL("./fixtures/testpage.html", import.meta.url), "utf8"),
  { url: PAGE_URL });
Object.defineProperty(fixtureDom.window.HTMLElement.prototype, "innerText", {
  get() { return this.textContent; }, configurable: true,
});
const saved = { document: globalThis.document, location: globalThis.location, window: globalThis.window };
globalThis.document = fixtureDom.window.document;
globalThis.location = fixtureDom.window.location;
globalThis.window = fixtureDom.window;
const payload = collectPageData(FINGERPRINTS);
globalThis.document = saved.document;
globalThis.location = saved.location;
globalThis.window = saved.window;

// 205 more non-pixel images, so the grid must cap at 200 and say it is showing 200
for (let i = 0; i < 205; i += 1) {
  payload.images.list.push({
    src: `https://cdn.example.test/${IMG_MARK}-${i}.png`, alt: "x", w: 12, h: 12,
    loading: "", pixel: false, format: "png", bytes: 0, index: -1,
  });
}
// one invalid JSON-LD block, so the audit's "what are they?" list has a culprit
payload.structured.jsonLd.push({
  size: 30, valid: false, error: "Unexpected token N", types: [],
  json: `{ "broken": ${JSON_MARK} }`,
});

/* 2. the panel document, with the extension APIs it expects */
const dom = new JSDOM(readFileSync(new URL("../panel.html", import.meta.url), "utf8"),
  { url: "https://panel.example/panel.html?mode=popup" });
const win = dom.window;
Object.defineProperty(win.HTMLElement.prototype, "innerText", {
  get() { return this.textContent; }, configurable: true,
});
const store = {};
const fetchCalls = [];
const jsonFor = (url) => (url.includes("dns.google")
  ? { Status: 0, Answer: [{ name: "example.test", type: 1, TTL: 60, data: "93.184.216.34" }] }
  : {});

win.chrome = {
  storage: {
    local: { get: async (d) => ({ ...d, ...store }), set: async (p) => { Object.assign(store, p); } },
    onChanged: { addListener() {} },
  },
  runtime: {
    getURL: (p) => "https://panel.example/" + p,
    getManifest: () => ({ version: "0.0.0-test" }),
    openOptionsPage() {}, onMessage: { addListener() {} }, lastError: null,
  },
  tabs: {
    query: async () => [{ id: 7, url: PAGE_URL }],
    get: async () => ({ id: 7, url: PAGE_URL }),
    onActivated: { addListener() {} }, onUpdated: { addListener() {} },
  },
  scripting: { executeScript: async () => [{ result: payload }] },
  windows: { getLastFocused: async () => ({}), create: async () => {}, getCurrent: async () => ({}) },
  sidePanel: { setPanelBehavior: async () => {}, open: async () => {} },
  // the callback form is what lib/probe.js calls; answer it synchronously so no
  // 1.5 s timeout delays the reach ladder
  permissions: {
    contains: (q, cb) => { if (cb) cb(true); return Promise.resolve(true); },
    request: async () => true, remove: async () => {},
  },
  downloads: { download: async () => 1 },
};

globalThis.window = win;
globalThis.document = win.document;
globalThis.location = win.location;
globalThis.chrome = win.chrome;
globalThis.localStorage = win.localStorage;
globalThis.matchMedia = () => ({ matches: false, addListener() {}, addEventListener() {} });
globalThis.fetch = async (url, opts = {}) => {
  fetchCalls.push({ url: String(url), mode: opts.mode, method: opts.method });
  return {
    ok: true, status: 200, type: "basic",
    headers: new win.Headers({ server: "cloudflare", "cf-ray": "abc-MIA", "x-powered-by": "PHP/8.2.19" }),
    text: async () => "", json: async () => jsonFor(String(url)),
  };
};

await import("../panel.js");

const txt = (id) => (win.document.getElementById(id) || {}).textContent || "";
const waitFor = async (pred, ms = 6000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return pred();
};
const clickTab = (pane) => { const b = win.document.querySelector(`.tab[data-pane="${pane}"]`); if (b) b.click(); return !!b; };
const clickText = (sel, text) => {
  const el = [...win.document.querySelectorAll(sel)].find((e) => (e.textContent || "").includes(text));
  if (el) el.click();
  return !!el;
};

await waitFor(() => win.document.querySelectorAll("#pane-images .card").length > 0);

/* --- 1. the image cap the label claims ---------------------------------- */
const cards = win.document.querySelectorAll("#pane-images .card").length;
check("media grid renders exactly the 200 cards the label claims", cards === 200, cards);
check("media grid says it is showing 200 of a larger set",
  /showing 200 of \d+ images/.test(txt("pane-images")), txt("pane-images").slice(-160));

/* --- 2. an invalid JSON-LD block is named with a snippet ---------------- */
const offenderText = [...win.document.querySelectorAll("#pane-audit details.offenders")].map((d) => d.textContent);
check("an invalid JSON-LD block names itself with a snippet of the raw block",
  offenderText.some((t) => t.includes(JSON_MARK)), offenderText);

/* --- 3 + 4. the Online? ladder, re-checked and then invalidated --------- */
clickTab("reach");
await waitFor(() => /Checked in/.test(txt("pane-reach")) && !/testing the path/.test(txt("pane-reach")));
check("the Online? ladder reads the real status on first run",
  /HTTP 200/.test(txt("pane-reach")), txt("pane-reach").slice(0, 220));

clickText("#pane-reach button", "Check again");
await waitFor(() => /Checked in/.test(txt("pane-reach")) && !/testing the path/.test(txt("pane-reach")));
check("'Check again' re-reads the real status instead of degrading to 'answered'",
  /HTTP 200/.test(txt("pane-reach")), txt("pane-reach").slice(0, 220));

win.document.getElementById("refresh").click();
await waitFor(() => /Not tested yet/.test(txt("pane-reach")));
check("a rescan invalidates the Online? ladder instead of keeping the old site's result",
  /Not tested yet/.test(txt("pane-reach")), txt("pane-reach").slice(0, 200));

/* --- 5. a tab the extension cannot read clears every pane -------------- */
check("precondition: the previous scan rendered tech findings", /WordPress/.test(txt("pane-tech")), txt("pane-tech").slice(0, 120));
win.chrome.scripting.executeScript = async () => { throw new Error("Cannot access contents of the page"); };
win.document.getElementById("refresh").click();
await waitFor(() => /not opened through the extension/.test(txt("pane-audit")));
check("a tab the extension cannot read clears the previous site's tech",
  !/WordPress/.test(txt("pane-tech")), txt("pane-tech").slice(0, 160));
check("...and explains why on the SEO/GEO tab",
  /not opened through the extension/.test(txt("pane-audit")), txt("pane-audit").slice(0, 220));

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all panel scan checks passed"));
process.exit(failures ? 1 : 0);
