/**
 * Unit tests for lib/geo.js — the crawler-facing half of GEO.
 *   node test_geo.mjs
 */
import { parseRobots, botAccess, aiBotReport, robotsDisallows, AI_BOTS } from "../lib/geo.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------------------------ parsing ---- */
const robots = `
# a normal WordPress robots.txt
User-agent: *
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php
Disallow: /?s=

User-agent: GPTBot
Disallow: /

Sitemap: https://acme.com/sitemap.xml
`;
const parsed = parseRobots(robots);
check("two groups are parsed", parsed.groups.length === 2, parsed.groups.map((g) => g.agents));
check("consecutive user-agent lines share one group",
  parseRobots("User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n").groups[0].agents.length === 2);
check("comments and blank lines are ignored", parseRobots("# hi\n\n").groups.length === 0);
check("sitemaps are collected", parsed.sitemaps[0] === "https://acme.com/sitemap.xml", parsed.sitemaps);
check("raw paths with a query string survive", parsed.groups[0].rules.some((r) => r.path === "/?s="));
check("empty input is safe", parseRobots(null).groups.length === 0 && parseRobots("").sitemaps.length === 0);

/* ------------------------------------------------------------- verdicts -- */
check("a bot blocked by its own group is blocked",
  botAccess(robots, "GPTBot").status === "blocked", botAccess(robots, "GPTBot"));
check("a bot with no group under a permissive * is allowed",
  botAccess(robots, "PerplexityBot").status === "allowed", botAccess(robots, "PerplexityBot"));
check("user-agent matching is case-insensitive",
  botAccess(robots, "gptbot").status === "blocked", botAccess(robots, "gptbot"));
const wide = "User-agent: *\nDisallow: /\n";
check("a site-wide block catches every AI bot",
  aiBotReport(wide).every((b) => b.status === "blocked"), aiBotReport(wide).map((b) => b.status));
check("the reason names the wildcard group",
  /User-agent: \*/i.test(botAccess(wide, "ClaudeBot").why), botAccess(wide, "ClaudeBot").why);
const none = "";
check("no robots.txt means unmentioned, not blocked",
  aiBotReport(none).every((b) => b.status === "unmentioned"), aiBotReport(none).map((b) => b.status));
check("an explicit Allow: / overrides a wider disallow",
  botAccess("User-agent: *\nDisallow: /\n\nUser-agent: PerplexityBot\nAllow: /\n", "PerplexityBot").status === "allowed",
  botAccess("User-agent: *\nDisallow: /\n\nUser-agent: PerplexityBot\nAllow: /\n", "PerplexityBot"));
check("partial disallows do not count as a block",
  botAccess("User-agent: *\nDisallow: /wp-admin/\n", "GPTBot").status === "allowed",
  botAccess("User-agent: *\nDisallow: /wp-admin/\n", "GPTBot"));

/* -------------------------------------------------------------- report --- */
const report = aiBotReport(robots);
check("the report covers every known AI crawler", report.length === AI_BOTS.length, report.length);
check("every entry carries a vendor and a reason",
  report.every((b) => b.vendor && b.why), report.filter((b) => !b.vendor || !b.why));
check("Google-Extended and CCBot are covered — they gate AI Overviews and Common Crawl",
  report.some((b) => b.name === "Google-Extended") && report.some((b) => b.name === "CCBot"));

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all geo checks passed"));
/* ------------------------------- does robots.txt block the audited page? --- */
check("an empty robots.txt allows the page", robotsDisallows("", "/contact") === false);
check("a blanket Disallow blocks a page under it",
  robotsDisallows("User-agent: *\nDisallow: /\n", "/contact") === true);
check("a Disallow on a subpath blocks only that subpath",
  robotsDisallows("User-agent: *\nDisallow: /private/\n", "/private/x") === true
  && robotsDisallows("User-agent: *\nDisallow: /private/\n", "/public") === false);
check("a longer Allow overrides a shorter Disallow",
  robotsDisallows("User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\n", "/wp-admin/admin-ajax.php") === false);
check("wildcards work: Disallow /*.pdf$ blocks PDFs only",
  robotsDisallows("User-agent: *\nDisallow: /*.pdf$\n", "/report.pdf") === true
  && robotsDisallows("User-agent: *\nDisallow: /*.pdf$\n", "/report.pdf.html") === false);
check("a bot-specific group does not decide the wildcard verdict",
  robotsDisallows("User-agent: GPTBot\nDisallow: /\n", "/anything") === false);
check("an unknown path with no rules is allowed", robotsDisallows("User-agent: *\nDisallow: /admin\n", "/shop") === false);

process.exit(failures ? 1 : 0);
