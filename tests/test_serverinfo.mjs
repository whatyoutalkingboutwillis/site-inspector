/**
 * Unit tests for lib/serverinfo.js — parsing, flag mapping, scoring, and the
 * real bundled Tranco index. One live check against dns.google + Team Cymru.
 *   node test_serverinfo.mjs
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  parseOriginTxt, parseAsnTxt, reverseIpv4, reverseIpv6, ptrLookup, ccToEmoji, humanAge, relativeSince,
  trancoLookup, trancoScore, serverNetwork, siteScore, healthRatio,
} from "../lib/serverinfo.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------------ Team Cymru TXT parsing */
const origin = parseOriginTxt("13335 | 172.66.40.0/21 | US | arin | 2015-02-25");
check("origin: asn", origin && origin.asn === 13335, origin);
check("origin: prefix", origin && origin.prefix === "172.66.40.0/21", origin);
check("origin: country", origin && origin.cc === "US", origin);
check("origin: registry", origin && origin.registry === "arin", origin);
check("origin: quoted form", (parseOriginTxt('"13335 | 1.2.3.0/24 | DE | ripencc | 2010-01-01"') || {}).cc === "DE");
check("origin: garbage rejected", parseOriginTxt("not a cymru record") === null, parseOriginTxt("not a cymru record"));
check("origin: empty rejected", parseOriginTxt("") === null);

const asn = parseAsnTxt("13335 | US | arin | 2010-07-14 | CLOUDFLARENET - Cloudflare, Inc., US");
check("asn: number", asn && asn.asn === 13335, asn);
check("asn: org name", asn && asn.org.includes("CLOUDFLARENET"), asn);
check("asn: garbage rejected", parseAsnTxt("nope") === null);

/* ------------------------------------------------------------ IPv6 form */
// the exact string the live Cymru origin6 zone answered for this address
check("reverseIpv6: Cloudflare address, verified against the live zone",
  reverseIpv6("2606:4700:10::6814:179a")
  === "a.9.7.1.4.1.8.6.0.0.0.0.0.0.0.0.0.0.0.0.0.1.0.0.0.0.7.4.6.0.6.2",
  reverseIpv6("2606:4700:10::6814:179a"));
check("reverseIpv6: full uncompressed form", reverseIpv6("2001:0db8:0000:0000:0000:0000:0000:0001")
  === "1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2",
  reverseIpv6("2001:0db8:0000:0000:0000:0000:0000:0001"));
check("reverseIpv6: uppercase handled", reverseIpv6("2001:DB8::1") === reverseIpv6("2001:db8::1"));
check("reverseIpv6: zone suffix stripped", reverseIpv6("fe80::1%eth0") === reverseIpv6("fe80::1"));
check("reverseIpv6: rejects IPv4", reverseIpv6("172.66.43.34") === null);
check("reverseIpv6: rejects nonsense", reverseIpv6(":::") === null && reverseIpv6("gggg::1") === null && reverseIpv6("1:2:3") === null);
check("reverseIpv6: rejects too many groups", reverseIpv6("1:2:3:4:5:6:7:8:9") === null);

/* ------------------------------------------------------------- utilities */
check("reverseIpv4", reverseIpv4("172.66.43.34") === "34.43.66.172", reverseIpv4("172.66.43.34"));
check("reverseIpv4 rejects hostnames", reverseIpv4("example.com") === null);
check("flag DE", ccToEmoji("DE") === "🇩🇪", ccToEmoji("DE"));
check("flag us lowercase", ccToEmoji("us") === "🇺🇸", ccToEmoji("us"));
check("flag rejects junk", ccToEmoji("XYZ") === "" && ccToEmoji("") === "");

/* ----------------------------------------------------------- domain age */
const pinned = humanAge(new Date("2015-10-16T00:00:00Z"), new Date("2026-11-07T00:00:00Z"));
check("age: 2015-10-16 -> 2026-11-07 = 11y 0m 22d",
  pinned && pinned.label === "11 years, 0 months, 22 days", pinned);
