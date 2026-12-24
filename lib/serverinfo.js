/**
 * Server / network intelligence — shared by the service worker (toolbar flag)
 * and the panel (Domain pane).
 *
 * Network sources, in order of preference:
 *   dns.google    — A record + Team Cymru ASN TXT queries. DNS only; no vendor
 *                   backend ever sees the page you are on.
 *   ipwho.is      — optional, only if the user explicitly enables server
 *                   location (city) lookups.
 *   openpagerank  — optional, only if the user supplies an API key.
 *
 * The ranking data (Tranco) is NOT bundled: the list is fetched from tranco-list.eu only when
 * the user presses Download, then cached in IndexedDB. Nothing ships and nothing is asked for
 * unless they ask for it.
 */
import { dnsLookup } from "./domain.js";

/* ------------------------------------------------------------ DNS helpers */
async function dnsTxt(name) {
  const data = await dnsLookup(name, "TXT");
  return (data.answers || []).map((a) => String(a.data).replace(/^"|"$/g, "").trim());
}

/** "13335 | 172.66.40.0/21 | US | arin | 2015-02-25" */
export function parseOriginTxt(txt) {
  if (!txt) return null;
  const parts = String(txt).split("|").map((s) => s.trim().replace(/^"|"$/g, ""));
  if (parts.length < 5) return null;
  const asn = Number.parseInt(parts[0], 10);
  if (!Number.isFinite(asn)) return null;
  return { asn, prefix: parts[1], cc: (parts[2] || "").toUpperCase(), registry: parts[3], allocated: parts[4] };
}

/** "13335 | US | arin | 2010-07-14 | CLOUDFLARENET - Cloudflare, Inc., US" */
export function parseAsnTxt(txt) {
  if (!txt) return null;
  const parts = String(txt).split("|").map((s) => s.trim().replace(/^"|"$/g, ""));
  if (parts.length < 5) return null;
  const asn = Number.parseInt(parts[0], 10);
  if (!Number.isFinite(asn)) return null;
  return { asn, cc: (parts[1] || "").toUpperCase(), registry: parts[2], allocated: parts[3], org: parts.slice(4).join("|").trim() };
}

/** Nibble-reversed IPv6 — the form both Team Cymru's origin6 zone and ip6.arpa
 *  want: "2606:4700:10::6814:179a" -> "a.9.7.1.4.1.8.6.0.0…0.6.0.6.2".
 *  Handles "::" compression and validates every group. */
export function reverseIpv6(addr) {
  const raw = String(addr || "").trim().replace(/%.*$/, "");
  if (!/^[0-9a-fA-F:]+$/.test(raw) || raw.split(":").length < 3) return null;
  // ":::" and "1:::2" would otherwise be silently flattened by split(":").filter()
  if (raw.includes(":::")) return null;
  if (raw.includes("::") && (raw.match(/::/g) || []).length !== 1) return null;
  const [head, tail] = raw.includes("::") ? raw.split("::") : [raw, null];
  const h = head ? head.split(":").filter(Boolean) : [];
  const t = tail ? tail.split(":").filter(Boolean) : [];
  let groups;
  if (tail === null) {
    groups = h;
    if (groups.length !== 8) return null;
  } else {
    const missing = 8 - h.length - t.length;
    if (missing < 1) return null;
    groups = [...h, ...Array(missing).fill("0"), ...t];
  }
  if (groups.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, "0").toLowerCase()).join("").split("").reverse().join(".");
}

export function reverseIpv4(ip) {
  const parts = String(ip).split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
  return parts.reverse().join(".");
}

