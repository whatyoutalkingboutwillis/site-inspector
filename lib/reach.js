/**
 * "Is it online, or is it me?"
 *
 * The answer is a ladder, and each rung rules something out:
 *
 *   1. is there a network at all        → no  → it is you
 *   2. does the domain resolve          → no  → the site is down (or its DNS)
 *   3. does the server answer           → no  → the site is down
 *   4. what did it answer              → 403 + Cloudflare → it is up but refusing *this* browser
 *                                      → anything else      → the site is up: the fault is local
 *
 * Pure: give it what each rung returned and it gives back a verdict and a
 * sentence a person can act on. No service is asked "is this down for everyone",
 * because that would mean sending the URL to a third party.
 */

/** One-line summary of a failure a person can act on. */
export const VERDICTS = {
  offline: "It is you: there is no internet connection from this machine.",
  dns: "The domain does not resolve, so the site itself is down (or its DNS is).",
  unreachable: "DNS answers, but the server does not — the site is down or its host is offline.",
  upLoaded: "Up — the page in your tab loaded from this server. The extension's own probe was refused, which says nothing about the site.",
  refused: "The site is up, but it is refusing to serve this browser (bot protection or a firewall). That refusal is what you are seeing.",
  error: "The server answered with an error page, so the site is up and misbehaving — not your connection.",
  up: "The site is up and answering. If your browser cannot open it, the problem is on your side: cache, cookies, an extension, or your network path.",
  unknown: "Not enough was read to say — no request succeeded and none failed in a way this panel recognises.",
};

/**
 * @param {object} r
 * @param {boolean|null} r.online     did the network test answer at all
 * @param {boolean|null} r.dnsOk      did the domain resolve
 * @param {string[]}     r.addresses  what it resolved to
 * @param {number|null}  r.status     HTTP status the server returned
 * @param {boolean}      r.opaque     the response was opaque (answering, but unreadable)
 * @param {boolean}      r.refused    the response looked like a bot wall
 * @param {string}       r.error      network error text, when the request failed
 */
export function reachVerdict(r = {}) {
  const base = {};
  const { online = null, dnsOk = null, addresses = [], status = null, opaque = false, refused = false, error = "" } = r;

  Object.assign(base, { online, dnsOk, addresses, status, opaque, refused, error });
  if (online === false) {
    return { ...base, key: "offline", verdict: VERDICTS.offline, blame: "you", online: false };
  }
  // The strongest evidence available: the page in the tab loaded, so the server answered.
  // The extension's own HEAD probe can be refused by a blocker, a VPN or a CDN that dislikes
  // HEAD — and in a normal browser the cross-origin probe is no-cors, so its reply is OPAQUE:
  // that is the ordinary case, not an exotic one. Either way the loaded page wins, so this
  // must outrank a failed probe AND an empty DNS answer whatever the probe returned — an
  // `!opaque` guard here silently killed the branch on every real site and let an empty DNS
  // answer read as "the domain does not resolve" for a page the owner was looking at.
  if (r.pageLoaded === true && (error || status === null)) {
    return { ...base, key: "up", verdict: VERDICTS.upLoaded, blame: "you", online: true, status: status ?? null };
  }
  if (dnsOk === false) {
    return { ...base, key: "dns", verdict: VERDICTS.dns, blame: "site", online: false };
  }
  if (refused) {
    return { ...base, key: "refused", verdict: VERDICTS.refused, blame: "site-refused", online: true, status };
  }
  if (typeof status === "number" && status >= 500) {
    return { ...base, key: "error", verdict: VERDICTS.error, blame: "site", online: true, status };
  }
  if (typeof status === "number" && status > 0) {
    return { ...base, key: "up", verdict: VERDICTS.up, blame: "you", online: true, status };
  }
  if (opaque) {
    // the server answered, we just cannot read a cross-origin reply
    return { ...base, key: "up", verdict: VERDICTS.up, blame: "you", online: true, status: null };
  }
  if (error) {
    return { ...base, key: "unreachable", verdict: VERDICTS.unreachable, blame: "site", online: false, error };
  }
  return { ...base, key: "unknown", verdict: VERDICTS.unknown, blame: "unknown", online: null };
}

/**
 * A literal address is its own answer: DNS has nothing to say about "127.0.0.1"
 * or "192.168.1.1", and asking anyway returns NXDOMAIN — which read as "the
 * domain does not resolve" on a page whose server was simply not running.
 */
export function isIpAddress(host) {
  const parts = String(host || "").split(".");
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

/** A status plus headers → "is this a bot wall rather than the real page?" */
export function looksRefused(status, headers) {
  const h = headers || {};
  const server = String(h.server || "").toLowerCase();
  const cf = !!(h["cf-ray"] || h["cf-mitigated"] || server.includes("cloudflare"));
  // A 403 is a refusal whoever sent it. A 503 only reads as a wall when a bot-mitigation
  // header is present: a bare 503 is the server erroring (5xx), not refusing this browser,
  // and calling it "bot protection" misattributes a server fault as a bot wall.
  if (status === 403) return { refused: true, cf };
  if (status === 503 && cf) return { refused: true, cf };
  if (cf && h["cf-mitigated"]) return { refused: true, cf };
  return { refused: false, cf };
}

/** The whole ladder as one renderable list, for the panel to print. */
export function reachLines(result) {
  const lines = [];
  lines.push({ label: "Your connection", value: result.online === false ? "no network"
    : result.online === true ? "working" : "could not be tested" });
  lines.push({ label: "DNS", value: result.dnsOk === false ? "the domain does not resolve"
    : result.addresses && result.addresses.length ? result.addresses.slice(0, 3).join(", ")
      : result.dnsOk === true ? "resolves" : "not tested" });
  lines.push({ label: "Server response", value: typeof result.status === "number" && result.status
    ? `HTTP ${result.status}${result.refused ? " — refused this browser" : ""}`
    : result.opaque ? "answered (unreadable cross-origin reply)"
      : result.error ? `no answer — ${result.error}` : "not tested" });
  return lines;
}
