/**
 * Site Inspector — panel controller.
 *
 * Runs inside the extension popup. Collects page data with one injected
 * function (see lib/collect.js), renders five panes, and performs the only
 * two network operations in the whole extension (RDAP + DNS), each triggered
 * by opening the Domain tab.
 */
import { probeFetch, renderableImage, sourceKind } from "./lib/probe.js";
import { collectPageData } from "./lib/collect.js";
import { api } from "./lib/browser-api.js";
import { FINGERPRINTS, techFromHeaders, TECH_URLS } from "./lib/fingerprints.js";
import { socialFromLinks, isListing } from "./lib/social.js";
import { peopleFromText, peopleFromStructured, peopleFromEmails, mergePeople } from "./lib/people.js";
import { schemaTips } from "./lib/schema-tips.js";
import { aiBotReport, robotsDisallows } from "./lib/geo.js";
import { describeHost, ipUrl, asnUrl, rdapUrl } from "./lib/hostinfo.js";
import { reachVerdict, looksRefused, reachLines, isIpAddress } from "./lib/reach.js";
import { scoreFrom, partsFromChecks, geoParts, improvements } from "./lib/score.js";
import { registrableDomain, rdapLookup, dnsLookup } from "./lib/domain.js";
import {
  emailsFromText, emailsFromHtml, phonesFromText, phonesFromHtml, decodeCfEmail, mergeEmails,
  contactPageCandidates, parseSitemap,
} from "./lib/contacts.js";
import {
  serverNetwork, geoLookup, ccToEmoji, healthRatio, humanAge, relativeSince, fetchResponseHeaders,
  loadTranco, trancoLookup, trancoScore, openPageRank, describeOprError,
} from "./lib/serverinfo.js";
import { getSettings, setSettings } from "./lib/settings.js";

/* DNS answers are cached for a minute: the reach ladder and the Domain card ask
 * the same question, and a rescan seconds later should cost nothing. The promise
 * is cached too, so two callers asking at once make one request, not two. */
const DNS_TTL_MS = 60000;
const dnsCache = new Map();
function cachedDns(name, type) {
  const key = type + ":" + name;
  const hit = dnsCache.get(key);
  if (hit && Date.now() - hit.at < DNS_TTL_MS) return hit.promise;
  const entry = { at: Date.now(), promise: dnsLookup(name, type) };
  entry.promise.catch(() => dnsCache.delete(key));
  dnsCache.set(key, entry);
  return entry.promise;
}

/* ------------------------------------------------------------------ utils */
function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, "");
    else if (v !== false && v != null) node.setAttribute(k, String(v));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

const clamp = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s || "");

/** 13.1 KB, not 13405 — the way a person talks about a file. */
const humanBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (!n) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
};

const openSettings = () => {
  try { api.runtime.openOptionsPage(); } catch (e) { /* older browsers */ }
};

/* ------------------------------------------------------------------ theme --
 * Light is the default — it is what the SEO tools this replaces look like.
 * "auto" follows the OS. The last resolved theme is cached in localStorage so
 * the first paint is already correct and the whole panel never flashes. */
const THEME_CACHE = "si-theme";