/** Country code -> flag emoji (regional indicator symbols). */
export function ccToEmoji(cc) {
  const code = String(cc || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/* --------------------------------------------------------- network lookup */
/** Reverse DNS for either family; "" when there is no PTR record (common for
 *  CDN anycast ranges — the DNSlytics popup shows "<no PTR record>" for the same
 *  reason). */
export async function ptrLookup(ip) {
  const addr = String(ip || "");
  const name = addr.includes(":") ? `${reverseIpv6(addr)}.ip6.arpa` : `${reverseIpv4(addr)}.in-addr.arpa`;
  if (/\.null$|^null/.test(name) || name.startsWith("undefined")) return "";
  try {
    const r = await dnsLookup(name, "PTR");
    const a = (r.answers || []).find((x) => Number(x.type) === 12);
    return a ? String(a.data).replace(/\.$/, "") : "";
  } catch (e) {
    return "";
  }
}

async function v6Network(ipv6) {
  const rev = reverseIpv6(ipv6);
  if (!rev) return null;
  try {
    const origin = parseOriginTxt((await dnsTxt(`${rev}.origin6.asn.cymru.com`))[0]);
    if (!origin) return null;
    const out = { asn: origin.asn, cc: origin.cc, registry: origin.registry, prefix: origin.prefix, org: "" };
    const asnInfo = parseAsnTxt((await dnsTxt(`AS${origin.asn}.asn.cymru.com`))[0]);
    if (asnInfo) out.org = asnInfo.org;
    return out;
  } catch (e) {
    return null;
  }
}

export async function serverNetwork(host) {
  const a = await dnsLookup(host, "A");
  const answer = (a.answers || []).find((x) => Number(x.type) === 1) || (a.answers || [])[0];
  const ip = answer && /^\d{1,3}(\.\d{1,3}){3}$/.test(String(answer.data)) ? String(answer.data) : "";
  if (!ip) return null;

  const info = {
    host, ip, asn: 0, org: "", cc: "", registry: "", prefix: "",
    ipv6: "", ipv6Network: null, ptr: "",
  };
  const reversed = reverseIpv4(ip);
  if (reversed) {
    try {
      const origin = parseOriginTxt((await dnsTxt(`${reversed}.origin.asn.cymru.com`))[0]);
      if (origin) {
        info.asn = origin.asn;
        info.cc = origin.cc;
        info.registry = origin.registry;
        info.prefix = origin.prefix;
        const asnInfo = parseAsnTxt((await dnsTxt(`AS${origin.asn}.asn.cymru.com`))[0]);
        if (asnInfo) info.org = asnInfo.org;
      }
    } catch (e) {
      /* ASN info is best-effort; the IP alone is still useful */
    }
    info.ptr = await ptrLookup(ip);
  }

  // The same host usually answers over IPv6 as well, and its registration can
  // live in a different block — worth showing separately rather than assuming.
  try {
    const aaaa = await dnsLookup(host, "AAAA");
    const answer6 = (aaaa.answers || []).find((x) => Number(x.type) === 28 && /^[0-9a-f:]+$/i.test(String(x.data)));
    if (answer6) {
      info.ipv6 = String(answer6.data);
      info.ipv6Network = await v6Network(info.ipv6);
      if (!ip) {
        info.ptr = await ptrLookup(info.ipv6);
        if (info.ipv6Network) {
          info.asn = info.ipv6Network.asn;
          info.org = info.ipv6Network.org;
          info.cc = info.ipv6Network.cc;
          info.registry = info.ipv6Network.registry;
          info.prefix = info.ipv6Network.prefix;
        }
      }
    }
  } catch (e) {
    /* IPv6 is a bonus, never a failure */
  }

  return info.ip || info.ipv6 ? info : null;
}

/**
 * The page's own response headers. The DOM can never expose these, and they are
 * where the web server, CDN and host are visible. One HEAD request, cookies
 * omitted, same URL the user is already on; a refusal is not an error.
 */
/**
 * @param {string} url
 * @param {object} opts
 * @param {boolean} opts.readable  whether this extension may actually read that
 *   origin's response. When it may not, the request is still sent but as
 *   `no-cors`: an opaque response that yields no headers — and, crucially, no
 *   CORS error in the browser's log. Without the permission Chromium logs the
 *   refusal before any catch can run, which is why the guard is here and not in
 *   the caller's try block.
 */
export async function fetchResponseHeaders(url, { readable = true } = {}) {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      credentials: "omit",
      redirect: "follow",
      cache: "no-store",
      ...(readable ? {} : { mode: "no-cors" }),
    });
    if (!readable || res.type === "opaque") return {};
    const out = {};
    res.headers.forEach((value, key) => {
      const k = String(key).toLowerCase();
      // hop-by-hop noise and per-request ids that change every time
      if (/^(date|age|expires|etag|last-modified|content-length|set-cookie)$/.test(k)) return;
      out[k] = String(value).slice(0, 200);
    });
    return out;
  } catch (e) {
    return {};
  }
}

export async function geoLookup(ip) {
  const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const j = await res.json();
  if (!j || j.success === false) return null;
  return {
    country: j.country || "",
    countryCode: (j.country_code || "").toUpperCase(),
    region: j.region || "",
    city: j.city || "",
    org: (j.connection && (j.connection.org || j.connection.isp)) || "",
  };
}

