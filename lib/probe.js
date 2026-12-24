/**
 * Fetch anything the panel does not own.
 *
 * An extension page is its own origin, so a plain fetch() to the site being analysed is
 * cross-origin. When the site redirects (logins, consent walls, bot checks like
 * google.com/sorry) the redirect target usually carries no Access-Control-Allow-Origin
 * header and Chrome logs a CORS error — noise that says nothing about the site and that
 * the owner sees as "Site Inspector is erroring".
 *
 * So: read the response only when we are actually permitted to. Otherwise ask for an
 * opaque response, which still answers the one question the reach ladder needs — did
 * anything answer at all — without a console error and without any data.
 */
export function isPermitted(origin, timeoutMs = 1500) {
  return new Promise((resolve) => {
    // A callback that never fires must not hang the caller forever: this runs inside
    // panel sections that render asynchronously, and a stuck promise leaves a card on
    // "checking…" with no error anywhere. Time out to false (not permitted).
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      if (typeof chrome === "undefined" || !chrome.permissions || !chrome.permissions.contains) {
        clearTimeout(timer);
        return finish(false);
      }
      chrome.permissions.contains({ origins: [origin] }, (yes) => { clearTimeout(timer); finish(!!yes); });
    } catch (e) { clearTimeout(timer); finish(false); }
  });
}

/** origins: the host pattern to check, e.g. "https://example.com/*" */
export async function probeFetch(url, opts = {}) {
  let permitted = false;
  try { permitted = await isPermitted(new URL(url).origin + "/*"); } catch (e) { permitted = false; }
  const { readable, ...rest } = opts;
  const mode = readable === true || (readable !== false && permitted) ? "cors" : "no-cors";
  return fetch(url, { credentials: "omit", ...rest, mode });
}

/** Can this URL be shown in an <img>? Blobs belong to the page's own origin, not ours. */
export function renderableImage(url) {
  const u = String(url || "");
  if (/^https?:/i.test(u) || /^data:image\//i.test(u)) return true;
  return false;                    // blob:, filesystem:, chrome:, about:, relative leftovers
}

/** A short, honest label for a media source the panel cannot display. */
export function sourceKind(url) {
  const u = String(url || "");
  if (/^blob:/i.test(u)) return { kind: "stream", note: "a media stream — the player's own data, so it cannot be shown or saved from here" };
  if (/^data:/i.test(u)) return { kind: "inline", note: "inline data" };
  if (/^https?:/i.test(u)) return { kind: "file", note: "" };
  return { kind: "other", note: "not a web address" };
}