check("age: fields exposed", pinned && pinned.years === 11 && pinned.months === 0 && pinned.days === 22, pinned);
check("age: same day = 0 days",
  humanAge(new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z")).label === "0 days");
check("age: short month borrow (Jan 31 -> Feb 29 2024) = 29 days",
  humanAge(new Date("2024-01-31T00:00:00Z"), new Date("2024-02-29T00:00:00Z")).label === "29 days",
  humanAge(new Date("2024-01-31T00:00:00Z"), new Date("2024-02-29T00:00:00Z")));
check("age: leap-day anniversary",
  humanAge(new Date("2020-02-29T00:00:00Z"), new Date("2021-03-01T00:00:00Z")).label === "1 year, 0 months, 0 days",
  humanAge(new Date("2020-02-29T00:00:00Z"), new Date("2021-03-01T00:00:00Z")));
check("age: under a year omits the year part",
  humanAge(new Date("2026-09-01T00:00:00Z"), new Date("2026-11-07T00:00:00Z")).label === "2 months, 6 days",
  humanAge(new Date("2026-09-01T00:00:00Z"), new Date("2026-11-07T00:00:00Z")));
check("age: future date rejected", humanAge(new Date("2030-01-01T00:00:00Z"), new Date("2026-11-07T00:00:00Z")) === null);
check("age: junk rejected", humanAge("not a date") === null);
check("age: singular forms", humanAge(new Date("2025-11-06T00:00:00Z"), new Date("2026-11-07T00:00:00Z")).label === "1 year, 0 months, 1 day",
  humanAge(new Date("2025-11-06T00:00:00Z"), new Date("2026-11-07T00:00:00Z")));

/* --------------------------------------------------- relative phrasing */
check("relative: Mar 6 2026 -> Nov 7 2026 = 8 months ago",
  relativeSince(new Date("2026-03-06T00:00:00Z"), new Date("2026-11-07T00:00:00Z")) === "8 months ago",
  relativeSince(new Date("2026-03-06T00:00:00Z"), new Date("2026-11-07T00:00:00Z")));
check("relative: future date reads 'in ...'",
  relativeSince(new Date("2027-08-02T00:00:00Z"), new Date("2026-11-07T00:00:00Z")) === "in 8 months",
  relativeSince(new Date("2027-08-02T00:00:00Z"), new Date("2026-11-07T00:00:00Z")));
check("relative: days when under a month",
  relativeSince(new Date("2026-11-04T00:00:00Z"), new Date("2026-11-07T00:00:00Z")) === "3 days ago",
  relativeSince(new Date("2026-11-04T00:00:00Z"), new Date("2026-11-07T00:00:00Z")));
check("relative: singular day", relativeSince(new Date("2026-11-06T00:00:00Z"), new Date("2026-11-07T00:00:00Z")) === "1 day ago");
check("relative: years take priority", relativeSince(new Date("2010-08-02T00:00:00Z"), new Date("2026-11-07T00:00:00Z")) === "16 years ago",
  relativeSince(new Date("2010-08-02T00:00:00Z"), new Date("2026-11-07T00:00:00Z")));
check("relative: junk safe", relativeSince("nope") === "" && relativeSince(null) === "");

/* -------------------------------------------------------------- scoring */
check("score rank 1 = 100", trancoScore(1) === 100, trancoScore(1));
check("score rank 1000 = 57", trancoScore(1000) === 57, trancoScore(1000));
check("score rank 100000 = 29", trancoScore(100000) === 29, trancoScore(100000));
check("score rank 1m = 14", trancoScore(1000000) === 14, trancoScore(1000000));
check("score unranked = 0", trancoScore(null) === 0 && trancoScore(0) === 0);

/* ------------------------------------------- local Site Inspector score */
const perfect = siteScore({ onPageRatio: 1, ageDays: 4000, trancoRank: 179 });
check("siteScore: perfect inputs = 100", perfect.total === 100, perfect);
check("siteScore: parts add up", perfect.onPage === 40 && perfect.age === 40 && perfect.popularity === 20, perfect);
const midage = siteScore({ onPageRatio: 0.5, ageDays: 400 });
check("siteScore: half-health + 1y domain = 40", midage.total === 40, midage);
check("siteScore: empty = 0", siteScore().total === 0 && siteScore({}).total === 0);
const small = siteScore({ onPageRatio: 1, ageDays: 30, trancoRank: 500000 });
check("siteScore: young small site = 54", small.total === 54, small);
check("siteScore: clamps", siteScore({ onPageRatio: 5, ageDays: 99999, trancoRank: 1 }).total === 100);

check("healthRatio: mixed", healthRatio([
  { status: "ok" }, { status: "warn" }, { status: "bad" }, { status: "info" },
]) === 0.5, healthRatio([{ status: "ok" }, { status: "warn" }, { status: "bad" }, { status: "info" }]));
check("healthRatio: no judged rows = 0", healthRatio([{ status: "info" }, { status: "info" }]) === 0);
check("healthRatio: all ok = 1", healthRatio([{ status: "ok" }, { status: "ok" }]) === 1);

/* --------------------------------------------------- bundled Tranco data */
let trancoText = "";
try {
  const gz = readFileSync(new URL("../data/tranco.txt.gz", import.meta.url));
  trancoText = "\n" + gunzipSync(gz).toString("utf8");
} catch (e) {
  console.log("!! bundled Tranco file missing — run tools/update-tranco.py");
}
const trancoLines = trancoText ? trancoText.trim().split("\n").length : 0;
check("tranco: index holds 1,000,000 domains", trancoLines === 1000000, trancoLines);
check("tranco: google.com = #1", trancoLookup(trancoText, "google.com") === 1, trancoLookup(trancoText, "google.com"));
check("tranco: example.com = #179", trancoLookup(trancoText, "example.com") === 179, trancoLookup(trancoText, "example.com"));
check("tranco: ups.com = #658", trancoLookup(trancoText, "ups.com") === 658, trancoLookup(trancoText, "ups.com"));
// the bundled list is sorted by domain, not by rank — so a deep rank really
// exercises the lookup, not just the head of the file
check("tranco: deep rank found", trancoLookup(trancoText, "smmquality.com") === 825826, trancoLookup(trancoText, "smmquality.com"));
check("tranco: small business absent", trancoLookup(trancoText, "concretecutting.miami") === null);
check("tranco: no substring false hit", trancoLookup(trancoText, "oogle.com") === null, trancoLookup(trancoText, "oogle.com"));
check("tranco: looks up registrable only", trancoLookup(trancoText, "www.example.com") === null);

/* --------------------------------------------------- live IPv6 + reverse DNS */
try {
  const v6info = await serverNetwork("example.com");
  check("live: IPv6 address resolved", !!v6info && /^[0-9a-f:]+$/i.test(v6info.ipv6), v6info && v6info.ipv6);
  check("live: IPv6 network looked up in its own zone",
    !!v6info && v6info.ipv6Network && v6info.ipv6Network.asn === 13335, v6info && v6info.ipv6Network);
  check("live: IPv6 prefix present", !!v6info && /::?\/\d+$/.test((v6info.ipv6Network || {}).prefix || ""),
    v6info && v6info.ipv6Network && v6info.ipv6Network.prefix);
  check("live: PTR reported as absent rather than invented", !!v6info && v6info.ptr === "", v6info && v6info.ptr);
  console.log("      live example.com v6 →", JSON.stringify({ ip6: v6info.ipv6, net: v6info.ipv6Network && v6info.ipv6Network.prefix, ptr: v6info.ptr }));
  const withPtr = await ptrLookup("8.8.8.8");
  check("live: PTR found where one exists (8.8.8.8)", /dns\.google|google\.com/i.test(withPtr), withPtr);
} catch (e) {
  console.log("SKIP  live IPv6 lookup (" + e.message + ")");
}

/* --------------------------------------------- live DNS + ASN lookup (net) */
try {
  const info = await serverNetwork("example.com");
  check("live: resolved an IPv4", !!info && /^\d{1,3}(\.\d{1,3}){3}$/.test(info.ip), info && info.ip);
  check("live: got an ASN", !!info && info.asn > 0, info && info.asn);
  check("live: got a country code", !!info && /^[A-Z]{2}$/.test(info.cc), info && info.cc);
  console.log("      live example.com →", JSON.stringify(info));
} catch (e) {
  console.log("SKIP  live lookup (" + e.message + ")");
}

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all serverinfo checks passed"));
process.exit(failures ? 1 : 0);
