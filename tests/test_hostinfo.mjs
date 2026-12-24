/**
 * Unit tests for lib/hostinfo.js — "who hosts this website?".
 *   node test_hostinfo.mjs
 */
import { describeHost, hostFromHeaders, hostFromNameservers, hostFromMail,
  providerUrl, ipUrl, asnUrl, rdapUrl } from "../lib/hostinfo.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ---------------------------------------------------------------- headers */
check("Vercel is read from x-vercel-id",
  hostFromHeaders({ "x-vercel-id": "iad1::abc" })[0].name === "Vercel", hostFromHeaders({ "x-vercel-id": "iad1::abc" }));
check("Netlify from x-nf-request-id",
  hostFromHeaders({ "x-nf-request-id": "01H" })[0].name === "Netlify");
check("GitHub Pages from x-github-request-id",
  hostFromHeaders({ "x-github-request-id": "abc" })[0].name === "GitHub Pages");
check("CloudFront is read from x-amz-cf-id",
  hostFromHeaders({ "x-amz-cf-id": "xyz" }).some((p) => p.name === "Amazon CloudFront"));
check("a plain nginx box claims no platform", hostFromHeaders({ server: "nginx/1.24.0" }).length === 0);
check("header matching is case-insensitive",
  hostFromHeaders({ "X-Vercel-Id": "x" }).some((p) => p.name === "Vercel"));

/* -------------------------------------------------------------------- DNS */
check("Cloudflare nameservers", hostFromNameservers(["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"]).name === "Cloudflare");
check("GoDaddy nameservers", hostFromNameservers(["ns01.domaincontrol.com"]).name === "GoDaddy");
check("Route 53 nameservers", hostFromNameservers(["ns-123.awsdns-45.com"]).name === "Amazon Route 53");
check("Wix DNS", hostFromNameservers(["ns1.wixdns.net"]).name === "Wix");
check("an IANA nameserver is honestly unknown", hostFromNameservers(["a.iana-servers.net"]) === null,
  hostFromNameservers(["a.iana-servers.net"]));
check("no nameservers is not a crash", hostFromNameservers([]) === null && hostFromNameservers(null) === null);

/* ------------------------------------------------------------------- mail */
check("Google Workspace from MX", hostFromMail(["aspmx.l.google.com", "alt1.aspmx.l.google.com"], []).name === "Google Workspace");
check("Microsoft 365 from MX", hostFromMail(["acme-com.mail.protection.outlook.com"], []).name === "Microsoft 365");
check("GoDaddy mail is named as such", hostFromMail(["mail.store.secureserver.net"], []).name === "GoDaddy email");
check("SPF alone still tells you who sends the mail",
  hostFromMail([], ["v=spf1 include:_spf.google.com ~all"]).name === "Google Workspace");
check("the reason says whether it came from MX or SPF",
  hostFromMail([], ["v=spf1 include:outlook.com -all"]).via === "SPF", hostFromMail([], ["v=spf1 include:outlook.com -all"]));
check("an unknown mail host is not guessed at", hostFromMail(["mail.acme.example"], []) === null);

/* --------------------------------------------------------- the whole story */
const behindCf = describeHost({
  nameservers: ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"],
  mxRecords: ["aspmx.l.google.com"],
  headers: { server: "cloudflare", "cf-ray": "8a1b2c3d-IAD" },
  server: { asn: "13335", org: "Cloudflare, Inc.", cc: "US" },
});
const byLabel = (r, l) => (r.lines.find((x) => x.label === l) || {});
check("a Cloudflare site says so", behindCf.platform === "Cloudflare", behindCf);
check("and it says the origin is masked, with the edge ASN as evidence",
  behindCf.originMasked && /masked/.test(byLabel(behindCf, "Origin server").value) && /AS13335/.test(byLabel(behindCf, "Origin server").value),
  byLabel(behindCf, "Origin server"));
check("DNS names the company, not just the hostname",
  /^Cloudflare/.test(byLabel(behindCf, "DNS").value), byLabel(behindCf, "DNS"));
check("email names the mail provider", /Google Workspace/.test(byLabel(behindCf, "Email").value), byLabel(behindCf, "Email"));

const bare = describeHost({ nameservers: ["ns1.acme.example"], headers: { server: "nginx" }, server: { asn: "64500", org: "Acme Hosting BV", cc: "NL" } });
check("an unhidden host is named from its network",
  /Acme Hosting BV/.test(byLabel(bare, "Origin server").value) && !bare.originMasked, byLabel(bare, "Origin server"));
check("an unknown mail setup is reported as no MX, not as a blank",
  !bare.hasMx && /no MX records/.test(byLabel(bare, "Email").value), byLabel(bare, "Email"));
check("every section always yields four labelled lines", bare.lines.length === 4, bare.lines.map((l) => l.label));
check("no input at all still produces lines rather than throwing",
  describeHost().lines.length === 4 && describeHost(null).lines.length === 4);

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all host-info checks passed"));
/* ------------------------------------------------------------- links ----- */
check("a known company links to its own site", providerUrl("Cloudflare") === "https://www.cloudflare.com/");
check("an unknown name falls back to a search, never to a dead link",
  providerUrl("Some Tiny Host").startsWith("https://duckduckgo.com/?q="), providerUrl("Some Tiny Host"));
check("an empty name yields no link", providerUrl("") === "" && providerUrl(null) === "");
check("the ASN link goes to a live lookup", asnUrl("13335") === "https://bgp.tools/as/13335");
check("the ASN link tolerates an AS prefix", asnUrl("AS13335") === "https://bgp.tools/as/13335");
check("the RDAP link points at the registry record for the domain",
  rdapUrl("concretecutting.miami") === "https://rdap.org/domain/concretecutting.miami");
check("the IP lookup always has a query", ipUrl("8.8.8.8").length > 30 && ipUrl("").length === 0, ipUrl("8.8.8.8"));
const linked = describeHost({
  nameservers: ["ada.ns.cloudflare.com"], mxRecords: ["aspmx.l.google.com"],
  headers: { "cf-ray": "x" }, server: { asn: "13335", org: "Cloudflare, Inc." },
});
check("every host line carries a link field",
  linked.lines.every((l) => typeof l.href === "string"), linked.lines);
check("the DNS and mail lines link to the companies, not to a search",
  linked.lines.find((l) => l.label === "DNS").href.includes("cloudflare.com")
  && linked.lines.find((l) => l.label === "Email").href.includes("google.com"),
  linked.lines.map((l) => [l.label, l.href]));
check("the masked-origin line links to the network that answered, not nowhere",
  /cloudflare|bgp\.tools/.test(linked.lines.find((l) => l.label === "Origin server").href),
  linked.lines.find((l) => l.label === "Origin server"));

process.exit(failures ? 1 : 0);