/* ------------------------------------------------------------- page rank */
/**
 * Open PageRank, now run by Keywords Everywhere (Axeman Technology). Moved off
 * openpagerank.com mid-2026: new host, bearer auth, and — the part that bites —
 * free keys are bound to ONE IPv4 address (see the account page), so a key that
 * works at home returns 403 from a café. Docs:
 * https://keywordseverywhere.com/openpagerank/docs
 *
 * Primary endpoint is /v1/domains/bulk (score + global rank + referring domains
 * + monthly history). It also answers the legacy /api/v1.0/getPageRank shape,
 * which we fall back to if the newer path ever moves.
 */
export const OPR_HOST = "https://openpagerank.keywordseverywhere.com";

export class OprError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = "OprError";
    this.code = code; // no-key | auth | address | quota | network | bad-response | not-found
    this.status = status;
  }
}

/** Open Page Rank keys look like `opr_live_…`. A plain hex string is almost
 *  always the Keywords Everywhere sign-in key, which this API does not accept. */
export function looksLikeOprKey(key) {
  return /^opr_[a-z]{3,}_[A-Za-z0-9]{8,}$/.test(String(key || "").trim());
}

/** One sentence + the fix, shared by the panel and the settings page. */
export function describeOprError(err) {
  const code = (err && err.code) || "network";
  const status = err && err.status ? ` (HTTP ${err.status})` : "";
  switch (code) {
    case "no-key":
      return "No Open PageRank key yet — add one in the extension settings.";
    case "auth":
      return `Open PageRank rejected the key${status}. Keys start with opr_live_ — check it in the extension settings; the Keywords Everywhere sign-in key is not accepted by this API.`;
    case "address":
      return "This free key is bound to a different IP address. Set your current IPv4 on the Open PageRank account page (a free account covers one address, changeable once a week).";
    case "quota":
      return "Open PageRank quota reached — the free tier allows 30,000 domains a month at 60 requests a minute; it resets on the 1st.";
    case "bad-response":
      return "Open PageRank answered in a shape we do not recognise — its API may have changed again.";
    case "not-found":
      return "Open PageRank has no score for this domain yet.";
    default:
      return "Open PageRank could not be reached from this machine.";
  }
}

function oprErrorFromStatus(status, body) {
  const type = body && body.error && body.error.type;
  const message = (body && body.error && body.error.message) || `HTTP ${status}`;
  if (status === 401 || type === "authentication_error") return new OprError("auth", message, status);
  if (status === 403 || type === "address_error") return new OprError("address", message, status);
  if (status === 429 || type === "quota_error" || type === "rate_limit_error") return new OprError("quota", message, status);
  return new OprError("bad-response", message, status);
}

async function oprRequest(url, key, init = {}) {
  const headers = { Authorization: `Bearer ${key}`, "API-OPR": key };
  if (init.body) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(url, {
      method: init.method || "GET",
      headers,
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch (e) {
    throw new OprError("network", String((e && e.message) || e));
  }
  let body = null;
  try { body = await res.json(); } catch (e) { body = null; }
  return { res, body };
}

/** @returns {{pr:number, rank:number, referringDomains:number, history:Array, asOf:string}} */
export async function openPageRank(domain, key) {
  if (!key) throw new OprError("no-key", "no key");
  const q = encodeURIComponent(domain);
  // /v1/domains/bulk is POST-only (a GET answers 405 "Allowed: POST"), so the
  // request method matters as much as the URL here.
  const attempts = [
    { url: `${OPR_HOST}/v1/domains/bulk`, method: "POST", body: { domains: [domain], include_history: true } },
    { url: `${OPR_HOST}/v1/domains/bulk`, method: "POST", body: { domains: [domain] } },
    { url: `${OPR_HOST}/api/v1.0/getPageRank?domains%5B%5D=${q}`, method: "GET" },
  ];

  let last = null;
  for (const attempt of attempts) {
    const { res, body } = await oprRequest(attempt.url, key, attempt);

    // auth / address / quota are the same whichever endpoint answers
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw oprErrorFromStatus(res.status, body);
    }
    // an endpoint that moved or rejects our parameters: try the next shape
    if (res.status === 400 || res.status === 404 || res.status === 405) {
      last = oprErrorFromStatus(res.status, body);
      continue;
    }
    if (!res.ok || !body) throw oprErrorFromStatus(res.status, body);

    if (Array.isArray(body.results)) { // current shape
      const r = body.results[0];
      if (!r || r.found === false || r.open_page_rank == null) {
        throw new OprError("not-found", "no score for this domain");
      }
      return {
        pr: Number(r.open_page_rank),
        rank: Number(r.rank) || 0,
        referringDomains: Number(r.referring_domains) || 0,
        history: (r.history || [])
          .filter((h) => Number.isFinite(Number(h.open_page_rank)))
          .map((h) => ({ date: String(h.date || ""), value: Number(h.open_page_rank), estimated: !!h.estimated })),
        asOf: String(body.as_of || ""),
      };
    }

    if (Array.isArray(body.response)) { // legacy shape, still served
      const item = body.response[0];
      if (!item || Number(item.status_code) !== 200 || !Number(item.page_rank_decimal)) {
        throw new OprError("not-found", (item && item.error) || "no score for this domain");
      }
      return {
        pr: Number(item.page_rank_decimal),
        rank: Number(item.rank) || 0,
        referringDomains: 0,
        history: [],
        asOf: String(body.last_updated || ""),
      };
    }

    throw new OprError("bad-response", "unexpected payload");
  }
  throw last || new OprError("bad-response", "no endpoint answered");
}

/* --------------------------------------------------- Tranco (bundled data) */
let _tranco = null;

/**
 * Tranco's list, fetched on first use instead of shipped.
 *
 * The full top-1M is ~9 MB of data for one row in the panel, so the extension
 * no longer carries it: the top-100k (~0.9 MB) is downloaded once, when the
 * reader asks for a rank, and cached in IndexedDB. Nothing is fetched until
 * that click, and the host permission is requested in that same click.
 */
export const TRANCO_API = "https://tranco-list.eu/api/lists/date/latest";
export const TRANCO_COUNT = 100000;

/** Tranco publishes "rank,domain"; this extension indexes "domain,rank". */
export function parseTrancoCsv(csv) {
  const out = [];
  for (const line of String(csv || "").split(/\r?\n/)) {
    const comma = line.indexOf(",");
    if (comma < 1) continue;
    const rank = Number.parseInt(line.slice(0, comma), 10);
    const domain = line.slice(comma + 1).trim().toLowerCase();
    if (!Number.isFinite(rank) || !domain) continue;
    out.push(`${domain},${rank}`);
  }
  return out.join("\n");
}

const DB_NAME = "si-tranco";
const DB_STORE = "list";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(key);
      tx.onsuccess = () => resolve(tx.result || null);
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    return null;
  }
}

