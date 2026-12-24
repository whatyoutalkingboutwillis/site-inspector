/**
 * Unit tests for the Open PageRank client: response parsing, endpoint fallback
 * and the error taxonomy the UI depends on. Network is stubbed, so this runs
 * offline and covers shapes the live API will not produce on demand (403
 * address binding, 429 quota, endpoint moves).
 *   node test_opr.mjs
 */
import {
  openPageRank, describeOprError, OprError, OPR_HOST, looksLikeOprKey,
} from "../lib/serverinfo.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

const realFetch = globalThis.fetch;
const calls = [];
/** Queue of canned answers; each entry is a Response-like or a thrown error. */
let queue = [];
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null, headers: opts.headers || {} });
  const next = queue.shift();
  if (!next) throw new Error("unexpected extra request: " + url);
  if (next.throws) throw new Error(next.throws);
  return new Response(JSON.stringify(next.body), {
    status: next.status || 200,
    headers: { "content-type": "application/json" },
  });
};

const bulkOk = (over = {}) => ({
  status: 200,
  body: {
    as_of: "2026-11-01",
    count: 1,
    results: [{
      domain: "example.com",
      found: true,
      open_page_rank: 6.42,
      rank: 2479,
      referring_domains: 1203,
      history: [
        { date: "2026-09-01", open_page_rank: 6.30, estimated: false },
        { date: "2026-10-01", open_page_rank: 6.36, estimated: true },
        { date: "2026-11-01", open_page_rank: 6.42, estimated: false },
      ],
      ...over,
    }],
  },
});

const legacyOk = {
  status: 200,
  body: {
    status_code: 200,
    last_updated: "1st Nov 2026",
    response: [{ status_code: 200, error: "", page_rank_integer: 6, page_rank_decimal: 6.42, rank: "2479", domain: "example.com" }],
  },
};

const errBody = (type, message) => ({ status: 0, body: { error: { type, message } } });

async function expectError(name, fn, code, status) {
  try {
    await fn();
    check(name, false, "no error thrown");
  } catch (e) {
    const ok = e instanceof OprError && e.code === code && (status === undefined || e.status === status);
    check(name, ok, { code: e.code, status: e.status, message: e.message });
  }
}

const reset = () => { calls.length = 0; queue = []; };

/* ------------------------------------------------------------ happy path */
reset();
queue = [bulkOk()];
{
  const r = await openPageRank("example.com", "opr_live_testkey");
  check("bulk: score parsed (decimal)", r.pr === 6.42, r.pr);
  check("bulk: global rank parsed", r.rank === 2479, r.rank);
  check("bulk: referring domains parsed", r.referringDomains === 1203, r.referringDomains);
  check("bulk: history parsed", r.history.length === 3 && r.history[2].value === 6.42, r.history);
  check("bulk: as_of parsed", r.asOf === "2026-11-01", r.asOf);
  check("bulk: hits the current endpoint first", calls[0].url.endsWith("/v1/domains/bulk"), calls[0].url);
  check("bulk: uses POST (the route answers 405 to GET)", calls[0].method === "POST", calls[0].method);
  check("bulk: sends the domain in a JSON body", !!calls[0].body && calls[0].body.domains[0] === "example.com", calls[0].body);
  check("bulk: asks for history", calls[0].body && calls[0].body.include_history === true, calls[0].body);
  check("bulk: sets a JSON content type", calls[0].headers["Content-Type"] === "application/json", calls[0].headers);
  check("bulk: sends bearer + API-OPR", calls[0].headers.Authorization === "Bearer opr_live_testkey"
    && calls[0].headers["API-OPR"] === "opr_live_testkey", calls[0].headers);
}

/* -------------------------------------------------------------- not found */
reset();
queue = [bulkOk({ found: false, open_page_rank: null })];
await expectError("not found -> not-found", () => openPageRank("nope.example", "k"), "not-found");

reset();
queue = [{ status: 200, body: { status_code: 200, response: [{ status_code: 404, error: "Domain not found", page_rank_integer: 0, page_rank_decimal: 0, rank: null, domain: "nope.example" }] } }];
await expectError("legacy 404 item -> not-found", () => openPageRank("nope.example", "k"), "not-found");