function resolveTheme(theme) {
  if (theme === "dark" || theme === "light") return theme;
  try {
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch (e) {
    return "light";
  }
}

function applyTheme(theme) {
  const dark = resolveTheme(theme || "light") === "dark";
  document.body.classList.toggle("theme-dark", dark);
  try { localStorage.setItem(THEME_CACHE, dark ? "dark" : "light"); } catch (e) { /* private mode */ }
  const btn = document.getElementById("theme");
  if (btn) {
    btn.textContent = dark ? "☀" : "☾";
    btn.title = dark ? "Use the light theme" : "Use the dark theme";
  }
}

/** The header toggle writes the setting, so the choice sticks — and it flips
 *  against what is on screen, so "auto" behaves the way the eye expects. */
async function toggleTheme() {
  const next = document.body.classList.contains("theme-dark") ? "light" : "dark";
  applyTheme(next);
  try { await setSettings({ theme: next }); } catch (e) { /* keep the visual change */ }
}

/* ------------------------------------------------------------------ shell --
 * Header, tabs, panes and footer are built in code so the exact same document
 * can be an action popup (which must declare its own 480x600 size) or a docked
 * side panel that inherits the full window height. Only the body class differs
 * between the two entry points. */
// Domain first: the age, the contacts and the server are what this panel is
// opened for most often. The pane order here IS the tab order.
// The pane order here IS the tab order: Domain first (the age, contacts and
// server are what the panel is opened for), Tech second (what the site is built
// with), then the page-level checks.
const PANE_TABS = [
  ["domain", "Domain"], ["reach", "Online?"], ["tech", "Tech"], ["audit", "SEO/GEO"],
  ["schema", "Schema"], ["social", "Social"], ["images", "Media"],
];

function buildShell() {
  document.body.append(
    h("header", {},
      h("div", { class: "brand" },
        h("span", { class: "mark", text: "SI" }),
        h("div", {},
          h("div", { class: "name", text: "Site Inspector" }),
          h("div", { class: "host", id: "host", text: "—" })
        )
      ),
      h("button", { id: "theme", class: "icon-btn", title: "Use the dark theme", text: "☾", onclick: toggleTheme }),
      h("button", { id: "settings", class: "icon-btn", title: "Settings — flag, Open PageRank key, theme", text: "⚙" }),
      h("button", { id: "popout", class: "icon-btn", title: "Open in its own window", text: "⤢" }),
      h("button", { id: "refresh", class: "icon-btn", title: "Re-scan this page", text: "⟳" })
    ),
    h("nav", { id: "tabs" }, ...PANE_TABS.map(([id, label], i) =>
      h("button", { class: "tab" + (i === 0 ? " active" : ""), "data-pane": id, text: label }))),
    h("main", {}, ...PANE_TABS.map(([id], i) =>
      h("section", { class: "pane" + (i === 0 ? " active" : ""), id: `pane-${id}` }))),
    h("footer", {},
      h("span", { id: "status", text: "starting…" }),
      h("span", { class: "net", text: "network: rdap.org · dns.google only" }),
      h("span", { class: "ver", id: "ver" })
    )
  );
}
buildShell();
// paint the remembered theme now, then reconcile with the stored setting
applyTheme(localStorage.getItem(THEME_CACHE) || "light");
getSettings().then((s) => applyTheme(s.theme || "light")).catch(() => {});
try {
  api.storage.onChanged.addListener((changes) => {
    if (changes && changes.theme) applyTheme(changes.theme.newValue || "light");
  });
} catch (e) { /* not fatal */ }

const state = {
  tab: null,
  data: null,
  selected: new Set(),
  domainDone: false,
  hidePixels: true,
};

/* Every entry here must match PANE_TABS, or the pane exists in the tab bar and
 * renders nothing — which is how a pane once shipped blank. */
const panes = {
  reach: document.getElementById("pane-reach"),
  audit: document.getElementById("pane-audit"),
  schema: document.getElementById("pane-schema"),
  tech: document.getElementById("pane-tech"),
  social: document.getElementById("pane-social"),
  domain: document.getElementById("pane-domain"),
  images: document.getElementById("pane-images"),
};

function setStatus(text) {
  document.getElementById("status").textContent = text;
}

/** Empty a container — but a section card's own heading is part of the card, not
 *  part of its contents, so every async fill can clear its body without erasing
 *  the title above it. */
function clearPane(pane) {
  if (!pane) return;
  for (const child of [...pane.children]) {
    if (child.classList && child.classList.contains("section-title")) continue;
    child.remove();
  }
}

/* ------------------------------------------------------------- tab wiring */
async function getActiveTab() {
  const params = new URLSearchParams(location.search);
  // Window mode: the panel has its own window, so "the active tab" would be the
  // panel itself. The tab to inspect travels in the URL instead.
  const tabId = Number(params.get("tabId"));
  if (Number.isInteger(tabId) && tabId > 0) {
    try { return await api.tabs.get(tabId); } catch (e) { return null; }
  }
  // Test hook: panel.html?matchUrl=<url> targets a specific tab without a
  // toolbar click (used by the automated end-to-end test). Inert in normal use.
  const matchUrl = params.get("matchUrl");
  if (matchUrl) {
    const tabs = await api.tabs.query({ url: matchUrl });
    if (tabs.length) return tabs[0];
  }
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/** Was the panel opened for the tab it is looking at now? activeTab grants access
 *  to that one tab and no other, and api.permissions.contains cannot see the
 *  grant — so this is the only reliable test. Before the first scan resolves a
 *  tab, assume yes: the first tab IS the one the panel was opened for. */
function tabIsInvoked() {
  return !state.invokedTabId || !state.tab || state.tab.id === state.invokedTabId;
}

/* ------------------------------------------------------------------- scan */
async function scan() {
  setStatus("scanning…");
  state.selected.clear();
  state.domainDone = false;
  // the reachability result belongs to ONE page: without this the Online? pane
  // kept showing the previous site's ladder after a rescan (tab switch, ⟳)
  state.reachDone = false;
  state.emailHunt = null; // the hunt is per scan
  state.sitemapUrls = null;
  try {
    state.tab = await getActiveTab();
    const scanStarted = Date.now();
    const url = (state.tab && state.tab.url) || "";
    if (!/^https?:/i.test(url)) {
      renderUnsupported(url);
      setStatus("not inspectable");
      return;
    }
    const parsed = new URL(url);
    const hostEl = document.getElementById("host");
    clearPane(hostEl);
    hostEl.append(link(url, parsed.host + clamp(parsed.pathname, 40)));

    // activeTab covers exactly one tab: the one the extension was invoked on. That
    // is the tab the panel was opened for, so the FIRST tab it resolves is the
    // readable one, and any later tab (the side panel follows the active tab) is
    // not. Note: api.permissions.contains cannot see an activeTab grant — it
    // reports false even when the click really did grant access. Checking it here
    // once made every scan refuse to run and the panel came up blank.
    if (!state.invokedTabId) state.invokedTabId = state.tab.id;
    let res;
    try {
      [res] = await api.scripting.executeScript({
        target: { tabId: state.tab.id },
        func: collectPageData,
        args: [FINGERPRINTS],
      });
    } catch (err) {
      // no activeTab for this tab (or a restricted page): say so plainly — and
      // clear EVERY pane first, because leaving the previous page's tech and
      // contacts on screen would describe a site this panel can no longer read
      state.data = { ok: false, url };
      for (const pane of Object.values(panes)) clearPane(pane);
      if (renderReachOnly(url, "This tab was not opened through the extension, so it may not be read.")) {
        panes.audit.append(h("div", { class: "hint" },
          h("b", { text: "This tab was not opened through the extension, so it may not be read." }),
          h("div", { class: "small muted", text: url }),
          h("div", { class: "small muted", text: "Click the Site Inspector icon while on this tab, then open the panel again." })));
      } else {
        renderUnsupported(url);
      }
      setStatus("not readable from here \u2014 click the icon on this tab");
      return;
    }
    state.data = res && res.result;
    if (!state.data || !state.data.ok) throw new Error("collector returned no data");

    // The DOM cannot show the response headers, and they are where the web
    // server, the CDN and the host live ("server: cloudflare", "x-powered-by",
    // "x-vercel-id"). One HEAD to the page we are already on, cookies omitted.
    try {
      // readableHeaders follows the same rule: only the consulted tab has the grant
      const headers = await fetchResponseHeaders(state.tab.url, { readable: tabIsInvoked() });
      state.data.headers = headers;
      const known = new Set(state.data.tech.map((t) => t.name));
      for (const t of techFromHeaders(headers)) {
        if (!known.has(t.name)) {
          state.data.tech.push(t);
          known.add(t.name);
        }
      }
    } catch (e) {
      /* headers are a bonus, never a failure */
    }
    renderAudit();
    renderSchema();
    renderTech();
    renderSocial();
    renderImages();
    renderDomain();
    if (!state.reachDone) renderReachPending();
    setStatus(`scanned ${new Date().toLocaleTimeString()} · ${Date.now() - scanStarted} ms · reach tab tests on open`);
  } catch (err) {
    renderError(err);
    setStatus("scan failed");
  }
}

/** The reachability card on its own, for the panes where the page itself could
 *  not be read. A page that will not load is exactly when this answers something. */
function renderReachOnly(url, why) {
  try {
    const host = new URL(url).hostname;
    clearPane(panes.reach);
    const box = sectionCard("Is it online?");
    panes.reach.append(box);
    panes.reach.append(h("div", { class: "hint" },
      h("b", { text: why || "The page itself could not be read." }),
      h("div", { class: "small muted", text: "That is often the site rather than the browser, and this says which side it is on." })));
    // A tab we just read is proof the server answered — the probe is a second opinion
    runReachSection(box, host, url, { readable: tabIsInvoked(), pageLoaded: !!(state.data && state.data.ok !== false) });
    return true;
  } catch (e) {
    return false;
  }
}

function renderUnsupported(url) {
  // a tab that never finished loading reports no URL at all, with the address it
  // was trying to reach in pendingUrl — that is a failed load, not an unsupported
  // page, and the two deserve different answers
  const pending = (state.tab && state.tab.pendingUrl) || "";
  const target = /^https?:/i.test(url || "") ? url : (/^https?:/i.test(pending) ? pending : "");
  for (const pane of Object.values(panes)) {
    clearPane(pane);
  }
  if (target && renderReachOnly(target, "This page did not load.")) {
    panes.audit.append(
      h("div", { class: "hint" },
        h("b", { text: "This page did not load, so there is nothing to inspect." }),
        h("div", { class: "small muted", text: target }),
        h("div", { class: "small muted", text: "The Domain tab answers whether the site is down or the network is." }),
      )
    );
    return;
  }
  panes.audit.append(
    h("div", { class: "hint" },
      h("b", { text: "This page can't be inspected." }),
      h("div", { class: "small muted", text: url || "(no URL)" }),
      h("div", { class: "small muted", text: "Browser-internal pages, the extension store and PDF viewer have no DOM to read." }),
    )
  );
}

function renderError(err) {
  // a tab that never finished loading has an EMPTY url and the real address in
  // pendingUrl (or a chrome-error:// placeholder) — that is exactly the tab this
  // section is for, so read all three in order of trustworthiness
  const candidate = (state.tab && (state.tab.pendingUrl || state.tab.url)) || "";
  const url = /^chrome-error:/i.test(candidate) ? "" : candidate;
  const inspectable = /^https?:/i.test(url);
  clearPane(panes.audit);
  panes.audit.append(
    h("div", { class: "hint" },
      h("b", { text: "Scan failed" }),
      h("div", { class: "err", text: String((err && err.message) || err) }),
      inspectable
        ? h("div", { class: "small muted", text: "A page that will not load is usually the site, not the browser — open the Domain tab, where \"Is it online?\" answers that." })
        : h("div", { class: "small muted", text: "Pages like chrome://, vivaldi://, the web store or PDF files cannot be inspected. Try reloading the page." }),
    )
  );

  // The reachability ladder must run on a FAILED scan too: a page that will not
  // load is exactly when someone asks whether the site is down or the network is.
  if (inspectable) renderReachOnly(url, "The page itself could not be read.");
}

/* ------------------------------------------------------------------ audit */
/** What each badge means, in words. A bare lowercase "i" next to OK/WARN/BAD
 *  told the owner nothing, so every badge now says its word and explains itself
 *  on hover. */
const PILL_MEANING = {
  ok: "Checked and fine — nothing to do",
  warn: "Worth fixing when you get to it",
  bad: "Fix this — it is hurting the page",
  info: "Information only, no pass or fail — just telling you what is there",
};

function pill(status) {
  const s = PILL_MEANING[status] ? status : "info";
  return h("span", { class: "pill " + s, text: s.toUpperCase(), title: PILL_MEANING[s] });
}

/** The legend for those badges, first thing in the Page pane. */
function auditLegend() {
  return h("div", { class: "audit-legend small muted" },
    pill("ok"), h("span", { text: "fine" }),
    pill("warn"), h("span", { text: "worth fixing" }),
    pill("bad"), h("span", { text: "fix now" }),
    pill("info"), h("span", { text: "information only" }));
}

function auditRow(label, value, status, mono) {
  return h("div", { class: "row" },
    pill(status),
    h("div", { class: "k", text: label }),
    h("div", { class: "v" + (mono ? " mono" : ""), text: value })
  );
}

function renderAudit() {
  const d = state.data;
  const pane = panes.audit;
  clearPane(pane);
  // the two scores lead the tab: SEO for this page, GEO for AI answers
  const seoScoreBox = sectionCard("SEO");
  seoScoreBox.append(h("div", { class: "small muted", text: "scoring…" }));
  pane.append(seoScoreBox, auditLegend());

  const titleLen = (d.title || "").length;
  const descLen = (d.meta.description || "").length;
  const h1s = d.headings.filter((x) => x.level === 1);
  const jumps = [];
  for (let i = 1; i < d.headings.length; i += 1) {
    if (d.headings[i].level - d.headings[i - 1].level > 1) {
      jumps.push(d.headings[i]);
    }
  }
  const robots = (d.meta.robots || "").toLowerCase();
  const ogCount = ["title", "description", "image", "type", "url"].filter((k) => d.og && d.og[k]).length;
  const jsonLd = d.structured.jsonLd;
  const validSd = jsonLd.filter((x) => x.valid).length;
  const brokenSd = jsonLd.length - validSd;

  // Every judgement goes into one list; the audit groups them by section and
  // counts the passes for the health ratio shown at the top of this pane.
  const checks = [];
  // `items` names what a count refers to — a number a site owner cannot act on
  // is not an audit finding. Each item may carry an index into document.images
  // so the panel can point at it on the page.
  const add = (section, label, value, status, mono = false, items = null, itemKind = "item") =>
    checks.push({ section, label, value, status, mono, items, itemKind });

  add("SEO essentials", "Title", titleLen ? `${titleLen} chars — ${clamp(d.title, 70)}` : "missing",
    !titleLen ? "bad" : titleLen < 10 || titleLen > 60 ? "warn" : "ok");
  add("SEO essentials", "Meta description", descLen ? `${descLen} chars — ${clamp(d.meta.description, 70)}` : "missing",
    !descLen ? "warn" : descLen < 50 || descLen > 160 ? "warn" : "ok");
  add("SEO essentials", "H1", h1s.length ? `${h1s.length} × — ${clamp(h1s[0].text, 60)}` : "none found",
    h1s.length === 1 ? "ok" : h1s.length === 0 ? "bad" : "warn");
  add("SEO essentials", "Heading order", jumps.length ? `${jumps.length} level jump(s), first at "${clamp(jumps[0].text, 40)}"` : "no jumps",
    jumps.length ? "warn" : "ok", false,
    jumps.slice(0, 40).map((x, i) => ({
      text: `H${(d.headings[d.headings.indexOf(x) - 1] || {}).level} → H${x.level}`,
      name: clamp(x.text, 70) || "(empty heading)",
      note: `jump ${i + 1}`,
    })), "jump");
  // present is not the same as correct: a canonical pointing somewhere else
  // tells Google to rank the other URL instead
  const canon = String(d.meta.canonical || "").trim();
  const sameU = (u) => String(u || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[#?].*$/, "").replace(/\/+$/, "");
  const canonMismatch = canon && sameU(canon) !== sameU(d.url);
  add("SEO essentials", "Canonical",
    canon ? `${clamp(canon, 60)}${canonMismatch ? " — points at a different URL" : ""}` : "not set",
    !canon ? "warn" : canonMismatch ? "bad" : "ok", true,
    canonMismatch ? [{ text: "this page", name: d.url, note: "the canonical says to index the URL above instead" }] : null, "item");
  add("SEO essentials", "Response time (TTFB)", d.perf && d.perf.ttfb ? `${d.perf.ttfb} ms` : "not measured",
    !d.perf || !d.perf.ttfb ? "info" : d.perf.ttfb > 1800 ? "warn" : "ok");
  add("SEO essentials", "Robots", d.meta.robots || "index, follow (default)", robots.includes("noindex") ? "bad" : "ok");
  add("SEO essentials", "Viewport", d.meta.viewport || "missing", d.meta.viewport ? "ok" : "warn", true);
  add("SEO essentials", "Language", d.meta.lang || "not set", d.meta.lang ? "ok" : "warn");
  add("SEO essentials", "HTTPS", d.url.startsWith("https:") ? "yes" : "no — plain http", d.url.startsWith("https:") ? "ok" : "bad");
  if (d.url.startsWith("https:") && d.images.insecure) {
    add("SEO essentials", "Mixed content", `${d.images.insecure} http:// image(s) on an https page`, "bad");
  }

  add("Content", "Word count", String(d.text.wordCount), d.text.wordCount < 300 ? "warn" : "ok");
  add("Content", "DOM nodes", String(d.text.domNodes), d.text.domNodes > 1500 ? "warn" : "info");
  add("Content", "Headings", String(d.headings.length), "info");

  add("Social", "Open Graph", `${ogCount}/5 tags (title, description, image, type, url)`, ogCount >= 3 ? "ok" : "warn");
  if (d.og && d.og.image) add("Social", "OG image", clamp(d.og.image, 64), "info", true);
  add("Social", "Twitter card", d.twitter.card || "not set", d.twitter.card ? "ok" : "info");

  add("Links", "Total", String(d.links.total), "info");
  add("Links", "Internal", String(d.links.internal), "ok");
  add("Links", "External", `${d.links.external}${d.links.nofollow ? ` (${d.links.nofollow} nofollow)` : ""}`, "info");
  if (d.links.nonNav) add("Links", "Non-navigation", `${d.links.nonNav} (anchors, mailto:, tel:)`, "info");

  add("Images", "Total", String(d.images.total), "info");
  const imgOff = (d.images.offenders || {});
  add("Images", "Missing alt", String(d.images.missingAlt), d.images.missingAlt ? "warn" : "ok",
    false, imgOff.missingAlt, "image");
  add("Images", "No width/height", String(d.images.noDimensions), d.images.noDimensions ? "warn" : "ok",
    false, imgOff.noDimensions, "image");
  add("Images", "Lazy-loaded", String(d.images.lazy), "info");
  add("Images", "Tracking pixels", String(d.images.trackingPixels), "info", false, imgOff.trackingPixels, "pixel");
  if (d.images.insecure) {
    add("Images", "Insecure images", String(d.images.insecure), "bad", false, imgOff.insecure, "image");
  }

  add("Structured data", "JSON-LD blocks", `${jsonLd.length} (${validSd} valid${brokenSd ? `, ${brokenSd} invalid` : ""})`,
    brokenSd ? "warn" : jsonLd.length ? "ok" : "info", false,
    jsonLd.map((b, i) => (b.valid ? null : {
      name: `block ${i + 1} — ${b.error || "invalid"}`,
      note: b.json ? clamp(b.json, 90) : "",
    })).filter(Boolean), "block");
  add("Structured data", "Microdata items", String(d.structured.microdataItems), "info");
  if (d.hreflang.length) add("Structured data", "hreflang", `${d.hreflang.length} alternate(s)`, "info");

  // ---------------------------------------------------------------- GEO ---
  // Will an AI assistant quote this page? Judged from what is on it — the
  // crawler-facing half (robots.txt) is fetched separately, below.
  const geo = d.geo || {};
  const shortRatio = geo.paragraphs ? Math.round((geo.shortParagraphs / geo.paragraphs) * 100) : 0;
  const geoScoreBox = sectionCard("GEO");
  geoScoreBox.append(h("div", { class: "small muted", text: "checking what AI crawlers may read…" }));
  pane.append(geoScoreBox);

  add("GEO", "Questions as headings",
    geo.questions ? `${geo.questions} question heading${geo.questions === 1 ? "" : "s"}` : "none — answers are hard to lift",
    geo.questions >= 2 ? "ok" : "warn", false, null, "item");
  add("GEO", "Lists and tables",
    `${geo.lists || 0} list(s), ${geo.tables || 0} table(s)`,
    (geo.lists || 0) + (geo.tables || 0) > 0 ? "ok" : "warn");
  add("GEO", "Figures and units",
    geo.numbers ? `${geo.numbers} number(s) with a unit or %` : "no figures to quote",
    geo.numbers >= 3 ? "ok" : "info");
  add("GEO", "Short paragraphs",
    geo.paragraphs ? `${shortRatio}% are 45 words or fewer (${geo.shortParagraphs}/${geo.paragraphs})` : "no prose paragraphs found",
    shortRatio >= 50 ? "ok" : "info");
  // the four signals the paid GEO tools score and this panel used to miss
  add("GEO", "FAQ depth",
    geo.faqPairs ? `${geo.faqPairs} question/answer pair(s)` : "no questions with answers",
    (geo.faqPairs || 0) >= 3 ? "ok" : (geo.faqPairs || 0) > 0 ? "warn" : "bad");
  add("GEO", "Direct answers",
    `${geo.explicitAnswers || 0} question heading(s) answered in the next paragraph`,
    (geo.explicitAnswers || 0) >= 2 ? "ok" : (geo.explicitAnswers || 0) ? "warn" : "info");
  add("GEO", "Source links",
    geo.sourceLinks ? `${geo.sourceLinks} outbound link(s) to other domains` : "no outbound citations",
    (geo.sourceLinks || 0) ? "ok" : "warn");
  add("GEO", "Microformats",
    geo.microformats ? `${geo.microformats} node(s) (h-card, h-entry, vcard…)` : "none found",
    geo.microformats ? "ok" : "info");
  add("GEO", "Quotable lines",
    geo.quotes ? `${geo.quotes} quote(s) or blockquote(s)` : "nothing in quotation marks",
    "info");
  add("GEO", "Freshness signals",
    geo.hasLastUpdated ? "a visible updated/reviewed date"
      : geo.hasDatesInSchema ? "dates in the structured data only" : "no date anywhere on the page",
    geo.hasLastUpdated || geo.hasDatesInSchema ? "ok" : "warn");
  add("GEO", "Author / byline",
    geo.hasAuthor ? "an author is declared in the structured data" : "no author declared",
    geo.hasAuthor ? "ok" : "info");

  const seoResult = scoreFrom(partsFromChecks(checks));
  state.scores = Object.assign(state.scores || {}, { seo: seoResult });
  renderScoreCard(seoScoreBox, "SEO", seoResult, "how this page ranks and reads for search");
  state.auditHealth = healthRatio(checks);

  let section = "";
  let sectionBox = null;
  for (const c of checks) {
    if (c.section !== section) {
      section = c.section;
      sectionBox = sectionCard(section);
      pane.append(sectionBox);
    }
    sectionBox.append(auditRow(c.label, c.value, c.status, c.mono));
    if (c.items && c.items.length) {
      const list = offenderList(c.items, c.itemKind);
      if (list) sectionBox.append(list);
    }
  }

  // --- indexing: the two the reference tool treats as critical. Both need a
  // request of their own, so they live in the same async card as robots.txt.
  const indexBox = sectionCard("Indexing");
  indexBox.append(h("div", { class: "small muted", text: "checking the response and robots.txt…" }));
  pane.append(indexBox);
  (async () => {
    clearPane(indexBox);
    // readable: the status is what this check is about. redirect:"manual" so a site
    // that bounces us to another host gives an opaque redirect, not a logged CORS error.
    const head = await probeFetch(state.data.url, { method: "HEAD", readable: true, redirect: "manual" }).catch(() => null);
    if (head && head.type === "opaqueredirect") {
      indexBox.append(kv("HTTP status", "this URL redirects elsewhere — the redirect target is what gets indexed", false));
    } else if (head && head.status >= 400) {
      indexBox.append(kv("HTTP status", `${head.status} — an error page cannot rank`, false));
    } else if (head && head.status) {
      indexBox.append(kv("HTTP status", `${head.status}`, false));
    } else {
      indexBox.append(kv("HTTP status", "could not be read", false));
    }
    const robotsRes = await probeFetch(new URL(state.data.url).origin + "/robots.txt",
      { readable: true, redirect: "manual" }).catch(() => null);
    const robots = robotsRes && robotsRes.type !== "opaqueredirect" && robotsRes.ok ? await robotsRes.text().catch(() => "") : "";
    if (!robots) {
      indexBox.append(kv("robots.txt", "none published — every path is crawlable by default", true));
    } else {
      const path = new URL(state.data.url).pathname;
      const blocked = robotsDisallows(robots, path);
      indexBox.append(kv("robots.txt", blocked
        ? `Disallow matches "${path}" — this page cannot appear in search results`
        : `no Disallow rule matches "${path}" — this page may be crawled`, !blocked));
    }
  })().catch(() => { clearPane(indexBox); indexBox.append(h("div", { class: "small muted", text: "indexing checks could not run" })); });

  // --- crawler-facing half of GEO: robots.txt decides whether the bots behind
  // AI answers are even allowed in. One same-origin request, cookies omitted.
  const geoBox = sectionCard("GEO — can AI crawlers read this site?");
  geoBox.append(h("div", { class: "small muted", text: "reading robots.txt…" }));
  pane.append(geoBox);
  (async () => {
    const origin = new URL(d.url).origin;
    // redirect: "manual" — a same-origin request that the site redirects to
    // another host (thumb.wikimedia.org → commons.wikimedia.org) cannot be read
    // anyway, and "follow" makes the browser log a CORS error for every one of
    // them. Manual gives an opaque response we can report honestly instead.
    const grab = async (path) => {
      try {
        const res = await probeFetch(origin + path, { readable: true, redirect: "manual" });
        if (res.type === "opaqueredirect" || res.status === 0) return { redirected: true };
        return { text: res.ok ? (await res.text()).slice(0, 200000) : "", status: res.status };
      } catch (e) {
        return { error: String((e && e.message) || e) };
      }
    };
    const robotsRes = await grab("/robots.txt");
    const llmsRes = await grab("/llms.txt");
    const robots = robotsRes.text || "";
    const llms = llmsRes.text || "";
    const bots = robots ? aiBotReport(robots) : null;
    const types = ((d.structured && d.structured.jsonLd) || []).flatMap((b) => b.types || []);
    // how many schema types this page type is expected to carry but does not —
    // the same list the Schema tab shows, counted for the score
    const missingSchemas = schemaTips({
      types, cards: (d.contacts && d.contacts.cards) || [], sameAs: d.sameAs || [],
      socialLinks: d.socialLinks || [], headings: d.headings || [], url: d.url || "",
      title: (state.tab && state.tab.title) || "",
      phone: ((d.contacts && d.contacts.phones) || [])[0] || "",
      address: ((d.contacts && d.contacts.cards) || []).map((c) => c.address).filter(Boolean)[0] || "",
    }).filter((t) => t.level === "todo").length;
    const geoResult = scoreFrom(geoParts({
      missingSchemas,
      geo: d.geo || {}, types, bots, llms: !!llms, ogCount,
      indexable: !/noindex/i.test(d.meta.robots || ""),
      validJsonLd: (d.structured && d.structured.jsonLd || []).filter((b) => b.valid).length,
      brokenJsonLd: (d.structured && d.structured.jsonLd || []).filter((b) => !b.valid).length,
    }));
    state.scores = Object.assign(state.scores || {}, { geo: geoResult });
    renderScoreCard(geoScoreBox, "GEO", geoResult, "how quotable this page is for AI answers");
    clearPane(geoBox);
    const geoHeaders = await fetchResponseHeaders(state.data.url).catch(() => ({}));
    const xRobots = String(geoHeaders["x-robots-tag"] || geoHeaders["X-Robots-Tag"] || "");
    if (robotsRes.redirected) {
      geoBox.append(kv("robots.txt", "served by another host — the site redirects it off-origin, so this panel cannot read it", false));
      geoBox.append(h("div", { class: "small muted", text:
        "Not the same as missing: the file exists, it is just answered by a different domain." }));
      state.geoBotAccess = { unknown: true };
    } else if (!robots) {
      geoBox.append(kv("robots.txt", "not published — every crawler is allowed by default", false));
      state.geoBotAccess = { none: true };
    } else {
      state.geoBotAccess = { known: true };
      const report = aiBotReport(robots);
      const blocked = report.filter((b) => b.status === "blocked");
      geoBox.append(kv("robots.txt", `${report.length - blocked.length} of ${report.length} AI crawlers allowed`, true));
      for (const bot of report) {
        geoBox.append(h("div", { class: "row" },
          pill(bot.status === "blocked" ? "warn" : bot.status === "allowed" ? "ok" : "info"),
          h("div", { class: "k", text: bot.name }),
          h("div", { class: "v" },
            h("div", { class: "small muted", text: `${bot.vendor} — ${bot.why}` }),
            bot.status === "blocked"
              ? h("div", { class: "small", text: "Add a group for it with `Allow: /` if you want to be quoted." })
              : null)));
      }
      if (blocked.length) {
        geoBox.append(h("div", { class: "small muted", text:
          `${blocked.length} crawler(s) are blocked: an AI assistant cannot read this site to cite it.` }));
      }
    }
    geoBox.append(h("div", { class: "row" },
      h("div", { class: "k", text: "X-Robots-Tag" }),
      h("div", { class: "v small muted", text: xRobots
        ? `${xRobots}${/noindex/i.test(xRobots) ? " — this page is hidden from crawlers that honour it, AI ones included" : ""}`
        : "not set — no per-response crawl rules" })));
    geoBox.append(h("div", { class: "row" },
      h("div", { class: "k", text: "llms.txt" }),
      h("div", { class: "v small muted", text: llmsRes.redirected
        ? "served by another host — cannot be read from here"
        : llms
          ? `published (${llms.length} bytes) — a summary file AI tools may read`
          : "not published — optional, still emerging as a convention" })));
  })().catch(() => { /* the section already explains itself */ });

  // --- heading outline
  if (d.headings.length) {
    const headBox = sectionCard("Heading outline");
    pane.append(headBox);
    for (const item of d.headings.slice(0, 60)) {
      headBox.append(h("div", { class: `h l${Math.min(item.level, 3)}${item.level >= 3 ? " indent" : ""}` },
        h("span", { class: "lvl", text: "H" + item.level }),
        h("span", { class: "txt", text: clamp(item.text, 90) || "(empty)" })
      ));
    }
    if (d.headings.length > 60) {
      headBox.append(h("div", { class: "small muted", text: `… and ${d.headings.length - 60} more` }));
    }
  }
}

/* --------------------------------------------------------------- schema */

/** Walk a parsed JSON-LD document into individual schema entities. `@graph`
 *  and arrays are containers, not entities — so a site publishing one big graph
 *  (the Yoast/WordPress pattern) reads as neatly as one using a <script> per
 *  entity. Ten entities are far more common than ten scripts. */
function schemaEntities(doc) {
  const out = [];
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node["@graph"])) {
      const rest = { ...node };
      delete rest["@graph"];
      if (Object.keys(rest).some((k) => k !== "@context")) out.push(rest);
      node["@graph"].forEach(walk);
      return;
    }
    out.push(node);
  };
  walk(doc);
  return out;
}

const entityTypes = (e) => {
  const t = e && e["@type"];
  return Array.isArray(t) ? t.map(String) : t ? [String(t)] : [];
};

/** One line a human recognises without reading any JSON. */
function entitySummary(e) {
  const type = entityTypes(e)[0];
  const bits = [];
  const add = (v) => { if (v && bits.length < 3) bits.push(String(v)); };
  add(e.name || e.headline || e.alternateName);
  if (type === "FAQPage") {
    const n = (e.mainEntity || []).length;
    if (n) add(`${n} question${n === 1 ? "" : "s"}`);
  } else if (type === "BreadcrumbList" || type === "ItemList") {
    const n = (e.itemListElement || []).length;
    if (n) add(`${n} item${n === 1 ? "" : "s"}`);
  } else if (type === "VideoObject") {
    add(e.uploadDate ? String(e.uploadDate).slice(0, 10) : "");
  }
  if (bits.length < 2) {
    add(e.telephone);
    if (e.address && typeof e.address === "object") {
      add([e.address.addressLocality, e.address.addressRegion].filter(Boolean).join(", "));
    }
    if (typeof e.url === "string") add(e.url.replace(/^https?:\/\//, ""));
  }
  if (!bits.length) add(`${Object.keys(e).filter((k) => !k.startsWith("@")).length} properties`);
  return bits.join(" · ");
}

/** What this page's schema should contain, judged against what it already has. */
function renderSchemaTips() {
  const pane = panes.schema;
  const d = state.data || {};
  const blocks = (d.structured && d.structured.jsonLd) || [];
  const types = blocks.flatMap((b) => b.types || []);
  const tips = schemaTips({
    types,
    cards: (d.contacts && d.contacts.cards) || [],
    sameAs: d.sameAs || [],
    socialLinks: d.socialLinks || [],
    headings: d.headings || [],
    url: d.url || "",
    title: (state.tab && state.tab.title) || "",
    phone: ((d.contacts && d.contacts.phones) || [])[0] || "",
    address: ((d.contacts && d.contacts.cards) || []).map((c) => c.address).filter(Boolean)[0] || "",
    hasFaqPage: types.some((t) => /faqpage/i.test(t)),
    hasBreadcrumb: types.some((t) => /breadcrumblist/i.test(t)),
    hasArticle: types.some((t) => /article|blogposting|newsarticle/i.test(t)),
  });
  // diagnostics hook: lets a probe see exactly what the tips were judged on
  // (chrome-extension://…/panel.html → window.__siTips() in the console)
  window.__siTips = () => ({
    types, socialLinks: (d.socialLinks || []).length, cards: (d.contacts && d.contacts.cards) || [],
    phones: (d.contacts && d.contacts.phones) || [], url: d.url || "", title: (state.tab && state.tab.title) || "",
    tips: tips.map((t) => `${t.level}: ${t.title}`),
  });
  if (!tips.length) return;
  const todo = tips.filter((t) => t.level === "todo").length;
  const card = sectionCard(`Schema tips${todo ? ` — ${todo} to fix` : ""}`);
  pane.append(card);
  for (const tip of tips) {
    card.append(h("div", { class: "row" },
      pill(tip.level === "todo" ? "warn" : tip.level === "ok" ? "ok" : "info"),
      h("div", { class: "k", text: tip.level === "ok" ? "good" : tip.level === "todo" ? "fix" : "consider" }),
      h("div", { class: "v" },
        h("div", { text: tip.title }),
        tip.detail ? h("div", { class: "small muted", text: tip.detail }) : null)));
  }
  pane.append(h("div", { class: "small muted", text:
    "Judged locally against this page's own markup — no API, no score, nothing sent anywhere." }));
}

function renderSchema() {
  const pane = panes.schema;
  clearPane(pane);
  const blocks = state.data.structured.jsonLd || [];

  if (!blocks.length) {
    pane.append(h("div", { class: "hint" }, h("b", { text: "No JSON-LD on this page." }),
      h("div", { class: "small muted", text: "Rich results need schema.org markup — often added by SEO plugins." })));
    renderSchemaTips(); // with no schema at all the advice is the whole point
    return;
  }

  const parsed = blocks.map((b) => {
    if (!b.valid) return { block: b, entities: null };
    const text = String(b.json || "");
    if (text.length < b.size) return { block: b, entities: null, truncated: true };
    try {
      return { block: b, entities: schemaEntities(JSON.parse(text)) };
    } catch (e) {
      return { block: b, entities: null, error: String((e && e.message) || e) };
    }
  });
  const total = parsed.reduce((n, p) => n + (p.entities && p.entities.length ? p.entities.length : 1), 0);

  pane.append(h("div", { class: "hint small muted", text:
    `${blocks.length} JSON-LD block${blocks.length === 1 ? "" : "s"} · ${total} entit${total === 1 ? "y" : "ies"} · ${(blocks.reduce((n, b) => n + b.size, 0) / 1024).toFixed(1)} KB` }));

  parsed.forEach(({ block, entities, error, truncated }, i) => {
    if (!entities || !entities.length) {
      pane.append(h("details", { class: "sd" },
        h("summary", {},
          pill("bad"),
          h("div", { class: "types" }, h("span", { class: "small muted", text: "parse error" })),
          h("span", { class: "small muted", text: `${(block.size / 1024).toFixed(1)} KB` })),
        h("pre", { text: block.json })));
      if (error) pane.append(h("div", { class: "err", text: `block ${i + 1}: ${error}` }));
      else if (truncated) pane.append(h("div", { class: "err", text: `block ${i + 1}: bigger than the 20 KB the collector reads` }));
      else if (block.error) pane.append(h("div", { class: "err", text: `block ${i + 1}: ${block.error}` }));
      return;
    }

    let group = pane;
    if (entities.length > 1) {
      group = sectionCard(`block ${i + 1} · ${entities.length} entities · ${(block.size / 1024).toFixed(1)} KB`);
      pane.append(group);
    }

    entities.forEach((e, j) => {
      const types = entityTypes(e);
      const json = JSON.stringify(e, null, 2);
      const det = h("details", { class: "sd" },
        h("summary", {},
          pill("ok"),
          h("div", { class: "types" }, ...(types.length
            ? types.map((t) => h("span", { class: "type-chip", text: t }))
            : [h("span", { class: "small muted", text: "(no @type)" })])),
          h("div", { class: "sum small muted", text: entitySummary(e) }),
          h("span", { class: "small muted", text: `${(json.length / 1024).toFixed(1)} KB` })),
        h("pre", { text: json }));
      group.append(det);
    });

    // A block with several entities is shown above as one row per entity, which
    // means the panel re-wrote it. Offer the original beside it — and say why it
    // is there, because a bare "raw block 1" reads like an empty row.
    if (entities.length > 1) {
      group.append(h("details", { class: "sd raw" },
        h("summary", {},
          h("span", { class: "type-chip", text: "raw" }),
          h("div", { class: "sum small muted", text:
            `block ${i + 1} exactly as the site published it — the ${entities.length} rows above are this block, split into entities` }),
          h("span", { class: "small muted", text: `${(block.size / 1024).toFixed(1)} KB` })),
        h("pre", { text: block.json })));
    }
  });

  // what the schema should contain comes AFTER the schema itself: read what is
  // there first, then the advice — collapsed rows, like everything else here
  renderSchemaTips();
}

/* ----------------------------------------------------------------- tech */
/** Where a technology row should point: the product's own site when we know it,
 *  the asset we actually matched when we do not, a search as the last resort. */
function techHref(item) {
  if (TECH_URLS[item.name]) return { href: TECH_URLS[item.name], kind: "site" };
  const asset = (item.evidence || [])
    .map((e) => (String(e).match(/https?:\/\/[^\s]+/) || [])[0])
    .filter(Boolean)[0];
  if (asset) return { href: asset, kind: "asset" };
  return { href: "https://duckduckgo.com/?q=" + encodeURIComponent(item.name + " website technology"), kind: "search" };
}

function renderTech() {
  const pane = panes.tech;
  clearPane(pane);
  const tech = state.data.tech || [];
  if (!tech.length) {
    pane.append(h("div", { class: "hint", text: "Nothing recognised — either a hand-built site or markers are hidden." }));
    return;
  }
  // A missing "Site generator" is itself an answer, and a blank space reads as a
  // bug — real sites (abcconcretecutting.com) are agency-built with no meta tag
  // and no CMS assets at all, so say that instead of saying nothing.
  const hasGenerator = tech.some((t) => /site generator|cms|e-?commerce|page builder|e-commerce/i.test(t.category || ""));
  if (!hasGenerator) {
    const card = sectionCard("Site generator");
    card.append(h("div", { class: "small" }, h("b", { text: "None declared." }),
      h("div", { class: "small muted", text:
        "No generator meta tag, and no CMS or builder asset host in the page — the site does not announce what built it. "
        + `What it does run: ${tech.map((t) => t.name).slice(0, 6).join(", ")}. ` +
        "A hand-built or agency-developed site often looks exactly like this." })));
    pane.append(card);
  }

  const solid = tech.filter((t) => t.confidence !== "possible").length;
  pane.append(h("div", { class: "small muted", style: "margin-bottom:8px", text:
    `${tech.length} technolog${tech.length === 1 ? "y" : "ies"} found (${solid} certain, ${tech.length - solid} possible) — matched locally from page markup` }));
  const byCat = new Map();
  for (const t of tech) {
    if (!byCat.has(t.category)) byCat.set(t.category, []);
    byCat.get(t.category).push(t);
  }
  // within a category: solid detections before "possible" ones, then by name
  for (const list of byCat.values()) {
    list.sort((a, b) => (a.confidence === b.confidence ? a.name.localeCompare(b.name) : a.confidence === "solid" ? -1 : 1));
  }
  // What the site is BUILT WITH comes first — that is the question this pane is
  // opened to answer. Everything else (analytics, ads, support widgets) follows
  // in broad-to-narrow order; unknown categories land at the end, alphabetically.
  const CATEGORY_ORDER = [
    "Site generator", "CMS", "E-commerce", "Framework", "Library", "UI",
    "Server", "CDN", "Hosting", "Build tool",
    "Analytics", "Advertising", "Marketing", "Support", "Error tracking",
    "Payments", "Security", "Media", "Meta tags", "SEO plugin",
  ];
  const rank = (c) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  for (const [cat, items] of [...byCat.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))) {
    const catBox = sectionCard(cat);
    pane.append(catBox);
    for (const item of items) {
      const target = techHref(item);
      catBox.append(h("div", { class: "tech-item" },
        h("div", { class: "tech-wrap" },
          h("div", { class: "n" },
            h("a", {
              class: "tech-link",
              href: target.href,
              target: "_blank",
              rel: "noopener noreferrer",
              title: target.kind === "site" ? `Open ${item.name}'s own site`
                : target.kind === "asset" ? "Open the script or stylesheet we matched"
                : "Search for this technology",
            },
              h("span", { text: item.name }),
              h("span", { class: "arrow", text: " ↗" })),
            item.version ? h("span", { class: "ver-chip", text: "v" + item.version }) : null),
          h("div", { class: "e", text: item.evidence.join("  ·  ") })
        ),
        item.confidence === "possible"
          ? h("span", { class: "c", title: "Only weak signals matched — read this one as a maybe", text: "possible" })
          : null
      ));
    }
  }
  pane.append(h("div", { class: "hint small muted", text: "Detected locally from page markup — nothing is sent anywhere." }));
}

/* --------------------------------------------------------------- social */
/**
 * The social profiles a business publishes, each with a badge in the platform's
 * own colour and a link. Sources: the page's anchors and `sameAs` in its
 * structured data — classified locally by lib/social.js.
 */
function renderSocial() {
  const pane = panes.social;
  clearPane(pane);
  const d = state.data || {};
  const profiles = socialFromLinks([
    ...(d.socialLinks || []),
    ...((d.sameAs || []).map((u) => ({ href: u }))),
  ]);
  if (!profiles.length) {
    pane.append(h("div", { class: "hint", text:
      "No social profiles on this page — no profile links, and nothing in its sameAs structured data." }));
    return;
  }
  // the same profile often arrives twice (a page link and a sameAs entry), and
  // a tracking suffix makes two identical URLs look different
  const seen = new Set();
  const unique = profiles.filter((p) => {
    let key = p.url;
    try {
      const u = new URL(p.url);
      for (const k of [...u.searchParams.keys()]) {
        if (/^(utm_|fbclid|gclid|ref|source|mc_)/i.test(k)) u.searchParams.delete(k);
      }
      key = u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + (u.search || "");
    } catch (e) { /* keep the raw url */ }
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const social = unique.filter((p) => !isListing(p.platform));
  const listings = unique.filter((p) => isListing(p.platform));
  const card = sectionCard(`Social profiles (${unique.length})`);
  pane.append(card);

  const gridFor = (list) => {
    const grid = h("div", { class: "social-grid" });
    for (const p of list) {
      grid.append(h("a", {
        class: "social-card", href: p.url, target: "_blank", rel: "noopener noreferrer", title: p.url,
      },
        h("span", { class: "badge", style: `background:${p.color}`, text: p.mark }),
        h("span", { class: "who" },
          h("span", { class: "plat", text: p.platform }),
          h("span", { class: "handle mono", text: p.handle }),
          h("span", { class: "url", text: p.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 54) }))));
    }
    return grid;
  };
  if (social.length) {
    card.append(h("div", { class: "src-label", text: `Social media (${social.length})` }), gridFor(social));
  }
  if (listings.length) {
    card.append(h("div", { class: "src-label", text: `Business profiles and listings (${listings.length})` }), gridFor(listings));
  }
  card.append(h("div", { class: "small muted", text:
    "Read from the page's own links and its sameAs structured data — nothing is fetched from these platforms." }));
}

/* --------------------------------------------------------------- domain */
/**
 * A section as a card: the bordered block the age band uses — 1px frame, a 3px
 * stripe down the left, its title as the card header. Everything a pane groups
 * under a heading goes in one of these.
 */
function sectionCard(title, extraClass) {
  const b = h("section", { class: "block" + (extraClass ? " " + extraClass : "") });
  if (title) b.append(h("div", { class: "section-title", text: title }));
  return b;
}

/** A value that opens something useful in a new tab. */
function extLink(text, href, title) {
  if (!href) return String(text == null ? "" : text);
  return h("a", { class: "link mono", href, target: "_blank", rel: "noopener noreferrer",
    title: title || href, text: String(text == null ? "" : text) + " ↗" });
}

function kv(key, value, mono) {
  if (value == null || value === "" || (Array.isArray(value) && !value.length)) return null;
  return h("div", { class: "kv" },
    h("div", { class: "k", text: key }),
    value.nodeType
      ? h("div", { class: "v" + (mono ? " mono" : "") }, value)
      : Array.isArray(value)
        ? h("div", { class: "chips" }, ...value.map((v) => h("span", { class: "chip", text: String(v) })))
        : h("div", { class: "v" + (mono ? " mono" : ""), text: String(value) })
  );
}

/** append() that tolerates the nulls kv() returns for empty values */
/** A score card: the number, the band, and the rows that cost you points. */
function renderScoreCard(card, title, result, subtitle) {
  clearPane(card);
  const big = h("div", { class: "score-big", text: result.score === null ? "—" : String(result.score) });
  big.append(h("span", { class: "score-max", text: "/100" }));
  card.append(h("div", { class: "score-head" },
    h("div", { class: "score-title" }, h("b", { text: title }), h("div", { class: "small muted", text: subtitle })),
    big));
  card.append(h("div", { class: "small", text: `${result.band.toUpperCase()} · scored ${result.total} points of checks on this page` }));
  const worst = improvements(result);
  if (worst.length) {
    card.append(h("div", { class: "small muted", text: "What is costing you points:" }));
    for (const p of worst) {
      card.append(h("div", { class: "row" },
        pill(p.level === "warn" ? "warn" : "bad"),
        h("div", { class: "k", text: `−${Math.round(p.weight - p.earned)}` }),
        h("div", { class: "v" },
          h("div", { class: "small", text: `${p.label}${p.detail ? ` — ${p.detail}` : ""}` }),
          p.fix ? h("div", { class: "small muted", text: `→ ${p.fix}` }) : null)));
    }
  } else {
    card.append(h("div", { class: "small muted", text: "Nothing is dragging this down." }));
  }
}

function add(parent, ...nodes) {
  for (const n of nodes) if (n) parent.append(n);
}

/**
 * "Who hosts this website?" — answered from public records the extension already
 * has a reason to fetch: the domain's nameservers, its mail records, the response
 * headers, and the network that answers. Nothing is probed or scanned.
 */
/**
 * The reachability ladder. Each rung rules something out, and the last line
 * says whose fault it is in words — no uptime service is asked, because that
 * would mean sending the address you are debugging to somebody else.
 */
/** The Online? tab: one question, its own pane, drawn as a ladder. */
/** What the Online? pane shows until someone opens it: not blank, and honest
 *  about the fact that nothing has been tested yet. */
function renderReachPending() {
  const pane = panes.reach;
  if (!pane || !state.data || !/^https?:/i.test(state.data.url || "")) return;
  clearPane(pane);
  const box = sectionCard("Is it online?");
  box.append(
    h("div", { class: "hint", text: "Not tested yet." }),
    h("div", { class: "small muted", text: "Open this tab to test the path to this site: a DNS lookup, one response, and nothing else — no uptime service is asked." }),
    h("button", { class: "btn primary", text: "Test it now", onclick: () => { state.reachDone = true; renderReach(); } })
  );
  pane.append(box);
}

async function renderReach() {
  state.reachDone = true;
  const pane = panes.reach;
  clearPane(pane);
  const d = state.data || {};
  const invoked = tabIsInvoked();
  if (!d.url || !/^https?:/i.test(d.url)) {
    pane.append(h("div", { class: "hint" },
      h("b", { text: "Nothing to test." }),
      h("div", { class: "small muted", text: "Open this on an http(s) page to check whether the site is answering." })));
    return;
  }
  const box = sectionCard("Is it online?");
  pane.append(box);
  runReachSection(box, new URL(d.url).hostname, d.url, { readable: tabIsInvoked(), pageLoaded: !!(state.data && state.data.ok !== false) });
}

/** Ask the page itself for its own URL's status: same-origin, so nothing blocks it. */
async function pageFetchStatus(url) {
  try {
    // Ask the tab the panel SCANNED, never "the active tab of the current window": when the
    // panel is its own window, a full tab, or the side panel, that query returns the PANEL
    // itself — the fetch would then leave from the extension origin (cross-origin, blocked)
    // and report a failure that has nothing to do with the site. state.tab is the tab the
    // icon was clicked on, which is also the only tab this panel has a grant for.
    const tab = (state.tab && typeof state.tab.id === "number") ? state.tab : await getActiveTab();
    if (!tab || typeof tab.id !== "number") return null;
    const out = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: async (u) => {
        try {
          const r = await fetch(u, { method: "GET", credentials: "omit", redirect: "follow" });
          return { status: r.status };
        } catch (e) { return { error: String((e && e.message) || e) }; }
      },
      args: [url],
    });
    const first = Array.isArray(out) ? out[0] : null;
    return first && first.result ? first.result : null;
  } catch (e) { return null; }
}

async function runReachSection(box, host, url, opts = {}) {
  box.append(h("div", { class: "small muted", text: "testing the path to this site…" }));

  // Three independent probes, run together with hard timeouts. Sequentially they
  // cost the sum of three round trips (and one slow resolver made the card feel
  // stuck); in parallel it costs the slowest one, and never more than 6 seconds.
  const withTimeout = (run, ms = 6000) => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms);
    return run(ac.signal).finally(() => clearTimeout(timer));
  };
  const out = { online: null, dnsOk: null, addresses: [], status: null, opaque: false, refused: false, error: "", ms: 0 };
  // a probe that fails must never take the scan down with it
  const started = Date.now();

  const probeOnline = withTimeout(async (signal) => {
    try {
      await probeFetch("https://dns.google/resolve?name=example.com&type=A", { cache: "no-store", signal });
      out.online = true;
    } catch (e) {
      out.online = false;
      out.error = out.error || "the network did not answer";
    }
  });
  const probeDns = withTimeout(async (signal) => {
    try {
      // an IP literal is its own address: DNS would answer NXDOMAIN and the
      // panel would blame the domain instead of the server that is not running
      if (isIpAddress(host)) {
        out.addresses = [host];
        out.dnsOk = true;
        return;
      }
      const res = await cachedDns(host, "A");
      const ans = (res && res.answers) || [];
      out.addresses = ans.map((a) => (typeof a === "string" ? a : (a && (a.data || a.value)) || "")).filter(Boolean);
      out.dnsOk = out.addresses.length > 0;
    } catch (e) {
      out.dnsOk = null;
    }
  });
  const probeHttp = withTimeout(async (signal) => {
      // May this extension read that origin? If not (activeTab covers only the tab
      // the icon was clicked on), ask anyway but as no-cors: the reply is opaque,
      // which still answers "did the server respond" — and produces no CORS error
      // and no rejected promise to escape and fail the whole scan.
      const readable = !!opts.readable;
      // HEAD first because it is cheap, but plenty of blockers, VPNs and CDNs refuse HEAD
      // outright (a fast "Failed to fetch", not a timeout). The page itself is fetched with
      // GET, so retry that way before concluding anything about the server.
      let lastError = null;
      for (const method of ["HEAD", "GET"]) {
        try {
          const res = await probeFetch(url, {
            method, credentials: "omit", signal,
            redirect: readable ? "manual" : "follow",
            ...(readable ? {} : { mode: "no-cors" }),
          });
          out.method = method;
          if (!readable || res.type === "opaque") {
            out.opaque = true;
            return;
          }
          if (res.type === "opaqueredirect") {
            out.opaque = true;
          } else {
            out.status = res.status;
            out.refused = looksRefused(res.status, {
              server: res.headers.get("server") || "",
              "cf-ray": res.headers.get("cf-ray") || "",
              "cf-mitigated": res.headers.get("cf-mitigated") || "",
            }).refused;
          }
          return;
        } catch (e) {
          lastError = e;
        }
      }
      const msg = String((lastError && lastError.message) || lastError);
      out.error = /abort/i.test(msg) ? "the server did not answer within 6 seconds"
        : msg.replace(/^Failed to fetch$/, "the server did not answer");
  });

  await Promise.all([probeOnline, probeDns, probeHttp]);

  // The extension's own fetch can be refused by a blocker, a VPN or the CDN. The page can
  // always fetch its own origin — that is what it is already doing — so ask it, and read the
  // real status. Best effort: a page with a strict CSP may refuse, and then the honest
  // "not checkable" state stands.
  if (out.error && !out.status && !out.opaque) {
    const fromPage = await pageFetchStatus(url);
    if (fromPage && typeof fromPage.status === "number") {
      out.status = fromPage.status;
      out.fromPage = true;
      out.error = "";
      out.refused = looksRefused(fromPage.status, {}).refused;
    } else if (fromPage && fromPage.error) {
      // Say why the second opinion failed too, instead of leaving the row looking unexplained.
      out.pageFetchError = fromPage.error;
    }
  }
  out.ms = Date.now() - started;

  // the page in the tab is the strongest evidence there is: tell the verdict about it
  const result = reachVerdict({ ...out, pageLoaded: opts.pageLoaded === true });
  const hop = (label, state, value) => h("div", { class: "hop " + state },
    h("span", { class: "hop-dot" }),
    h("div", { class: "hop-body" },
      h("b", { text: label }),
      h("div", { class: "small muted", text: value })));
  const stateOf = (ok) => (ok === true ? "ok" : ok === false ? "bad" : "unknown");

  clearPane(box);
  // the headline: the whole point of the tab in one line
  box.append(h("div", { class: "reach-headline " + (result.online === false ? "bad" : result.blame === "you" ? "ok" : result.online ? "warn" : "unknown") },
    h("b", { text: result.online === false ? "Down" : result.blame === "you" ? "It is up" : result.online ? "Up, but blocked" : "Unclear" }),
    h("span", { class: "small", text: result.verdict })));

  // the ladder, drawn: three hops from this machine to the server
  const ladder = h("div", { class: "reach-ladder" });
  ladder.append(hop("Your connection", stateOf(out.online), out.online === false ? "no network" : out.online ? "working" : "not tested"));
  ladder.append(hop("DNS", stateOf(out.dnsOk), out.addresses.length ? out.addresses.slice(0, 2).join(", ") : out.dnsOk === false ? "does not resolve" : "not tested"));
  // A probe this browser refused is NOT the server failing. Saying so in red, right under a
  // headline that says "It is up", is how a checker loses its credibility — so the refused
  // case gets its own honest state and says which side the failure is on.
  const serverState = (out.status || out.opaque) ? "ok"
    : out.error ? (opts.pageLoaded ? "warn" : "bad")
    : "unknown";
  const serverText =    out.status ? `HTTP ${out.status}${out.refused ? " — refused" : ""}${out.fromPage ? " (read by the page itself)" : ""}`
    : out.opaque ? "answered"
    : out.error
      ? (opts.pageLoaded
          ? `not checkable — the extension's request was refused in ${out.ms} ms${out.pageFetchError ? ", and the page could not fetch it either" : ""}. This is this browser, not the site.`
          : out.error)
      : "not tested";
  ladder.append(hop("Server", serverState, serverText));
  box.append(ladder);

  box.append(h("div", { class: "small muted", text:
    `Checked in ${out.ms} ms — a DNS lookup, one response and nothing else. No uptime service is asked, `
    + "so this says nothing about whether the site is down for everyone." }));
  box.append(h("button", { class: "btn", text: "Check again",
    onclick: () => runReachSection(box, host, url, opts) }));
}