async function dbPut(key, value) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, "readwrite").objectStore(DB_STORE).put(value, key);
      tx.onsuccess = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch (e) {
    return false;
  }
}

export async function clearTranco() {
  _tranco = null;
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, "readwrite").objectStore(DB_STORE).delete("csv");
      tx.onsuccess = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (e) { /* nothing cached */ }
}

/** What is cached, for the options page and the panel's row. */
export async function trancoStatus() {
  const meta = await dbGet("meta");
  return meta ? { ...meta, cached: true } : { cached: false };
}

/**
 * The list, from cache or from Tranco. `force` re-downloads; `onProgress` gets
 * { phase, loaded, total } so the panel can say what is happening.
 */
export async function loadTranco(opts = {}) {
  const { force = false, onProgress, cacheOnly = false } = opts;
  if (_tranco !== null && !force) return _tranco;
  if (!force) {
    const cached = await dbGet("csv");
    if (cached) {
      _tranco = "\n" + cached;
      return _tranco;
    }
    // the panel reads the rank with cacheOnly: nothing is ever downloaded
    // behind the reader's back — the download is a button they press
    if (cacheOnly) return "";
  }
  const say = (o) => { try { onProgress && onProgress(o); } catch (e) { /* ignore */ } };
  say({ phase: "resolving" });
  try {
    const metaRes = await fetch(TRANCO_API, { headers: { accept: "application/json" } });
    if (!metaRes.ok) throw new Error(`list lookup failed: HTTP ${metaRes.status}`);
    const meta = await metaRes.json();
    const listId = meta && meta.list_id;
    if (!listId) throw new Error("Tranco did not return a list id");
    const url = `https://tranco-list.eu/download/${listId}/${TRANCO_COUNT}`;
    say({ phase: "downloading", url });
    const csvRes = await fetch(url);
    if (!csvRes.ok) throw new Error(`download failed: HTTP ${csvRes.status}`);
    const csv = await csvRes.text();
    const text = parseTrancoCsv(csv);
    if (!text) throw new Error("the downloaded list was empty");
    _tranco = "\n" + text;
    await dbPut("csv", text);
    await dbPut("meta", { listId, count: meta.count || TRANCO_COUNT, fetchedAt: Date.now(), bytes: csv.length });
    say({ phase: "done", bytes: csv.length });
    return _tranco;
  } catch (e) {
    _tranco = null;
    say({ phase: "error", message: String((e && e.message) || e) });
    throw e;
  }
}

