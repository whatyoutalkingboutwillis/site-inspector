/**
 * Unit tests for lib/reach.js — "is it online, or is it me?".
 *   node test_reach.mjs
 */
import { reachVerdict, looksRefused, reachLines, VERDICTS, isIpAddress } from "../lib/reach.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------------------------- the ladder -- */
check("no network at all blames the connection",
  reachVerdict({ online: false }).key === "offline" && reachVerdict({ online: false }).blame === "you");
check("a domain that does not resolve blames the site",
  reachVerdict({ online: true, dnsOk: false }).blame === "site");
check("DNS fine but no answer blames the site",
  reachVerdict({ online: true, dnsOk: true, addresses: ["1.2.3.4"], error: "net::ERR_CONNECTION_REFUSED" }).key === "unreachable");
check("a Cloudflare refusal says it is up but refusing, not down",
  reachVerdict({ online: true, dnsOk: true, status: 403, refused: true }).key === "refused"
  && reachVerdict({ online: true, dnsOk: true, status: 403, refused: true }).online === true);
check("a 500 says the site is up and broken", reachVerdict({ online: true, dnsOk: true, status: 500 }).blame === "site");
check("a 200 says the site is up and the fault is local",
  reachVerdict({ online: true, dnsOk: true, status: 200 }).blame === "you");
check("an opaque answer still counts as up",
  reachVerdict({ online: true, dnsOk: true, opaque: true }).key === "up");
check("nothing read at all is 'unknown', not a guess",
  reachVerdict({}).key === "unknown" && reachVerdict({}).blame === "unknown");
check("every verdict carries a sentence a person can act on",
  Object.values(VERDICTS).every((v) => typeof v === "string" && v.length > 30));
check("no verdict invents a third-party uptime service",
  !Object.values(VERDICTS).some((v) => /everyone|isitdown|downdetector/i.test(v)));

/* ------------------------------------------------------- bot-wall detection */
check("403 with Cloudflare headers is a refusal, flagged as Cloudflare",
  looksRefused(403, { server: "cloudflare", "cf-ray": "abc" }).refused
  && looksRefused(403, { server: "cloudflare" }).cf);
check("403 from a plain nginx is a refusal without claiming Cloudflare",
  looksRefused(403, { server: "nginx" }).refused && !looksRefused(403, { server: "nginx" }).cf);
check("200 is never a refusal", !looksRefused(200, { server: "cloudflare" }).refused);
check("a challenge header counts even without a 403",
  looksRefused(200, { "cf-mitigated": "challenge" }).refused);

/* --------------------------------------------------------------- the lines */
const up = reachLines(reachVerdict({ online: true, dnsOk: true, addresses: ["93.184.215.14"], status: 200 }));
check("the ladder renders three labelled lines", up.length === 3 && up[0].label === "Your connection", up);
check("the DNS line shows what it resolved to", /93\.184/.test(up[1].value), up[1]);
check("the response line shows the status", /HTTP 200/.test(up[2].value), up[2]);
/* a literal address is its own answer: asking DNS about it returns NXDOMAIN, which
   used to make "my local server is stopped" read as "the domain does not resolve" */
check("an IP literal is recognised as an address, not a hostname",
  isIpAddress("127.0.0.1") === true && isIpAddress("192.168.1.1") === true && isIpAddress("255.255.255.255") === true);
check("anything else is not", isIpAddress("example.com") === false && isIpAddress("999.1.1.1") === false
  && isIpAddress("10.0.0") === false && isIpAddress("") === false && isIpAddress(undefined) === false);
check("a stopped server on a literal address blames the server, not DNS",
  reachVerdict({ online: true, dnsOk: true, addresses: ["127.0.0.1"], error: "net::ERR_CONNECTION_REFUSED" }).key === "unreachable");
check("and the panel's line for it says the server did not answer",
  reachLines(reachVerdict({ online: true, dnsOk: true, addresses: ["127.0.0.1"], error: "net::ERR_CONNECTION_REFUSED" }))
    .find((l) => l.label === "Server response").value.startsWith("no answer"));