async function runWebHostSection(box, host) {
  try {
    const answers = (r) => ((r && r.answers) || [])
      .map((a) => (typeof a === "string" ? a : (a && (a.data || a.value || a.exchange || a.name)) || ""))
      .filter(Boolean);
    const [nsR, mxR, txtR, headers, server] = await Promise.all([
      cachedDns(host, "NS").catch(() => null),
      cachedDns(host, "MX").catch(() => null),
      cachedDns(host, "TXT").catch(() => null),
      fetchResponseHeaders(state.data.url).catch(() => ({})),
      serverNetwork(host).catch(() => null),
    ]);
    const info = describeHost({
      nameservers: answers(nsR), mxRecords: answers(mxR), txtRecords: answers(txtR), headers, server,
    });
    clearPane(box);
    for (const line of info.lines) {
      box.append(h("div", { class: "row" },
        h("div", { class: "k", text: line.label }),
        h("div", { class: "v" },
          line.href
            ? h("div", { class: "small" }, extLink(line.value, line.href))
            : h("div", { class: "small", text: line.value }),
          line.evidence ? h("div", { class: "small muted", text: `evidence: ${line.evidence}` }) : null)));
    }
    // canonical lookups for this exact domain: the registry record, what the
    // network announces, and the site itself
    box.append(h("div", { class: "row" },
      h("div", { class: "k", text: "Look up" }),
      h("div", { class: "v small" },
        extLink("registry record", rdapUrl(host), "The registry's own record for this domain"),
        h("span", { text: " · " }),
        extLink("site", "https://" + host, "Open the site"),
        server && server.asn ? h("span", {}, h("span", { text: " · " }),
          extLink("what AS" + server.asn + " announces", asnUrl(server.asn))) : null)));
    box.append(h("div", { class: "small muted", text:
      "From public records only — DNS, the response headers and the network that answers. Nothing is probed. "
      + "A site behind a CDN keeps its real server private; that is a fact about the setup, not a gap in the lookup." }));
  } catch (e) {
    clearPane(box);
    box.append(h("div", { class: "small muted", text: "The host lookup failed for this domain." }));
  }
}

