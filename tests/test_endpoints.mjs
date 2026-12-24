/**
 * The options page promises: "Every network request this extension can make is
 * listed above, with the switch that allows it." That list is a product claim,
 * so it is checked against the manifest's own host permissions — the hosts the
 * extension is *allowed* to reach. When tranco-list.eu was added to the panel's
 * Ranking card the list was never updated, and the About text went on claiming
 * completeness.
 *
 * The check is deliberately two-way: a host in the list that the manifest does
 * not grant is a stale entry, and a granted host missing from the list breaks
 * the promise. It cannot see a fetch whose host is not in the manifest at all
 * (that would be an unreachable request anyway) — that direction is covered by
 * keeping the manifest the single source of granted origins.
 *
 *   node test_endpoints.mjs
 */
import { readFileSync } from "node:fs";

const EXT = new URL("../", import.meta.url);
let passed = 0, failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; console.log("  ok   " + name); }
  else { failed += 1; console.log("  FAIL " + name + (detail === undefined ? "" : "  got: " + JSON.stringify(detail))); }
};

const manifest = JSON.parse(readFileSync(new URL("manifest.json", EXT), "utf8"));
const optionsHtml = readFileSync(new URL("options.html", EXT), "utf8");

/** host of an origin pattern like "https://tranco-list.eu/*" */
const hostOf = (pattern) => {
  try { return new URL(String(pattern).replace(/\/\*$/, "/")).host; } catch (e) { return ""; }
};

const granted = [...(manifest.host_permissions || []), ...(manifest.optional_host_permissions || [])]
  .map(hostOf).filter(Boolean);
check("the manifest grants at least one host origin", granted.length > 0, granted);

// the endpoint list lives in the <ul class="net"> block
const block = (optionsHtml.match(/<ul class="net">([\s\S]*?)<\/ul>/) || [])[1] || "";
const listed = [...block.matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1].trim());
check("the options page has an endpoint list to check", listed.length > 0, listed);

for (const host of granted) {
  check(`options.html names ${host} — a granted host must appear in the endpoint list`,
    listed.includes(host), { listed });
}
for (const host of listed) {
  check(`options.html lists ${host}, which the manifest actually grants`,
    granted.includes(host), { granted });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