const down = reachLines(reachVerdict({ online: false }));
check("with no network the lines say so rather than showing blanks",
  /no network/.test(down[0].value) && /not tested/.test(down[1].value), down);

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all reachability checks passed"));
/* The owner's report: a page he can see, with the panel saying "Down". The probe failing
   is about this browser (a blocker, a VPN, a CDN that refuses HEAD) — the loaded page in the
   tab is the strongest evidence there is, and it must win. */
const loaded = { dnsOk: true, addresses: ["23.227.38.74"], pageLoaded: true };
check("a failed probe is NOT 'down' when the page in the tab loaded",
  reachVerdict({ ...loaded, error: "the server did not answer" }).key === "up",
  reachVerdict({ ...loaded, error: "the server did not answer" }).key);
check("and the verdict says why, rather than claiming the site is fine",
  /page in your tab loaded/.test(reachVerdict({ ...loaded, error: "the server did not answer" }).verdict),
  reachVerdict({ ...loaded, error: "the server did not answer" }).verdict);
check("it is not marked as the site's fault",
  reachVerdict({ ...loaded, error: "the server did not answer" }).blame === "you");
check("a failed probe with NO loaded page still reads as unreachable",
  reachVerdict({ dnsOk: true, addresses: ["23.227.38.74"], error: "the server did not answer" }).key === "unreachable");
// A loaded page PROVES the domain resolved, so it outranks the DNS probe — which asks
// Google DNS and can come back empty on a rate limit while the site is perfectly reachable.
check("a loaded page outranks a DNS probe that came back empty",
  reachVerdict({ ...loaded, dnsOk: false }).key === "up",
  reachVerdict({ ...loaded, dnsOk: false }).key);
check("but with no loaded page, an unresolved domain still reads as a DNS failure",
  reachVerdict({ dnsOk: false, addresses: [] }).key === "dns");
check("an opaque answer is already 'up' and is left alone",
  reachVerdict({ ...loaded, opaque: true }).key === "up");
check("a readable status is never overridden by pageLoaded",
  reachVerdict({ ...loaded, status: 200 }).key === "up");
check("a bot wall still reads as refused, not as up",
  reachVerdict({ ...loaded, status: 403, refused: true }).key === "refused");

// In a normal browser the extension's cross-origin probe is no-cors, so its reply is OPAQUE —
// the ordinary case, not an exotic one. The pageLoaded branch must still win then: a loaded
// page outranks an empty DNS answer however the probe came back, or the card reads "the domain
// does not resolve" for a page the owner is looking at. (The `!opaque` guard that used to sit
// here killed the whole branch on every real site.)
check("a loaded page outranks an empty DNS answer even when the probe was opaque",
  reachVerdict({ ...loaded, dnsOk: false, opaque: true }).key === "up",
  reachVerdict({ ...loaded, dnsOk: false, opaque: true }).key);
check("...and when the probe was opaque AND failed",
  reachVerdict({ dnsOk: false, addresses: [], opaque: true, error: "x", pageLoaded: true }).key === "up",
  reachVerdict({ dnsOk: false, addresses: [], opaque: true, error: "x", pageLoaded: true }).key);
check("an empty DNS answer with no loaded page is still a DNS failure",
  reachVerdict({ dnsOk: false, addresses: [], opaque: true }).key === "dns");

// A bare 503 is the server erroring (5xx), not a wall. Treating it as "bot protection" told the
// owner a broken origin was refusing his browser.
check("a bare 503 is a server error, not a bot wall", looksRefused(503, { server: "nginx" }).refused === false);
check("a 503 behind Cloudflare is still a wall", looksRefused(503, { server: "cloudflare", "cf-ray": "x" }).refused === true);
check("a 403 is a refusal whatever the server says", looksRefused(403, { server: "nginx" }).refused === true);
check("a bare 503 verdict blames the site's server, not bot protection",
  reachVerdict({ online: true, dnsOk: true, status: 503, refused: looksRefused(503, { server: "nginx" }).refused }).key === "error",
  reachVerdict({ online: true, dnsOk: true, status: 503, refused: looksRefused(503, { server: "nginx" }).refused }).key);

process.exit(failures ? 1 : 0);