async function runServerSection(box, host) {
  clearPane(box);
  box.append(h("div", { class: "small muted", text: "resolving the server's network…" }));
  try {
    const settings = await getSettings();
    const info = await serverNetwork(host);
    clearPane(box);
    if (!info) {
      box.append(h("div", { class: "small muted", text:
        "No address record came back for this host. That is either a host with no DNS entry "
        + "or the lookup itself failing — the panel cannot tell the two apart from here." }));
      return;
    }
    const flag = info.cc ? ccToEmoji(info.cc) : "";
    const v6 = info.ipv6 || "";
    const v6net = info.ipv6Network || null;
    // a host can answer on both families and their registrations can differ
    const v6Differs = !!(v6net && info.asn && v6net.asn !== info.asn);
    add(box,
      info.ip
        ? kv("IP address", extLink(info.ip, ipUrl(info.ip), `Look up ${info.ip}`), true)
        : kv("IP address", "(no IPv4 — IPv6 only)", true),
      v6 ? kv("IPv6 address", v6, true) : kv("IPv6 address", "none published", false),
      kv("Reverse DNS", info.ptr || "no PTR record", !!info.ptr),
      kv("Network", info.org || "", false),
      info.asn ? kv("ASN", extLink("AS" + info.asn, asnUrl(info.asn), `What AS${info.asn} announces`), true) : null,
      kv("Network country", `${flag} ${info.cc}`.trim(), false),
      kv("Registry", info.registry || "", true),
      kv("IPv4 prefix", info.prefix || "", true),
      v6net && v6net.prefix ? kv("IPv6 prefix", v6net.prefix, true) : null,
      v6Differs ? kv("IPv6 network", [v6net.org, v6net.asn ? `AS${v6net.asn}` : ""].filter(Boolean).join(" · "), false) : null,
      v6Differs && v6net.cc ? kv("IPv6 country", `${ccToEmoji(v6net.cc)} ${v6net.cc}`.trim(), false) : null
    );
    if (settings.geoInPanel) {
      const geo = await geoLookup(info.ip).catch(() => null);
      if (geo) {
        const gflag = geo.countryCode ? ccToEmoji(geo.countryCode) : "";
        add(box,
          kv("Server location", [geo.city, geo.region, geo.country].filter(Boolean).join(", "), false),
          kv("Location flag", `${gflag} ${geo.countryCode}`.trim(), false)
        );
        if (geo.countryCode && geo.countryCode !== info.cc) {
          box.append(h("div", { class: "hint small muted", text: "The network's country and the server's physical location differ — normal for CDNs and edge networks." }));
        }
      }
    }
  } catch (e) {
    clearPane(box);
    box.append(h("div", { class: "err", text: "Server lookup failed: " + e.message }));
  }
}

