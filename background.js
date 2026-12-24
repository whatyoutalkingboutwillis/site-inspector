/**
 * Service worker — keeps the toolbar icon showing the flag of the country the
 * current site's server network belongs to (or, if the user picks that mode,
 * the physical location of the server's IP).
 *
 * Privacy: in the default "network" mode this issues DNS queries (A record +
 * Team Cymru ASN TXT) to dns.google — never a vendor backend, never the page
 * content. Results are cached per host for 6 hours. Fully switchable off.
 */
import { serverNetwork, geoLookup, ccToEmoji } from "./lib/serverinfo.js";
import { api } from "./lib/browser-api.js";
import { getSettings } from "./lib/settings.js";

const DEFAULT_ICON = { 16: "icons/icon16.png", 32: "icons/icon48.png" };
const CACHE_TTL = 6 * 60 * 60 * 1000;
const cache = new Map(); // host -> { ts, info }

// Diagnostics (read by the end-to-end test; harmless in production)
globalThis.__siLastIconError = null;
globalThis.__siLastResolved = null;

/* ------------------------------------------------------------ image drawing */
function inkRatio(imageData) {
  const d = imageData.data;
  let ink = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 24) ink += 1;
  return ink / (d.length / 4);
}

/**
 * The flag, drawn to FILL the icon box.
 *
 * An emoji glyph carries its own padding — at font-size = box size the flag
 * covers roughly two thirds of the canvas, which is why it read as small and
 * washed out on a 16px toolbar. Drawing it ~24% larger and letting the edges
 * clip past the box makes the flag edge-to-edge, and a gentle saturation and
 * brightness bump puts back what 16px anti-aliasing takes away.
 */
function drawEmojiFlag(cc, size) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  if ("imageSmoothingQuality" in ctx) ctx.imageSmoothingQuality = "high";
  try {
    // unsupported browsers simply skip the boost — never a reason to fail
    ctx.filter = "saturate(1.35) brightness(1.12) contrast(1.05)";
  } catch (e) { /* plain draw */ }
  // Emoji flag glyphs are drawn SQUARE in Noto Color Emoji, so filling the whole
  // box gives a square flag — which reads as "too tall". Real flags are about
  // 3:2, so the glyph is stretched horizontally and squeezed vertically: full
  // width, about two thirds of the height, centred.
  const wide = 1.12;
  const tall = 0.80;
  ctx.setTransform(wide, 0, 0, tall, size * (1 - wide) / 2, size * (1 - tall) / 2);
  ctx.font = `${size}px "Noto Color Emoji", "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ccToEmoji(cc), size / 2, size / 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return ctx.getImageData(0, 0, size, size);
}

function drawCodeTile(cc, size) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  let hue = 0;
  for (const ch of cc) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const r = size * 0.22;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(size - r, 0);
  ctx.quadraticCurveTo(size, 0, size, r);
  ctx.lineTo(size, size - r);
  ctx.quadraticCurveTo(size, size, size - r, size);
  ctx.lineTo(r, size);
  ctx.quadraticCurveTo(0, size, 0, size - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fillStyle = `hsl(${hue} 72% 52%)`;   // brighter than the old 55% / 38%
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold ${Math.round(size * 0.5)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(cc, size / 2, size / 2 + size * 0.03);
  return ctx.getImageData(0, 0, size, size);
}

/** Flag imageData, falling back to a two-letter tile when no emoji font exists. */
function iconFor(cc) {
  if (!cc) return null;
  try {
    const big = drawEmojiFlag(cc, 32);
    if (inkRatio(big) > 0.05) {
      const small = drawEmojiFlag(cc, 16);
      if (inkRatio(small) > 0.03) return { 16: small, 32: big };
    }
  } catch (e) {
    /* fall through to the tile */
  }
  try {
    return { 16: drawCodeTile(cc, 16), 32: drawCodeTile(cc, 32) };
  } catch (e) {
    return null;
  }
}

/* ------------------------------------------------------------ info lookup */
async function resolveHost(host, mode) {
  const hit = cache.get(host);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.info;
  let info = null;
  try {
    info = await serverNetwork(host);
    if (info && mode === "geo") {
      const geo = await geoLookup(info.ip).catch(() => null);
      if (geo) info = { ...info, geo, cc: geo.countryCode || info.cc, country: geo.country };
    }
  } catch (e) {
    info = null;
  }
  cache.set(host, { ts: Date.now(), info });
  return info;
}

/* ---------------------------------------------------------------- refresh */
async function refresh(tabId, url) {
  if (typeof tabId !== "number") return;
  const settings = await getSettings();
  const reset = async (title) => {
    try {
      await api.action.setIcon({ tabId, path: DEFAULT_ICON });
      await api.action.setTitle({ tabId, title: title || "Site Inspector" });
    } catch (e) { /* tab gone */ }
  };

  if (!settings.showFlag) return reset();
  if (!/^https?:/i.test(url || "")) return reset();

  try {
    const host = new URL(url).hostname;
    const info = await resolveHost(host, settings.flagMode);
    if (!info || !info.cc) return reset(`Site Inspector — ${host}`);
    const icon = iconFor(info.cc);
    if (icon) await api.action.setIcon({ tabId, imageData: icon });
    await api.action.setTitle({
      tabId,
      title: `Site Inspector — ${info.org || host} · ${info.country || info.cc} · IP ${info.ip}`,
    });
    globalThis.__siLastResolved = { host, ...info };
  } catch (e) {
    globalThis.__siLastIconError = String((e && e.message) || e);
    await reset();
  }
}

/* ---------------------------------------------------------------- surface --
 * The toolbar click opens the action popup (the dropdown the panel is designed
 * around). Bigger surfaces — its own window, the docked side panel, a full tab
 * — are reached from the ⤢ button inside it, per settings.bigSurface.
 *
 * Note the explicit clear: openPanelOnActionClick persists in the profile, so a
 * build that once set it true (to route the click to the side panel) would keep
 * hijacking the click after the popup is restored. */
async function clearPanelClickRouting() {
  try { await api.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }); }
  catch (e) { /* browser without side panels */ }
}

clearPanelClickRouting();
api.runtime.onStartup.addListener(clearPanelClickRouting);
api.runtime.onInstalled.addListener(clearPanelClickRouting);

/* ----------------------------------------------------------------- events */
/** MV3 workers are stopped when idle; on every (re)start make sure the tab the
 *  user is actually looking at has the right icon. */
async function refreshActive() {
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab) await refresh(tab.id, tab.url);
  } catch (e) { /* ignore */ }
}

refreshActive();
api.runtime.onStartup.addListener(refreshActive);
api.runtime.onInstalled.addListener(refreshActive);

api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab && tab.active) refresh(tabId, tab.url);
});

api.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await api.tabs.get(tabId);
    refresh(tabId, tab.url);
  } catch (e) { /* ignore */ }
});

api.storage.onChanged.addListener(async () => {
  cache.clear();
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab) refresh(tab.id, tab.url);
  } catch (e) { /* ignore */ }
});