/* ------------------------------------------------------------------ auth  */
reset();
queue = [errBody("authentication_error", "Missing OPR API key.")];
delete queue[0].status;
queue[0].status = 401;
await expectError("401 -> auth", () => openPageRank("example.com", "bad"), "auth", 401);

reset();
queue = [{ status: 403, body: { error: { type: "address_error", message: "Called from 1.2.3.4, key bound to 5.6.7.8" } } }];
await expectError("403 address_error -> address", () => openPageRank("example.com", "k"), "address", 403);

reset();
queue = [{ status: 429, body: { error: { type: "quota_error", message: "Monthly domain limit reached" } } }];
await expectError("429 -> quota", () => openPageRank("example.com", "k"), "quota", 429);

/* -------------------------------------------------- endpoint moved (fallback) */
reset();
queue = [
  { status: 404, body: { error: { type: "not_found_error", message: "Unknown endpoint" } } },
  { status: 405, body: { error: { type: "invalid_request_error", message: "Wrong method" } } },
  legacyOk,
];
{
  const r = await openPageRank("example.com", "k");
  check("fallback: legacy shape still parsed", r.pr === 6.42 && r.rank === 2479, r);
  check("fallback: tried POST bulk, POST bulk without history, then legacy GET",
    calls.length === 3
    && calls[0].method === "POST" && calls[0].body.include_history === true
    && calls[1].method === "POST" && !calls[1].body.include_history
    && calls[2].method === "GET" && calls[2].url.includes("/api/v1.0/getPageRank"),
    calls.map((c) => `${c.method} ${c.url}`));
  check("fallback: legacy has no history/ref-domains", r.history.length === 0 && r.referringDomains === 0, r);
}

reset();
queue = [
  { status: 404, body: {} },
  { status: 404, body: {} },
  { status: 404, body: {} },
];
await expectError("all endpoints gone -> bad-response", () => openPageRank("example.com", "k"), "bad-response");

/* -------------------------------------------------------------- transport */
reset();
queue = [{ throws: "getaddrinfo ENOTFOUND" }];
await expectError("offline -> network", () => openPageRank("example.com", "k"), "network");

reset();
await expectError("empty key -> no-key", () => openPageRank("example.com", ""), "no-key");
check("empty key makes no request", calls.length === 0, calls.length);

reset();
queue = [{ status: 200, body: { unexpected: true } }];
await expectError("unknown payload -> bad-response", () => openPageRank("example.com", "k"), "bad-response");

/* ------------------------------------------------------------ key format */
check("key: opr_live_ accepted", looksLikeOprKey("opr_live_abcd1234efgh5678"));
check("key: other opr_ prefixes accepted", looksLikeOprKey("opr_test_abcd1234efgh5678"));
check("key: hex sign-in key rejected", !looksLikeOprKey("3095653e171f675eef8d"), "3095653e171f675eef8d");
check("key: 32-char hex rejected", !looksLikeOprKey("a".repeat(32)));
check("key: empty rejected", !looksLikeOprKey("") && !looksLikeOprKey(null));
check("key: whitespace tolerated", looksLikeOprKey("  opr_live_abcd1234efgh5678  "));

/* ------------------------------------------------------------- messages  */
check("describe: auth names the key format", /opr_live_/.test(describeOprError(new OprError("auth", "x", 401))));
check("describe: auth carries the status", /HTTP 401/.test(describeOprError(new OprError("auth", "x", 401))));
check("describe: address explains the fix", /IP address/i.test(describeOprError(new OprError("address", "x", 403)))
  && /account page/i.test(describeOprError(new OprError("address", "x", 403))));
check("describe: quota names the free tier", /30,000 domains a month/.test(describeOprError(new OprError("quota", "x", 429))));
check("describe: network is not scary", /could not be reached/i.test(describeOprError(new OprError("network", "x"))));
check("describe: tolerates junk", typeof describeOprError(null) === "string");

globalThis.fetch = realFetch;
console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all Open PageRank checks passed"));
process.exit(failures ? 1 : 0);