function svgNode(tag, attrs) {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
  return n;
}

/** Monthly Open PageRank history as a sparkline, plus the change over the window. */
function trendRow(history) {
  const pts = history.filter((p) => Number.isFinite(p.value));
  if (pts.length < 3) return h("span");
  const vals = pts.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const W = 150;
  const H = 26;
  const xy = pts.map((p, i) => [
    (i / (pts.length - 1)) * W,
    max === min ? H / 2 : H - ((p.value - min) / (max - min)) * (H - 4) - 2,
  ]);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const delta = vals[vals.length - 1] - vals[0];
  const colour = delta > 0.005 ? "#4ade80" : delta < -0.005 ? "#f87171" : "#8b90a0";
  const svg = svgNode("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: "spark" });
  svg.append(svgNode("path", {
    d, fill: "none", stroke: colour, "stroke-width": 1.5,
    "stroke-linejoin": "round", "stroke-linecap": "round",
  }));
  return h("div", { class: "row" },
    h("div", { class: "k", text: "PageRank trend" }),
    h("div", { class: "v trend" }, svg,
      h("span", { class: "small muted", text: `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta).toFixed(2)} over ${pts.length} months` }))
  );
}

/** Open PageRank is metered (free tier: 30,000 domains a month), so cache a
 *  result per domain per day; the cache is keyed by the key's tail so changing
 *  the key never reuses the old one's data. */
async function oprCached(domain, key) {
  const tag = String(key).slice(-6);
  const storeKey = `opr:${domain}`;
  try {
    const hit = (await api.storage.local.get(storeKey))[storeKey];
    if (hit && hit.tag === tag && Date.now() - hit.at < 24 * 3600 * 1000 && hit.data) {
      return {
        ...hit.data,
        history: (hit.data.history || []).map(([date, value]) => ({ date, value, estimated: false })),
      };
    }
  } catch (e) { /* treat as a miss */ }

  const fresh = await openPageRank(domain, key);
  const history = (fresh.history || []).slice(-24);
  const data = { ...fresh, history };
  try {
    await api.storage.local.set({
      [storeKey]: {
        at: Date.now(),
        tag,
        data: { ...data, history: history.map((h2) => [h2.date, h2.value]) },
      },
    });
  } catch (e) { /* cache is best-effort */ }
  return data;
}

function scoreBar(score, label = "Popularity") {
  const color = score >= 66 ? "#4ade80" : score >= 33 ? "#fbbf24" : "#f87171";
  return h("div", { class: "row" },
    h("div", { class: "k", text: label }),
    h("div", { class: "v" },
      h("div", { class: "bar" }, h("i", { style: `width:${Math.max(2, Math.min(100, score))}%;background:${color}` }))
    )
  );
}

async function runRankingSection(box, domain) {
  clearPane(box);
  box.append(h("div", { class: "small muted", text: "ranking…" }));
  const rows = [];
  const settings = await getSettings();

  let rank = null;
  let indexError = null;
  let indexMissing = false;
  try {
    const text = await loadTranco({ cacheOnly: true });   // never downloads on its own
    if (text) rank = trancoLookup(text, domain);
    else indexMissing = true;
  } catch (e) {
    indexError = e.message;
  }

  // The section starts at the real thing — the bundled Tranco list. A local
  // composite ("Site Inspector score") used to sit above it; removed on the
  // owner's call, because a self-invented 0-100 next to real ranks reads as one
  // more made-up number, which is exactly what this extension exists to avoid.
  if (indexError) {
    rows.push(kv("Tranco", "error: " + indexError, false));
  } else if (indexMissing) {
    // no list yet: it is a one-off 0.9 MB download the reader chooses, not
    // something the extension does to them the first time they open a tab
    rows.push(kv("Tranco index", h("span", {},
      h("button", {
        class: "btn small",
        text: "Download the Tranco top-100k (≈0.9 MB)",
        title: "Fetched once from tranco-list.eu and cached in this browser",
        onclick: async (ev) => {
          const btn = ev.currentTarget;
          btn.disabled = true;
          btn.textContent = "asking for permission…";
          try {
            const granted = await api.permissions.request({ origins: ["https://tranco-list.eu/*"] });
            if (!granted) {
              btn.textContent = "permission declined — rank unavailable";
              btn.disabled = false;
              return;
            }
            btn.textContent = "downloading…";
            await loadTranco({ force: true });
            btn.textContent = "downloaded";
            renderDomain();
          } catch (e) {
            btn.textContent = "download failed — click to retry";
            btn.disabled = false;
            console.warn("Tranco download failed:", e);
          }
        },
      }),
      h("div", { class: "small muted", text:
        "One request to tranco-list.eu, cached locally and reused. Until then, ranking is simply left out." })), false));
  } else if (rank) {
    rows.push(kv("Tranco rank", `#${rank.toLocaleString()} of 1,000,000`, true));
    rows.push(kv("Tranco popularity", `${trancoScore(rank)}/100`, true));
  } else {
    rows.push(kv("Tranco rank", "not in the top 1,000,000", false));
  }

  if (settings.openPageRankKey) {
    try {
      const opr = await oprCached(domain, settings.openPageRankKey);
      rows.push(kv("Open PageRank", `${opr.pr.toFixed(2)}/10`, true));
      rows.push(scoreBar(Math.round(opr.pr * 10), "Authority"));
      if (opr.rank) rows.push(kv("Global rank", `#${opr.rank.toLocaleString()}`, true));
      if (opr.referringDomains) rows.push(kv("Referring domains", opr.referringDomains.toLocaleString(), true));
      if ((opr.history || []).length > 2) rows.push(trendRow(opr.history));
      if (opr.asOf) rows.push(h("div", { class: "small muted", text: `Open PageRank data as of ${opr.asOf}` }));
    } catch (e) {
      rows.push(h("div", { class: "hint small muted" },
        h("b", { text: "Open PageRank" }),
        h("div", { text: describeOprError(e) })
      ));
    }
  } else {
    rows.push(h("div", { class: "hint small muted" },
      h("b", { text: "Global lists stop at the world's top 1M domains." }),
      h("div", { text: "For a third-party popularity number on a smaller site, add a free Open PageRank key in the extension settings — it indexes hundreds of millions of domains." }),
      h("div", { class: "row-actions" },
        h("button", { class: "btn primary", text: "Open settings", onclick: () => openSettings() }),
        h("a", { class: "link", href: "https://openpagerank.keywordseverywhere.com/", target: "_blank", rel: "noopener", text: "Create a key →" })
      )
    ));
  }

  clearPane(box);
  add(box, ...rows);
}

const link = (href, text, cls) => h("a", {
  class: "link" + (cls ? " " + cls : ""), href, target: "_blank", rel: "noopener", text: String(text),
});
const mailLink = (addr) => link(`mailto:${addr}`, addr, "mono");
const telLink = (num) => link(`tel:${String(num).replace(/[^+\d]/g, "")}`, num, "mono");

// `value` may be a string or a node: pass it as a child, never as `text`
// (h() assigns textContent, which stringifies an element to "[object …]").
const contactLine = (label, value, mono) => h("div", { class: "contact-line" },
  h("span", { class: "k", text: label }),
  h("span", { class: "v" + (mono ? " mono" : "") }, value));

/** What the page itself publishes about the people behind it. Registries redact
 *  registrant details, so this is usually the only honest source — read locally. */
/** Addresses published on the page being inspected, from all four sources. */
function pageEmails() {
  const c = (state.data && state.data.contacts) || {};
  const fromLinks = (c.mailto || []).flatMap((href) => {
    try { return emailsFromText(decodeURIComponent(String(href).replace(/^mailto:/i, ""))); }
    catch (e) { return emailsFromText(String(href).replace(/^mailto:/i, "")); }
  });
  const fromCf = (c.cfemail || []).map(decodeCfEmail).filter(Boolean);
  return mergeEmails([
    { emails: (c.cards || []).map((x) => x.email).filter(Boolean), source: "structured data" },
    { emails: fromLinks, source: "mailto link" },
    { emails: fromCf, source: "obfuscated markup" },
    { emails: emailsFromText(c.textSample || ""), source: "page text" },
  ]);
}

/** Same number, different spelling: "+1-888-628-8646" and "18888288646" are one
 *  number, and showing both made the owner think we were padding the list. */
const phoneDigits = (value) => String(value || "").replace(/\D/g, "").slice(-10);

/** Join nodes with a separator, keeping them nodes so links stay clickable. */
const joinNodes = (nodes, separator) => nodes.flatMap((n, i) => (i ? [document.createTextNode(separator), n] : [n]));

/**
 * Everything the site publishes about itself, collected first and then rendered
 * ONCE — all inside the card. The owner's words: "it should be in the box, not
 * below" — a second row repeating the card's own email read as padding.
 */
function renderSiteContacts(box) {
  const c = (state.data && state.data.contacts) || {};
  // Yoast and friends publish the same organisation twice (a site-wide graph plus
  // a page-level one), so identical cards have to collapse — the owner sees one
  // company, not the same company listed twice.
  const cards = [];
  const cardKeys = new Map();
  for (const card of (c.cards || []).filter((x) => x.name || x.email || x.phone || x.address)) {
    // identity, not spelling: the site-wide graph and the page-level entry carry
    // the same business with slightly different fields
    const id = [String(card.name || "").toLowerCase(),
      card.phone ? phoneDigits(card.phone) : "",
      String(card.email || "").toLowerCase()].join("|");
    const key = id.replace(/\|/g, "") ? id : "addr|" + String(card.address || "").toLowerCase();
    const existing = cardKeys.get(key);
    if (existing) {
      // keep what each copy knows: one may have the address, the other the URL
      if (!existing.address && card.address) existing.address = card.address;
      if (!existing.url && card.url) existing.url = card.url;
      if (!existing.types.length && (card.types || []).length) existing.types = card.types;
      continue;
    }
    const copy = { ...card, types: (card.types || []).slice() };
    cardKeys.set(key, copy);
    cards.push(copy);
  }
  box.append(h("div", { class: "src-label", text: "Published on this page" }));

  const phones = [];
  const emails = [];
  const seenPhones = new Set();
  const seenEmails = new Set();
  const takePhone = (phone) => {
    const key = phoneDigits(phone);
    if (!key || seenPhones.has(key)) return;
    seenPhones.add(key);
    phones.push(phone);
  };
  const takeEmail = (email) => {
    const key = String(email || "").toLowerCase();
    if (!key || seenEmails.has(key)) return;
    seenEmails.add(key);
    emails.push(email);
  };
  for (const card of cards) {
    if (card.phone) takePhone(card.phone);
    if (card.email) takeEmail(card.email);
  }
  for (const phone of (c.phones || [])) takePhone(phone);
  for (const found of pageEmails()) takeEmail(found.email);

  const primary = cards[0] || null;
  const cardEl = h("div", { class: "contact-card" });
  if (primary) {
    cardEl.append(h("div", { class: "who" },
      h("b", { text: primary.name || "(unnamed)" }),
      ...(primary.types || []).map((t) => h("span", { class: "type-chip", text: t }))));
  }

  const phoneValues = h("span", { class: "v vals" }, ...joinNodes(phones.map(telLink), ", "));
  const emailValues = h("span", { class: "v vals" }, ...joinNodes(emails.map(mailLink), ", "));
  let phoneLine = phones.length
    ? h("div", { class: "contact-line" }, h("span", { class: "k", text: "phone" }), phoneValues) : null;
  let emailLine = emails.length
    ? h("div", { class: "contact-line" }, h("span", { class: "k", text: "email" }), emailValues) : null;
  const addressLine = primary && primary.address
    ? h("div", { class: "contact-line" }, h("span", { class: "k", text: "address" }),
        h("span", { class: "v", text: primary.address })) : null;
  const siteLine = primary && primary.url
    ? h("div", { class: "contact-line" }, h("span", { class: "k", text: "site" }),
        h("span", { class: "v" }, link(primary.url, primary.url.replace(/^https?:\/\//, ""), "mono"))) : null;

  // The people the site names: owner, manager, staff. Each entry keeps the
  // phrase it came from as its tooltip, so a guess can be checked.
  const people = mergePeople([
    peopleFromStructured(c.people || []),
    peopleFromText(c.textSample || ""),
    peopleFromEmails(emails),
  ]);
  const peopleLine = people.length
    ? h("div", { class: "contact-line" }, h("span", { class: "k", text: "people" }),
        h("span", { class: "v vals" }, ...joinNodes(people.map((p) => h("span", {
          class: "person",
          title: p.evidence ? `from the ${p.sources.join(" + ")} — “${p.evidence}”` : `from the ${p.sources.join(" + ")}`,
        },
          h("span", { class: "pname", text: p.name }),
          p.role ? h("span", { class: "prole", text: " · " + p.role }) : null)), ", ")))
    : null;
  const pending = h("div", { class: "contact-line" },
    h("span", { class: "k" }), h("span", { class: "v small muted", text: "checking the site's pages…" }));

  cardEl.append(...[phoneLine, emailLine, addressLine, siteLine, peopleLine].filter(Boolean));
  if (!phones.length && !emails.length && !primary) {
    box.append(h("div", { class: "small muted", text: "Nothing found — no organisation markup, no mailto: or tel: links on this page." }));
  } else {
    cardEl.append(pending);
    box.append(cardEl);
  }
  // a second markup entity (Person, second Organization…) keeps its own card
  for (const extra of cards.slice(1)) {
    box.append(h("div", { class: "contact-card" },
      h("div", { class: "who" },
        h("b", { text: extra.name || "(unnamed)" }),
        ...(extra.types || []).map((t) => h("span", { class: "type-chip", text: t }))),
      extra.phone ? contactLine("phone", telLink(extra.phone)) : null,
      extra.email ? contactLine("email", mailLink(extra.email)) : null,
      extra.address ? contactLine("address", extra.address, false) : null
    ));
  }

  // the site's other pages feed the SAME email line — one place, no repetition
  const putEmail = (email) => {
    const key = String(email || "").toLowerCase();
    if (!key || seenEmails.has(key)) return;
    seenEmails.add(key);
    if (emailValues.childNodes.length) emailValues.append(", ");
    emailValues.append(mailLink(email));
    if (!emailLine) {
      emailLine = h("div", { class: "contact-line" }, h("span", { class: "k", text: "email" }), emailValues);
      cardEl.insertBefore(emailLine, pending);
    }
  };
  // A phone found AFTER the card was built has to insert its own line — the
  // email path has done this from the start; phones only appended to an array
  // that had already been rendered, so a number found on another page vanished.
  const putPhone = (phone) => {
    const key = phoneDigits(phone);
    if (!key || seenPhones.has(key)) return;
    seenPhones.add(key);
    phones.push(phone);
    if (phoneValues.childNodes.length) phoneValues.append(", ");
    phoneValues.append(telLink(phone));
    if (!phoneLine) {
      phoneLine = h("div", { class: "contact-line" }, h("span", { class: "k", text: "phone" }), phoneValues);
      cardEl.insertBefore(phoneLine, pending);
    }
  };
  const origin = new URL(state.data.url).origin;
  // An application view (a URL whose real address is a fragment — GMail's
  // #inbox, any hash-routed SPA) is not a document: it has no contact page to
  // hunt and re-fetching it only produces a blocked request. Skip both.
  const appView = /#\S/.test(state.data.url);
  if (appView) {
    pending.remove();
    cardEl.append(h("div", { class: "small muted", text:
      "This looks like an application view (the address carries a #route), so the site-wide contact hunt was skipped." }));
    return;
  }
  // the current page's own HTML often prints a number the DOM scan never sees
  // (a tel: link added by script, a number inside a template placeholder)
  // manual, not follow: a redirect to another host logged a CORS error on every scan of
  // a site that does it (youtube → google.com/sorry). An opaque redirect is handled.
  probeFetch(state.data.url, { readable: true, redirect: "manual" })
    .then((res) => (res.ok && res.type !== "opaqueredirect" ? res.text() : ""))
    .then((html) => { for (const p of phonesFromHtml(html || "")) putPhone(p.display); })
    .catch(() => { /* keep the collector's phones */ });
  huntSiteEmails(origin).then(({ found, phones, failed, redirected }) => {
    for (const f of found) putEmail(f.email);
    for (const p of phones || []) putPhone(p.display);
    pending.remove();
    const unreachable = (failed || []).filter((f) => !(f.status === 404 || f.status === 410));
    if (unreachable.length) {
      cardEl.append(h("div", { class: "small muted", text:
        `${unreachable.length} of the site's other pages could not be read` }));
    }
    const offsite = (redirected || []).length;
    if (offsite) {
      cardEl.append(h("div", { class: "small muted", text:
        `${offsite} page${offsite === 1 ? "" : "s"} redirect to another domain and cannot be read from here` }));
    }
  }).catch(() => {
    pending.remove();
  });
}

/**
 * The list behind a countable audit finding. Collapsed by default so the pane
 * still scans, and each image entry can point at itself on the page.
 */
function offenderList(items, kind = "item") {
  if (!items || !items.length) return null;
  const det = h("details", { class: "offenders" });
  det.append(h("summary", {},
    h("span", { class: "small muted", text: `what are they? ${items.length} ${kind}${items.length === 1 ? "" : "s"}` })));
  const ol = h("ol", { class: "offender-list" });
  for (const it of items) {
    const li = h("li", {});
    const main = h("div", { class: "row-main" },
      it.text ? h("span", { class: "tag mono", text: it.text }) : null,
      h("span", { class: "name mono", text: it.name || it.text || "(unnamed)", title: it.src || "" }),
      it.note ? h("span", { class: "note small muted", text: it.note }) : null);
    li.append(main);
    if (Number.isInteger(it.index)) {
      li.append(h("button", {
        class: "show-btn", text: "◎ show on page",
        title: "Scroll to it and outline it for a few seconds",
        onclick: (ev) => { ev.preventDefault(); highlightElement(it.index, ev.currentTarget); },
      }));
    }
    ol.append(li);
  }
  det.append(ol);
  return det;
}

/** Outline an element on the inspected page — the missing half of an audit. */
async function highlightElement(index, btn) {
  // Point at the tab this panel actually scanned — not "the active tab of the
  // current window", which in window mode or the side panel is the panel itself.
  let tab = state.tab;
  if (!tab || tab.id == null) {
    try {
      tab = await getActiveTab();
    } catch (e) { /* handled below */ }
  }
  const tabId = tab && tab.id;
  if (tabId == null) {
    setStatus("open this from the page you are auditing to point at elements");
    return;
  }
  try {
    const [res] = await api.scripting.executeScript({
      target: { tabId },
      func: (idx) => {
        const el = document.images[idx];
        if (!el) return "gone";
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        const prev = el.style.outline;
        const prevOffset = el.style.outlineOffset;
        el.style.outline = "3px solid #ff4655";
        el.style.outlineOffset = "2px";
        setTimeout(() => { el.style.outline = prev; el.style.outlineOffset = prevOffset; }, 2800);
        return "ok";
      },
      args: [index],
    });
    const okdone = res && res.result === "ok";
    setStatus(okdone ? `outlined image #${index + 1} on the page` : "that image is not on the page any more");
    if (okdone && btn) {
      btn.classList.add("done");
      setTimeout(() => btn.classList.remove("done"), 2800);
    }
  } catch (e) {
    setStatus("cannot reach the page: " + (e.message || e).toString().slice(0, 90));
  }
}

/**
 * The addresses a business publishes on its contact/about pages rather than on
 * the page you happen to be on. Same-origin fetches only (nothing leaves the
 * site), cookies omitted, at most three pages, once per scan.
 */
/**
 * The site's own sitemap, when it publishes one. Site links rarely mention the
 * terms page — but terms pages are exactly where a business prints the owner's
 * address (that is how the commercial tools find it too), and WordPress/Yoast
 * sites list every page in sitemap.xml. Same origin, no cookies, cached per scan.
 */
async function siteSitemapUrls(origin) {
  if (state.sitemapUrls) return state.sitemapUrls;
  const out = [];
  const grab = async (url) => {
    try {
      const res = await probeFetch(url, { readable: true, redirect: "manual" });
      if (!res.ok || res.type === "opaqueredirect") return "";
      return (await res.text()).slice(0, 400000);
    } catch (e) {
      return "";
    }
  };
  try {
    const first = parseSitemap(await grab(new URL("/sitemap.xml", origin).href));
    if (first.isIndex) {
      // one level deep is enough, and prefer the pages sitemap over the posts one
      const children = first.urls
        .filter((u) => /sitemap|page|post|content/i.test(u))
        .sort((a, b) => (/page/i.test(b) ? 1 : 0) - (/page/i.test(a) ? 1 : 0))
        .slice(0, 2);
      for (const child of children) {
        const parsed = parseSitemap(await grab(child));
        out.push(...parsed.urls);
      }
    } else {
      out.push(...first.urls);
    }
  } catch (e) {
    /* a site without a sitemap is normal */
  }
  state.sitemapUrls = out.slice(0, 400);
  return state.sitemapUrls;
}

async function huntSiteEmails(origin) {
  if (state.emailHunt) return state.emailHunt;
  const hrefs = ((state.data && state.data.contacts && state.data.contacts.links) || []);
  const fromSitemap = await siteSitemapUrls(origin).catch(() => []);
  const targetList = contactPageCandidates(hrefs, origin, fromSitemap);
  // A link that only changes the fragment is a VIEW inside the current page —
  // GMail's #inbox and #spam, a tab strip, a same-page anchor — never a contact
  // page. Fetching those earned CORS errors in the console for nothing.
  const here = (() => { try { return new URL(state.data.url).pathname.replace(/\/+$/, ""); } catch (e) { return null; } })();
  const targets = targetList.filter((u) => {
    try {
      const p = new URL(u).pathname.replace(/\/+$/, "");
      return here === null || p !== here;
    } catch (e) {
      return false;
    }
  });
  const found = [];
  const phones = [];
  const scanned = [];
  const failed = [];
  const redirected = [];
  for (const url of targets) {
    try {
      const res = await probeFetch(url, { readable: true, redirect: "manual" });
      if (res.type === "opaqueredirect" || res.status === 0) {
        // the site answers this page from another host, which the browser will
        // not let an extension read — say that instead of logging a CORS error
        redirected.push({ url });
        continue;
      }
      if (!res.ok) { failed.push({ url, status: res.status }); continue; }
      const html = (await res.text()).slice(0, 500000);
      scanned.push(url);
      for (const email of emailsFromHtml(html)) {
        if (!found.some((f) => f.email === email)) {
          found.push({ email, source: new URL(url).pathname, url });
        }
      }
      // the same pages carry the phone numbers — a plain-text number with no
      // tel: link is invisible to the collector, which is how 786 442-1975 hid
      for (const p of phonesFromHtml(html)) {
        if (!phones.some((f) => f.number === p.number)) {
          phones.push({ ...p, source: new URL(url).pathname, url });
        }
      }
    } catch (e) {
      failed.push({ url, status: 0 }); // network error, not an HTTP answer
    }
  }
  state.emailHunt = { found, phones, scanned, failed, redirected, sitemapCount: fromSitemap.length };
  return state.emailHunt;
}

/** What the registry publishes — often only the registrar, with every registrant
 *  field redacted. Saying that out loud beats an empty section. */
function renderRegistryContacts(box, r) {
  box.append(h("div", { class: "src-label", text: "Registry record (RDAP)" }));
  if (!r) {
    box.append(h("div", { class: "small muted", text: "Registry lookup failed — no registry contacts to show." }));
    return;
  }
  const contacts = (r.contacts || []).filter((c) => (c.roles || []).length);
  const labelOf = (roles) => roles.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(" + ");
  if (!contacts.length) {
    box.append(h("div", { class: "small muted", text: "The registry published no contact entities." }));
  }
  const seen = new Set();
  for (const c of contacts) {
    const who = c.org || c.name;
    // An address fragment is NOT the contact: a redacted registrant came out as
    // "Fl" (the region field of Florida) and read as if the registry had
    // published a name. Only real identifiers count as "who".
    const hasWho = !!(who || c.email || c.phone);
    const bits = [who, c.email, c.phone].filter(Boolean);
    if (hasWho && c.address) bits.push(c.address);
    const key = labelOf(c.roles) + "|" + bits.join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    if (!bits.length) {
      box.append(h("div", { class: "row" },
        h("div", { class: "k", text: labelOf(c.roles) }),
        h("div", { class: "v small muted", text: c.address
          ? `withheld by the registry — all it publishes is the region "${c.address}"`
          : "withheld by the registry" })));
      continue;
    }
    const nodes = [];
    const add = (n) => { if (nodes.length) nodes.push(" · "); nodes.push(n); };
    if (who) add(h("span", { text: who }));
    if (c.email) add(mailLink(c.email));
    if (c.phone) add(telLink(c.phone));
    if (c.address) add(h("span", { text: c.address }));
    box.append(h("div", { class: "row" },
      h("div", { class: "k", text: labelOf(c.roles) }),
      h("div", { class: "v" }, ...nodes)));
  }
  const withheld = (r.redacted || []).filter((f) => /^Registrant /i.test(f));
  if (withheld.length) {
    box.append(h("div", { class: "hint small muted" },
      h("b", { text: `${withheld.length} registrant fields are withheld by the registry. ` }),
      h("span", { text: `${withheld.slice(0, 4).join(", ")}${withheld.length > 4 ? ", …" : ""} removed under registry policy — no free WHOIS/RDAP lookup can return them. On most sites the markup above is the reliable source.` })));
  }
}

function renderDomain() {
  const pane = panes.domain;
  clearPane(pane);
  const host = new URL(state.data.url).hostname;
  const domain = registrableDomain(host);
  // First thing in the pane: how old this domain is. Everything else — host,
  // contacts, server — is secondary to that.
  const ageBand = h("div", { class: "age-band pending" },
    h("span", { class: "ico", text: "🗓" }),
    h("span", { class: "t small muted", text: "age: reading the registration date…" }));
  pane.append(ageBand);

  const targetBox = sectionCard("Target");
  targetBox.append(kv("Host", link(`https://${host}/`, host), true));
  targetBox.append(kv("Registrable", link(`https://${domain}/`, domain), true));
  pane.append(targetBox);

  // contacts: the site's own published details, then the (often redacted) registry record
  const contactsBox = sectionCard("Contacts");
  pane.append(contactsBox);
  renderSiteContacts(contactsBox);

  // Web Host sits above Server: "who hosts this site" is the question people ask
  // first; the Server card is the detail behind that answer.
  const hostBox = sectionCard("Web Host");
  hostBox.append(h("div", { class: "small muted", text: "reading the public records…" }));
  const serverBox = sectionCard("Server");
  const rankBox = sectionCard("Ranking");
  const rdapBox = sectionCard("Registration (RDAP)");
  const dnsBox = sectionCard("DNS records");
  pane.append(hostBox, serverBox, rankBox, rdapBox, dnsBox);
  pane.append(h("div", { class: "hint small muted", text: "DNS goes to dns.google, registration data to rdap.org. Rankings are computed locally from a bundled Tranco list." }));

  const run = async () => {
    clearPane(rdapBox);
    clearPane(dnsBox);
    rdapBox.append(h("div", { class: "small muted", text: "looking up RDAP…" }));
    dnsBox.append(h("div", { class: "small muted", text: "querying DNS…" }));
    rankBox.append(h("div", { class: "small muted", text: "ranking…" }));
    runServerSection(serverBox, host);
    runWebHostSection(hostBox, host);
    // the reach ladder is NOT run here any more: it sends a HEAD to the site's
    // own server with a 6s ceiling, and doing that on every scan made the whole
    // panel feel slow for a tab the user may never open.

    const rdapDone = rdapLookup(domain).then((r) => {
      clearPane(rdapBox);
      const events = r.events || {};
      const expires = events.expiration ? new Date(events.expiration) : null;
      const daysLeft = expires ? Math.round((expires - Date.now()) / 86400000) : null;
      rdapBox.append(
        kv("Registrar", r.registrar || "not disclosed"),
        kv("Status", (r.status || []).slice(0, 6)),
        kv("Registered", events.registration ? new Date(events.registration).toLocaleDateString() : ""),
        kv("Expires", expires ? expires.toLocaleDateString() + (daysLeft != null ? ` (${daysLeft} days)` : "") : ""),
        kv("Last changed", events["last changed"] ? new Date(events["last changed"]).toLocaleDateString() : ""),
        kv("Nameservers", (r.nameservers || []).slice(0, 8), true)
      );
      if (daysLeft != null) {
        const cls = daysLeft < 30 ? "red" : daysLeft < 90 ? "chip" : "green";
        rdapBox.append(h("div", { class: "chips" }, h("span", { class: "chip " + cls, text: daysLeft < 30 ? "⚠ renews very soon" : daysLeft < 90 ? "renews within 90 days" : "comfortable renewal window" })));
      }
      if (!r.registrar && !r.events.registration) {
        rdapBox.append(h("div", { class: "small muted", text: "Registry returned limited data (common for some TLDs)." }));
      }
      const registered = events.registration ? new Date(events.registration) : null;

      clearPane(ageBand);
      ageBand.classList.remove("pending");
      const age = registered ? humanAge(registered) : null;
      if (age) {
        ageBand.classList.add(age.years < 1 ? "young" : "settled");
        const changed = events["last changed"] ? new Date(events["last changed"]) : null;
        ageBand.append(
          h("span", { class: "ico", text: "🗓" }),
          h("div", { class: "t" },
            h("div", { class: "age-line" }, h("b", { text: `Age ${age.label}` })),
            h("div", { class: "small muted age-sub" },
              h("span", { text: `since ${registered.toLocaleDateString()}` }),
              changed
                ? h("span", { text: ` · updated ${changed.toLocaleDateString()} (${relativeSince(changed)})` })
                : null),
            expires
              ? h("div", { class: "small muted age-sub" + (daysLeft != null && daysLeft < 30 ? " urgent" : daysLeft != null && daysLeft < 90 ? " expiring" : "") },
                  h("span", { text: `expires ${expires.toLocaleDateString()} (${relativeSince(expires)})` }))
              : null)
        );
      } else {
        ageBand.append(h("span", { class: "t small muted", text: "age unavailable — the registry returned no creation date" }));
      }

      renderRegistryContacts(contactsBox, r);

      return registered ? Math.max(0, Math.round((Date.now() - registered) / 86400000)) : null;
    }).catch((e) => {
      clearPane(rdapBox);
      const noService = /HTTP 404/.test(String(e.message || ""));
      rdapBox.append(h("div", { class: "err", text: noService ? "No RDAP record for this domain." : "RDAP failed: " + e.message }));
      rdapBox.append(h("div", { class: "small muted", text: noService
        ? "Plenty of registries publish no RDAP service at all (most ccTLDs, e.g. .de) and public suffixes like github.io have no registration of their own. There is nothing to fetch — not an error on your side."
        : "Some registries restrict automated queries, or the redirect target is unreachable." }));
      renderRegistryContacts(contactsBox, null);
      return null;
    });

    // Ranking no longer depends on RDAP (the local score that consumed the
    // domain's age is gone), so it renders as soon as the Tranco index is read.
    runRankingSection(rankBox, domain);

    const types = ["A", "AAAA", "NS", "MX", "TXT"];
    Promise.all(types.map((t) => cachedDns(host, t).catch((e) => ({ type: t, error: e.message, answers: [] }))))
      .then((results) => {
        clearPane(dnsBox);
        for (const r of results) {
          const block = h("div", { class: "dns-block" });
          block.append(h("div", { class: "t" },
            h("b", { text: r.type }),
            r.error ? h("span", { class: "err small", text: r.error }) : h("span", { class: "small muted", text: r.answers.length ? "" : "none" })
          ));
          for (const a of r.answers.slice(0, 8)) {
            block.append(h("div", { class: "answers", text: clamp(a.data, 90) }));
          }
          dnsBox.append(block);
        }
      });
  };

  if (!state.domainDone) {
    state.domainDone = true;
    run();
  }
}

/* --------------------------------------------------------------- images */
function renderImages() {
  const pane = panes.images;
  clearPane(pane);
  const all = state.data.images.list || [];
  const visible = state.hidePixels ? all.filter((i) => !i.pixel) : all;

  const toolbar = h("div", { class: "img-toolbar" });
  const countLabel = h("span", { class: "small muted", text: `${state.selected.size} selected` });
  const refreshCount = () => { countLabel.textContent = `${state.selected.size} selected`; };

  toolbar.append(
    h("button", { class: "btn", text: "All", onclick: () => {
      for (const img of visible) state.selected.add(img.src);
      renderImages();
    } }),
    h("button", { class: "btn", text: "None", onclick: () => {
      state.selected.clear();
      renderImages();
    } }),
    h("button", { class: "btn primary", text: "Download", onclick: async (e) => {
      const urls = [...state.selected];
      if (!urls.length) return;
      e.target.disabled = true;
      let queued = 0;
      for (const url of urls.slice(0, 100)) {
        try {
          await api.downloads.download({ url, conflictAction: "uniquify" });
          queued += 1;
        } catch (err) { /* skip unfetchable */ }
      }
      setStatus(`queued ${queued} download${queued === 1 ? "" : "s"}`);
      e.target.disabled = false;
    } }),
    h("label", {},
      h("input", { type: "checkbox", checked: state.hidePixels, onchange: (e) => {
        state.hidePixels = e.target.checked;
        renderImages();
      } }),
      "hide 1×1 pixels"
    ),
    countLabel
  );
  pane.append(toolbar);

  // NOTE: no early return here. A page with videos but no images must still
  // reach the sub-tab bar below, or the whole Media tab looks empty on it.
  const noImages = !visible.length;
  if (noImages) {
    pane.append(h("div", { class: "hint", text: all.length ? "Only tracking pixels on this page." : "No images found." }));
  }

  const grid = h("div", { class: "grid" });
  visible.forEach((img, idx) => {
    // the pane caps at 200 and the label below says so — stop BEFORE building
    // the card. The old guard sat after grid.append(card) and capped nothing,
    // so a 1000-image page rendered every card while claiming "showing 200".
    if (idx >= 200) return;
    const sel = state.selected.has(img.src);
    const card = h("div", { class: "card" + (sel ? " sel" : "") });
    // the thumbnail IS the "open in a new tab" affordance
    const thumb = h("a", {
      class: "thumb", href: img.src, target: "_blank", rel: "noopener noreferrer",
      title: "Open this image in a new tab",
    }, renderableImage(img.src)
      ? h("img", { src: img.src, loading: "lazy", referrerpolicy: "no-referrer", alt: img.alt || "" })
      : h("span", { class: "thumb-none", title: sourceKind(img.src).note, text: sourceKind(img.src).kind === "stream" ? "stream" : "no preview" }));
    const check = h("input", { type: "checkbox", checked: sel, onchange: (e) => {
      if (e.target.checked) state.selected.add(img.src);
      else state.selected.delete(img.src);
      card.classList.toggle("sel", e.target.checked);
      refreshCount();
    } });
    const badges = [];
    if (img.alt == null) badges.push(h("span", { class: "badge", text: "no alt" }));
    if (img.pixel) badges.push(h("span", { class: "badge pix", text: "pixel" }));
    card.append(
      thumb,
      h("div", { class: "meta" },
        check,
        h("span", { class: "dims", text: `${img.w}×${img.h}` }),
        img.format ? h("span", { class: "fmt", text: img.format }) : null,
        img.bytes ? h("span", { class: "size", text: humanBytes(img.bytes) }) : null,
        ...badges,
        h("span", { class: "acts" },
          h("button", { class: "btn", text: "⧉", title: "Copy the image's address", onclick: async () => {
            try { await navigator.clipboard.writeText(img.src); setStatus("image URL copied"); }
            catch (err) { setStatus("copy failed"); }
          } }),
          h("button", { class: "btn", text: "⤓", title: "Download this image", onclick: async () => {
            try {
              await api.downloads.download({ url: img.src, conflictAction: "uniquify" });
              setStatus("downloading " + (img.src.split("/").pop() || "image").slice(0, 40));
            } catch (err) {
              setStatus("download failed: " + ((err && err.message) || err).toString().slice(0, 60));
            }
          } }),
          h("a", { class: "btn", href: img.src, target: "_blank", rel: "noopener noreferrer",
            title: "Open in a new tab", text: "↗" })
        )
      )
    );
    card.title = img.src;
    grid.append(card);
  });
  pane.append(grid);
  if (visible.length > 200) {
    pane.append(h("div", { class: "hint", text: `showing 200 of ${visible.length} images` }));
  }

  // Two sub-tabs, not one long scroll: images and videos are different jobs.
  // Everything built above is already in the pane, so it is MOVED (not cloned)
  // into the images sub-pane — moving nodes keeps every listener on them.
  const imagesBox = h("div", { class: "subpane", id: "sub-images" });
  for (const node of [...pane.childNodes]) imagesBox.append(node);
  const videosBox = h("div", { class: "subpane", id: "sub-videos" });
  renderVideoSection(videosBox);

  const show = (name) => {
    state.mediaSub = name;
    imagesBox.hidden = name !== "images";
    videosBox.hidden = name !== "videos";
    for (const b of bar.children) b.classList.toggle("active", b.dataset.sub === name);
  };
  const counts = (state.data.videos && state.data.videos.list) || [];
  const bar = h("div", { class: "subtabs" },
    h("button", { class: "subtab", "data-sub": "images", text: `Images (${visible.length})`, onclick: () => show("images") }),
    h("button", { class: "subtab", "data-sub": "videos", text: `Videos (${counts.length})`, onclick: () => show("videos") }));
  pane.append(bar, imagesBox, videosBox);
  show(state.mediaSub === "videos" && counts.length ? "videos" : "images");
}

/**
 * Videos and audio on the page — and the difference that matters: a plain
 * <video src="…mp4"> is a file the browser can hand to a download, while a
 * player fed by Media Source Extensions or an HLS playlist has no file URL at
 * all. Saying "cannot download" honestly beats a button that fails.
 */
function renderVideoSection(pane) {
  const videos = (state.data && state.data.videos) || { list: [] };
  const list = videos.list || [];
  const card = sectionCard(`Videos${list.length ? ` (${list.length})` : ""}`);
  pane.append(card);
  if (!list.length) {
    card.append(h("div", { class: "small muted", text: "No <video>, <audio>, player embed or video structured data on this page." }));
    return;
  }
  const fmtTime = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "");
  const nameOf = (src, kind) => {
    try {
      const u = new URL(src);
      if (kind === "embed") return u.hostname.replace(/^www\./, "");
      const last = u.pathname.split("/").filter(Boolean).pop() || u.pathname;
      return decodeURIComponent(last).slice(0, 46);
    } catch (e) {
      return src.slice(0, 46) || "(no file URL — the player fetches fragments)";
    }
  };
  const grid = h("div", { class: "media-grid" });
  card.append(grid);
  for (const v of list) {
    const bits = [];
    if (v.w && v.h) bits.push(`${v.w}×${v.h}`);
    if (v.duration) bits.push(fmtTime(v.duration));
    bits.push(v.bytes ? humanBytes(v.bytes) : (v.kind === "file" ? "size not loaded" : "no single file"));
    const flagged = [];
    if (v.kind === "stream") flagged.push("streamed — no file to download");
    if (v.kind === "embed") flagged.push("third-party embed");
    if (v.autoplay) flagged.push("autoplay");
    if (!v.captions && !v.audio) flagged.push("no captions");
    if (v.fromSchema) flagged.push("declared in structured data");
    // a real first frame for files: <video preload="metadata"> loads only the
    // header, and seeking to 0.1s paints a frame. Nothing else is fetched, and
    // for streams/embeds — which have no file — an honest labelled tile instead.
    const box = h("div", { class: "media-card" });
    const thumb = h("a", { class: "media-thumb", href: v.src || "#", target: "_blank", rel: "noopener noreferrer",
      title: v.src || "no file URL" });
    if (v.kind === "file" && v.src) {
      const el = h("video", { src: v.src, preload: "metadata", muted: true, playsinline: true, class: "media-frame" });
      // a frame from the first seconds, not frame zero — plenty of videos open
      // on black, which reads as a broken thumbnail
      el.addEventListener("loadedmetadata", () => {
        const at = Math.min(3, Math.max(0.2, (el.duration || 2) * 0.1));
        try { el.currentTime = at; } catch (e) { /* leave it on frame 0 */ }
      });
      if (v.poster) el.setAttribute("poster", v.poster);
      thumb.append(el);
      thumb.append(h("span", { class: "media-play", text: "▶" }));
    } else {
      thumb.append(h("span", { class: "media-frame media-placeholder", text: v.kind === "stream" ? "stream" : "embed" }));
      thumb.append(h("span", { class: "media-play", text: "▶" }));
    }
    if (v.duration) thumb.append(h("span", { class: "media-time", text: fmtTime(v.duration) }));
    box.append(thumb);
    box.append(h("div", { class: "media-name mono", title: v.src || "", text: (v.audio ? "♪ " : "") + nameOf(v.src, v.kind) }));
    box.append(h("div", { class: "small muted" },
      h("span", { class: "media-kind", text: v.kind }), h("span", { text: " · " + bits.join(" · ") })));
    if (flagged.length) box.append(h("div", { class: "media-flags small", text: flagged.join(" · ") }));
    const row = h("div", { class: "media-actions" });
    if (v.src) {
      const actions = h("div", { class: "small", style: "margin-top:4px" });
      actions.append(h("a", { class: "link", href: v.src, target: "_blank", rel: "noopener noreferrer", text: "open ↗" }));
      actions.append(h("span", { text: " · " }));
      actions.append(h("button", { class: "btn small", text: "copy address",
        onclick: () => { navigator.clipboard.writeText(v.src).catch(() => {}); },
        title: v.src }));
      if (v.kind === "file") {
        actions.append(h("span", { text: " · " }));
        actions.append(h("button", { class: "btn small", text: "download",
          onclick: () => {
            const filename = decodeURIComponent(new URL(v.src).pathname.split("/").pop() || "video");
            api.downloads.download({ url: v.src, filename, saveAs: false }).catch(() => {});
            setStatus(`downloading ${filename}`);
          } }));
      } else {
        actions.append(h("span", { text: " · " }));
        actions.append(h("span", { class: "small muted", text: "no file URL to download — the player fetches it in fragments" }));
      }
      row.append(actions);
    }
    box.append(row);
    grid.append(box);
  }
  card.append(h("div", { class: "small muted", text:
    "Google shows a video result only when the page carries VideoObject structured data (name, thumbnailUrl, uploadDate, duration). "
    + (videos.hasVideoObject ? "This page has it." : "This page has none — a video without it will not appear as a video result.") }));
  card.append(h("div", { class: "small muted", text:
    "Downloads are the browser's own download of a URL this page already loaded — DRM-protected and streamed players are not files, so nothing here can take them." }));
}

/* ------------------------------------------------------------------ boot */
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
    const target = btn.dataset.pane;
    for (const [name, pane] of Object.entries(panes)) {
      pane.classList.toggle("active", name === target);
    }
    if (target === "domain" && state.data && !state.domainDone) renderDomain();
  // the path test runs the first time its tab is opened, not during every scan
  if (target === "reach" && state.data && !state.reachDone) renderReach();
  });
});