/** Rank for a domain, or null when it is outside the bundled list. */
export function trancoLookup(text, domain) {
  if (!text || !domain) return null;
  const needle = `\n${String(domain).toLowerCase()},`;
  const at = text.indexOf(needle);
  if (at < 0) return null;
  const end = text.indexOf("\n", at + needle.length);
  const rank = Number.parseInt(text.slice(at + needle.length, end < 0 ? undefined : end), 10);
  return Number.isFinite(rank) ? rank : null;
}

/** Popularity score 0-100 from a Tranco rank.
 *  Log scale calibrated to the top 10 million domains, so a rank inside the
 *  bundled top-1M list still reads as a real number:
 *  #1 -> 100 · #1k -> 57 · #100k -> 29 · #1M -> 14 */
export function trancoScore(rank, scale = 1e7) {
  if (!rank || rank < 1) return 0;
  const score = Math.round(100 * (1 - Math.log10(rank) / Math.log10(scale)));
  return Math.max(1, Math.min(100, score));
}

/** Calendar age between two dates: "11 years, 0 months, 22 days".
 *  Day counts alone get leap years and month lengths wrong, so this borrows
 *  the way age is counted by hand. Pure and UTC-based, so a test can pin an
 *  exact date pair. Returns null for junk or a future date. */
export function humanAge(from, now = new Date()) {
  if (from == null || from === "") return null;
  const start = from instanceof Date ? from : new Date(from);
  if (!start || Number.isNaN(start.getTime()) || Number.isNaN(now.getTime()) || start > now) return null;

  let years = now.getUTCFullYear() - start.getUTCFullYear();
  let months = now.getUTCMonth() - start.getUTCMonth();
  let days = now.getUTCDate() - start.getUTCDate();
  if (days < 0) {
    months -= 1;
    days += new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const unit = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = years > 0
    ? [unit(years, "year"), unit(months, "month"), unit(days, "day")]
    : months > 0
      ? [unit(months, "month"), unit(days, "day")]
      : [unit(days, "day")];
  return { years, months, days, label: parts.join(", ") };
}

/** "8 months ago" / "3 days ago" / "in 9 months" — biggest unit only, the way
 *  a person says it. Pairs with humanAge() for the age band's third line. */
export function relativeSince(date, now = new Date()) {
  // note: new Date(null) is 1970, not "invalid" — reject empties explicitly
  if (date == null || date === "") return "";
  const d = date instanceof Date ? date : new Date(date);
  if (!d || Number.isNaN(d.getTime()) || Number.isNaN(now.getTime())) return "";
  const future = d > now;
  const a = humanAge(future ? now : d, future ? d : now);
  if (!a) return "";
  const unit = a.years >= 1 ? `${a.years} year${a.years === 1 ? "" : "s"}`
    : a.months >= 1 ? `${a.months} month${a.months === 1 ? "" : "s"}`
      : `${a.days} day${a.days === 1 ? "" : "s"}`;
  return future ? `in ${unit}` : `${unit} ago`;
}

/** Share of judged audit checks that pass (ok = 1, warn = ½, bad = 0).
 *  "info" rows carry no judgement and are ignored. Feeds siteScore(). */
export function healthRatio(checks = []) {
  const judged = checks.filter((c) => c.status === "ok" || c.status === "warn" || c.status === "bad");
  if (!judged.length) return 0;
  const earned = judged.reduce((sum, c) => sum + (c.status === "ok" ? 1 : c.status === "warn" ? 0.5 : 0), 0);
  return earned / judged.length;
}

/**
 * The local "Site Inspector score" — deliberately NOT a popularity rank, and
 * labelled as such in the UI. It always produces a number, which global lists
 * cannot do for small sites. Weights: on-page health 40, domain age 40,
 * presence in the public top-1M list 20.
 */
export function siteScore({ onPageRatio = 0, ageDays = null, trancoRank = null } = {}) {
  const onPage = Math.round(Math.max(0, Math.min(1, onPageRatio)) * 40);

  let age = 0;
  if (Number.isFinite(ageDays) && ageDays > 0) {
    const years = ageDays / 365.25;
    if (years >= 10) age = 40;
    else if (years >= 5) age = 34;
    else if (years >= 2) age = 28;
    else if (years >= 1) age = 20;
    else if (years >= 0.5) age = 12;
    else age = 6;
  }

  let popularity = 0;
  if (trancoRank) {
    if (trancoRank <= 10000) popularity = 20;
    else if (trancoRank <= 100000) popularity = 15;
    else popularity = 8;
  }

  return { total: Math.max(0, Math.min(100, onPage + age + popularity)), onPage, age, popularity };
}
