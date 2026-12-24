/**
 * Settings page. Optional host permissions are requested only when the feature
 * that needs them is switched on (and only from inside a click), and given back
 * when it is switched off again.
 */
import { getSettings, setSettings } from "./lib/settings.js";
import { api } from "./lib/browser-api.js";
import { openPageRank, describeOprError, looksLikeOprKey, OPR_HOST } from "./lib/serverinfo.js";

const $ = (id) => document.getElementById(id);
const status = (msg, cls) => {
  const el = $("status");
  el.textContent = msg;
  el.className = "status" + (cls ? " " + cls : "");
};
const keyResult = (msg, cls) => {
  const el = $("keyResult");
  el.textContent = msg;
  el.className = "hint" + (cls ? " " + cls : "");
};

/* ------------------------------------------------------------------ theme */
const THEME_CACHE = "si-theme";
const resolveTheme = (theme) => {
  if (theme === "dark" || theme === "light") return theme;
  try {
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch (e) {
    return "light";
  }
};
function applyTheme(theme) {
  const dark = resolveTheme(theme || "light") === "dark";
  document.body.classList.toggle("theme-dark", dark);
  try { localStorage.setItem(THEME_CACHE, dark ? "dark" : "light"); } catch (e) { /* ignore */ }
}

const OPR_ORIGIN = `${OPR_HOST}/*`;
const GEO_ORIGIN = "https://ipwho.is/*";

async function ensureOrigin(origin) {
  try {
    if (await api.permissions.contains({ origins: [origin] })) return true;
    return await api.permissions.request({ origins: [origin] });
  } catch (e) {
    return false;
  }
}

async function dropOrigin(origin) {
  try {
    if (await api.permissions.contains({ origins: [origin] })) {
      await api.permissions.remove({ origins: [origin] });
    }
  } catch (e) { /* ignore */ }
}

/** Remembers the value we already told the user off for, so a second click
 *  can force a real check instead of looping on the warning. */
let warnedFor = null;

/** Validate a key by scoring a domain everyone knows. */
async function testKey({ force = false } = {}) {
  // an empty field means "test the saved key" — the value is never displayed
  const key = $("openPageRankKey").value.trim() || (await getSettings()).openPageRankKey || "";
  if (!key) {
    keyResult("Paste a key first — create one on the Open Page Rank tab of your Keywords Everywhere account.", "bad");
    return false;
  }
  if (!looksLikeOprKey(key) && !force) {
    warnedFor = key;
    keyResult("That is the Keywords Everywhere sign-in key, not an Open Page Rank key. "
      + "On keywordseverywhere.com/account the tabs read Your account · My keywords · Credit usage · "
      + "Invoices · Open Page Rank — the key on 'Your account' is ignored here. Click the "
      + "Open Page Rank tab and copy the key from there; it starts with opr_live_. "
      + "(Press Test key again to check this value anyway.)", "bad");
    return false;
  }
  if (!(await ensureOrigin(OPR_ORIGIN))) {
    keyResult("Permission for openpagerank.keywordseverywhere.com was declined, so the key cannot be used.", "bad");
    return false;
  }
  keyResult("Testing…");
  try {
    const r = await openPageRank("example.com", key);
    const bits = [
      `example.com scores ${r.pr.toFixed(2)}/10`,
      r.rank ? `global rank #${r.rank.toLocaleString()}` : "",
      r.referringDomains ? `${r.referringDomains.toLocaleString()} referring domains` : "",
      r.asOf ? `as of ${r.asOf}` : "",
    ].filter(Boolean);
    keyResult(`✓ Key works — ${bits.join(" · ")}`, "ok");
    return true;
  } catch (e) {
    keyResult(describeOprError(e), "bad");
    return false;
  }
}

async function load() {
  const s = await getSettings();
  applyTheme(s.theme || "light");
  $("theme").value = s.theme || "light";
  $("showFlag").checked = s.showFlag;
  $("geoInPanel").checked = s.geoInPanel;
  // The stored key is NEVER placed in the page. A settings form that can display
  // a credential is one screenshot away from leaking it — which is exactly what
  // happened. Only a suffix is shown, which is enough to tell one key from another.
  const storedKey = s.openPageRankKey || "";
  $("openPageRankKey").value = "";
  $("openPageRankKey").placeholder = storedKey ? "saved — paste a new key to replace" : "opr_live_…";
  if ($("keySaved")) $("keySaved").textContent = storedKey ? `A key is saved, ending ${storedKey.slice(-4)}.` : "No key saved.";
  const radio = document.querySelector(`input[name="flagMode"][value="${s.flagMode}"]`);
  if (radio) radio.checked = true;
  const surf = document.querySelector(`input[name="bigSurface"][value="${s.bigSurface}"]`);
  if (surf) surf.checked = true;

  try {
    const meta = await (await fetch(api.runtime.getURL("data/tranco-meta.json"))).json();
    $("trancoInfo").textContent = [
      "Tranco index: ",
      `${Number(meta.count).toLocaleString()} domains`,
      ` · list ${meta.list_id}`,
      meta.list_created ? ` · ${String(meta.list_created).slice(0, 10)}` : "",
      " · bundled locally, no lookup leaves the machine",
    ].join("");
  } catch (e) {
    $("trancoInfo").textContent = "Tranco index: not built — run tools/update-tranco.py";
  }
}

// live preview: the choice applies as soon as it is picked, and Save persists it
$("theme").addEventListener("change", () => applyTheme($("theme").value));

try {
  api.storage.onChanged.addListener((changes) => {
    if (changes && changes.theme) {
      applyTheme(changes.theme.newValue || "light");
      $("theme").value = changes.theme.newValue || "light";
    }
  });
} catch (e) { /* not fatal */ }

$("removeKey") && $("removeKey").addEventListener("click", async () => {
  await setSettings({ openPageRankKey: "" });
  $("keyResult").textContent = "Key removed.";
  $("keySaved").textContent = "No key saved.";
  $("openPageRankKey").placeholder = "opr_live_…";
});

$("testKey").addEventListener("click", async () => {
  const key = $("openPageRankKey").value.trim() || (await getSettings()).openPageRankKey || "";
  const force = warnedFor === key; // second click on the same value = "try anyway"
  warnedFor = null;
  testKey({ force });
});

$("save").addEventListener("click", async () => {
  const showFlag = $("showFlag").checked;
  const geoInPanel = $("geoInPanel").checked;
  const flagMode = document.querySelector('input[name="flagMode"]:checked')?.value || "network";
  const bigSurface = document.querySelector('input[name="bigSurface"]:checked')?.value || "window";
  const key = $("openPageRankKey").value.trim();
  const theme = $("theme").value || "light";
  applyTheme(theme);

  const needsGeo = geoInPanel || flagMode === "geo";
  if (needsGeo) {
    const granted = await ensureOrigin(GEO_ORIGIN);
    if (!granted) {
      status("Server-location features need permission for ipwho.is — disabled for now.", "bad");
      await setSettings({ showFlag, geoInPanel: false, flagMode: "network", openPageRankKey: key, bigSurface, theme });
      $("geoInPanel").checked = false;
      document.querySelector('input[name="flagMode"][value="network"]').checked = true;
      return;
    }
  } else {
    await dropOrigin(GEO_ORIGIN);
  }

  if (key) {
    const granted = await ensureOrigin(OPR_ORIGIN);
    if (!granted) {
      status("Open PageRank needs permission for openpagerank.keywordseverywhere.com — key not saved.", "bad");
      await setSettings({ showFlag, geoInPanel, flagMode, openPageRankKey: "", bigSurface, theme });
      return;
    }
  } else {
    await dropOrigin(OPR_ORIGIN);
    keyResult("");
  }

  const saved = key ? { openPageRankKey: key } : {};      // empty field keeps what is stored
  await setSettings({ showFlag, geoInPanel, flagMode, bigSurface, theme, ...saved });
  status("Saved.", "ok");
  setTimeout(() => status(""), 2500);
  if (key) await testKey(); // confirm the key actually works, right here
});

// paint the remembered theme before the stored settings arrive, then reconcile
applyTheme(localStorage.getItem(THEME_CACHE) || "light");
load();

/* ------------------------------------------------------------------- about */
/* The changelog lives here, newest first, so "what changed?" is answered in
   the app rather than in a release note nobody kept. */
const CHANGELOG = [
  ["0.68.6", "The reachability verdict: a page that loaded in your tab now outranks a refused probe AND an empty DNS answer, whatever the probe returned — the branch meant to do this could never fire on a real site. A bare 503 reads as a server error instead of bot protection, and the page-fetch second opinion injects into the tab it actually scanned."],
  ["0.68.5", "When the page could not fetch its own URL either, the Server row says so instead of leaving the failure unexplained."],
  ["0.68.4", "A probe this browser refused is no longer reported as the site being down: the Server row reads amber 'not checkable', says which side the failure is on, and the panel then asks the page itself for its own status. A HEAD that a blocker refuses is retried as GET."],
  ["0.68.3", "A loaded page outranks a failed probe, and the verdict stops blaming the site for the extension's own blocked request."],
  ["0.68.2", "Audit round: the Media grid caps at the 200 it claims, the Online? ladder no longer survives a rescan, a tab the extension cannot read clears every pane, an invalid JSON-LD block shows itself, and no background file may touch window/matchMedia — a service worker has none."],
  ["0.68.1", "Media tab caps at the 200 it claims; 'Check again' on the Online? tab reads the real status; the Online? ladder no longer survives a rescan onto another page; switching to a tab the extension cannot read clears every pane instead of showing the previous site; the settings page's endpoint list now names tranco-list.eu."],
  ["0.60", "Is it online? is its own tab, with a ladder graphic (connection → DNS → server) and a re-check button. Settings gained this version line and changelog."],
  ["0.59", "A page that fails to load now still runs the reachability ladder — the address is read from the tab's pendingUrl, which is where a failed navigation keeps it."],
  ["0.58", "Added \"Is it online?\" — connection, DNS and server response, with a verdict that says whether the fault is the site or your side. No uptime service is contacted."],
  ["0.57", "SEO audit gained the four checks the paid tools run and this one missed: robots.txt blocking the page, HTTP status, canonical mismatch, and TTFB."],
  ["0.56", "GEO rebuilt on the reference tool's seven categories — FAQ depth, direct answers, source links and microformats included — with identical weights and rounding."],
  ["0.55", "Toolbar flag: full width, two-thirds height, brighter. A square flag was never going to look right."],
  ["0.54", "Toolbar flag redrawn larger and more saturated."],
  ["0.53", "Redirected robots.txt/llms.txt/sitemap requests are reported as 'served by another host' instead of logging CORS errors and claiming the file was missing."],
  ["0.52", "The Tranco ranking list is downloaded on first use (~0.9 MB, cached in IndexedDB) instead of shipped — the package went from 9 MB to 456 KB."],
  ["0.50", "Media tab: video cards with real first-frame thumbnails, play and duration badges, and honest tiles for streams and embeds."],
  ["0.47", "Videos and audio are collected and scored: files can be downloaded, streams and embeds say why they cannot."],
  ["0.45", "Social tab filters search URLs out of profiles, dedupes repeated entries, and separates social feeds from business listings (GMB, Yelp, BBB…)."],
  ["0.44", "The multi-entity 'raw' row in Schema explains itself instead of reading like an empty row."],
  ["0.41", "Web Host section: platform, DNS provider, mail provider and whether the origin server is visible — each with its evidence."],
  ["0.40", "Phone numbers printed as plain text, and numbers on other pages of the site, are found and merged into the contacts card."],
  ["0.37", "Two scores out of 100 — SEO and GEO — each listing what is costing points and how to fix it."],
  ["0.33", "Schema tab renamed from Structured, with per-page-type tips (LocalBusiness, FAQPage, breadcrumbs, Service, reviews)."],
  ["0.31", "SEO/GEO tab split, with a GEO section covering crawler access, llms.txt and answer-shaped content."],
  ["0.26", "Images tab: bigger thumbnails, open/download/copy per image, real byte sizes."],
];

function renderAbout() {
  const v = document.getElementById("si-version");
  if (v) {
    try { v.textContent = "v" + api.runtime.getManifest().version; } catch (e) { v.textContent = ""; }
  }
  const body = document.getElementById("changelog-body");
  if (!body) return;
  for (const [ver, what] of CHANGELOG) {
    const row = document.createElement("div");
    row.className = "changelog-row";
    const num = document.createElement("b");
    num.textContent = "v" + ver;
    const txt = document.createElement("span");
    txt.textContent = what;
    row.append(num, txt);
    body.append(row);
  }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderAbout);
else renderAbout();