document.getElementById("refresh").addEventListener("click", scan);

document.getElementById("settings").addEventListener("click", openSettings);

/* ------------------------------------------------------------ surfaces ---
 * popup   — the 480x600 action popup (declares its own size)
 * side    — the docked panel, full window height; follows the active tab
 * window  — the ⤢ window, resizable and remembered                            */
const inWindow = new URLSearchParams(location.search).get("mode") === "window";
if (inWindow) document.body.classList.add("surface-window");
const surface = document.body.classList.contains("surface-side") ? "side"
  : inWindow ? "window" : "popup";

/* Any surface anchored to a browser window — the dropdown and the docked
 *  panel — describes the site you are looking at, so it re-scans when you move
 *  between tabs (Vivaldi workspaces are tab groups, so switching workspace is a
 *  tab switch). A panel in its own window is pinned to one tab and excluded. */
if (surface === "side" || surface === "popup") {
  let debounce = null;
  const rescanFor = async (tabId) => {
    try {
      const tab = await api.tabs.get(tabId);
      // landing on an extension or browser page must not wipe the site's data
      if (!tab || !/^https?:/i.test(tab.url || "")) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => { scan(); }, 600);
    } catch (e) { /* the tab is gone */ }
  };
  try {
    api.tabs.onActivated.addListener((info) => rescanFor(info.tabId));
    api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo.status === "complete" && tab.active) rescanFor(tabId);
    });
  } catch (e) { /* tabs permission missing */ }
}

