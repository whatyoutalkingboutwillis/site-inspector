/**
 * The reachability ladder's "second opinion": when the extension's own request is refused,
 * the panel asks the PAGE to fetch its own URL. That injection must target the tab the panel
 * SCANNED — never "the active tab of the current window". When the panel is its own window
 * (⤢) or a full tab, that query returns the PANEL itself, so the fetch would leave from the
 * extension origin (cross-origin, blocked) and report a failure that has nothing to do with
 * the site. This drives the panel in WINDOW mode, where the two tabs are different, and pins
 * two rules:
 *   - every executeScript target is the scanned tab, never the panel;
 *   - a refusal by THIS browser reads as the honest "not checkable" WARN state — never BAD —
 *     and a CSP block that stops the second opinion is reported, not swallowed.
 *
 *   node test_panel_reach.mjs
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
const SCANNED_TAB = 7;   // the page the panel was opened for — carried in ?tabId=
const PANEL_TAB = 99;    // the panel itself, which "the active tab" resolves to in window mode

/* 1. a real collector payload, from the real collector over the fixture page */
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

/* 2. the panel, in WINDOW mode: the tab to inspect travels in ?tabId=, and "the active tab
      of the current window" is the panel itself (PANEL_TAB), a different id. */
const dom = new JSDOM(readFileSync(new URL("../panel.html", import.meta.url), "utf8"),
  { url: `https://panel.example/panel.html?mode=window&tabId=${SCANNED_TAB}` });
const win = dom.window;
Object.defineProperty(win.HTMLElement.prototype, "innerText", {
  get() { return this.textContent; }, configurable: true,
});
const store = {};
const targets = [];       // every tabId handed to scripting.executeScript
let injectResult = { status: 200 };   // what the page's own fetch answers, changed mid-run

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
    // "the active tab of the current window" is the PANEL in window mode
    query: async () => [{ id: PANEL_TAB, url: "chrome-extension://abc/panel.html?mode=window" }],
    get: async (id) => ({ id, url: PAGE_URL }),   // ?tabId=7 -> the page
    onActivated: { addListener() {} }, onUpdated: { addListener() {} },
  },
  scripting: {
    executeScript: async ({ target, func }) => {
      targets.push(target ? target.tabId : undefined);
      // the collector returns the payload; the page's own fetch (the second opinion) answers
      // whatever injectResult currently holds — but only if it was asked of the right tab
      return [{ result: (func && func.name === "collectPageData") ? payload : injectResult }];
    },
  },
  windows: { getLastFocused: async () => ({}), create: async () => {}, getCurrent: async () => ({}) },
  sidePanel: { setPanelBehavior: async () => {}, open: async () => {} },
  // no host permission for the site -> the extension's own probe goes out no-cors
  permissions: { contains: (q, cb) => { if (cb) cb(false); return Promise.resolve(false); }, request: async () => true, remove: async () => {} },
  downloads: { download: async () => 1 },
};

globalThis.window = win;
globalThis.document = win.document;
globalThis.location = win.location;
globalThis.chrome = win.chrome;
globalThis.localStorage = win.localStorage;
globalThis.matchMedia = () => ({ matches: false, addListener() {}, addEventListener() {} });
// The extension's OWN request to the site is refused — exactly when the panel asks the page
// for a second opinion. Everything else (DoH, RDAP, robots) answers normally.
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.startsWith("https://example.test")) throw new TypeError("Failed to fetch");
  return {
    ok: true, status: 200, type: "basic",
    headers: new win.Headers({}),
    text: async () => "",
    json: async () => (u.includes("dns.google")
      ? { Status: 0, Answer: [{ name: "example.test", type: 1, TTL: 60, data: "93.184.216.34" }] } : {}),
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

await waitFor(() => targets.length > 0);                       // the scan ran the collector
clickTab("reach");
await waitFor(() => /Checked in/.test(txt("pane-reach")) && !/testing the path/.test(txt("pane-reach")));

/* --- the injection targets the scanned tab, not the panel --------------- */
check("the panel never injects into a tab other than the one it scanned",
  targets.length > 0 && targets.every((t) => t === SCANNED_TAB), targets);
check("the second opinion is asked of the page itself, and its status is used",
  /read by the page itself/.test(txt("pane-reach")), txt("pane-reach").slice(0, 260));

/* --- now the page cannot answer either (a strict CSP) ------------------- */
injectResult = { error: "Refused to connect: violates connect-src Content Security Policy" };
clickText("#pane-reach button", "Check again");
await waitFor(() => /not checkable/.test(txt("pane-reach")) && !/testing the path/.test(txt("pane-reach")));

const serverHop = win.document.querySelector("#pane-reach .hop.warn");
check("a refusal by this browser reads as WARN, never BAD",
  !!serverHop && win.document.querySelectorAll("#pane-reach .hop.bad").length === 0,
  [...win.document.querySelectorAll("#pane-reach .hop")].map((h) => h.className));
check("the refusal is worded honestly — 'not checkable … this browser, not the site'",
  /not checkable/.test(serverHop ? serverHop.textContent : "") && /not the site/.test(serverHop ? serverHop.textContent : ""),
  serverHop && serverHop.textContent);
check("a CSP block on the second opinion is reported, not swallowed",
  /could not fetch it either/.test(txt("pane-reach")), txt("pane-reach").slice(0, 400));

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all panel reach checks passed"));
process.exit(failures ? 1 : 0);