if (inWindow) {
  let timer = null;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      api.storage.local.set({
        panelWindowSize: { width: window.outerWidth, height: window.outerHeight },
      });
    }, 400);
  });
}

/* The footer states which surface this is and the size the browser actually
 * granted — the only way to know what a popup was allowed to be, since a popup
 * cannot be opened without a toolbar. Must come after `surface` is defined. */
const stampFooter = () => {
  const el = document.getElementById("ver");
  if (!el) return;
  el.textContent = `v${api.runtime.getManifest().version} · ${surface} ${window.innerWidth}×${window.innerHeight}`;
};
stampFooter();
setTimeout(stampFooter, 300);
window.addEventListener("resize", () => setTimeout(stampFooter, 250));

/** ⤢ — the "give me more room" button. Where it goes is the bigSurface setting. */
document.getElementById("popout").addEventListener("click", async () => {
  const { bigSurface, panelWindowSize } = await api.storage.local.get({
    bigSurface: "window",
    panelWindowSize: { width: 620, height: 1000 },
  });
  const tab = (state.tab && state.tab.id) ? state.tab : await getActiveTab();

  if (bigSurface === "side") {
    try {
      const win = await api.windows.getCurrent();
      await api.sidePanel.open({ windowId: win.id }); // this click is the gesture
      if (!inWindow) window.close();
      return;
    } catch (e) { /* fall through to the window */ }
  }

  if (bigSurface === "tab") {
    const url = api.runtime.getURL("panel.html") + (tab && tab.id ? `?tabId=${tab.id}` : "");
    const [open] = await api.tabs.query({ url: api.runtime.getURL("panel.html") + "*" });
    if (open) {
      await api.tabs.update(open.id, { active: true, url });
      await api.windows.update(open.windowId, { focused: true });
    } else {
      await api.tabs.create({ url });
    }
    if (!inWindow) window.close();
    return;
  }

  // default — the same dropdown, in its own window, where a dropdown would sit
  const width = Math.max(420, panelWindowSize.width || 620);
  const height = Math.max(600, panelWindowSize.height || 1000);
  let left;
  let top;
  try {
    const win = await api.windows.getLastFocused();
    if (Number.isFinite(win.left) && Number.isFinite(win.top)) {
      left = Math.round(win.left + (win.width || 0) - width - 16);
      top = Math.round(win.top + 92); // just under the toolbar
    }
  } catch (e) { /* let the window manager place it */ }
  const query = new URLSearchParams({ mode: "window" });
  if (tab && tab.id) query.set("tabId", String(tab.id));
  await api.windows.create({
    url: api.runtime.getURL("panel.html?" + query.toString()),
    type: "popup", width, height, left, top, focused: true,
  });
  if (!inWindow) window.close(); // the dropdown has served its purpose
});

scan();
