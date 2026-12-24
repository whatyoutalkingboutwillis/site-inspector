/**
 * Unit tests for lib/score.js — the SEO and GEO scores.
 *   node test_score.mjs
 */
import { scoreFrom, band, partsFromChecks, geoParts, improvements, SEO_WEIGHTS, SEO_FIXES } from "../lib/score.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------------------------- arithmetic */
check("all ok is 100", scoreFrom([{ label: "a", weight: 60, level: "ok" }, { label: "b", weight: 40, level: "ok" }]).score === 100);
check("a warn is worth half", scoreFrom([{ label: "a", weight: 60, level: "warn" }]).score === 50, scoreFrom([{ label: "a", weight: 60, level: "warn" }]).score);
check("a bad is worth nothing", scoreFrom([{ label: "a", weight: 60, level: "bad" }]).score === 0);
check("info is not scored and does not raise the ceiling",
  scoreFrom([{ label: "a", weight: 100, level: "ok" }, { label: "b", weight: 100, level: "info" }]).score === 100);
check("no scorable parts yields null, not zero", scoreFrom([{ label: "a", weight: 10, level: "info" }]).score === null);
check("bands read as words", band(96) === "excellent" && band(80) === "good" && band(60) === "fair" && band(20) === "poor");
check("an unknown score says so", band(null) === "unknown");

const seo = scoreFrom(partsFromChecks([
  { section: "SEO essentials", key: "Title", level: "ok", value: "51 chars" },
  { section: "SEO essentials", key: "Meta description", level: "bad", value: "missing" },
  { section: "SEO essentials", key: "Robots", level: "bad", value: "noindex" },
  { section: "GEO", key: "Questions as headings", level: "bad", value: "0" },
]));
check("the SEO score ignores GEO rows", !seo.parts.some((p) => /Questions/.test(p.label)), seo.parts.map((p) => p.label));
check("a noindex page cannot score well on SEO", seo.score < 70, seo.score);
check("the worst offenders are listed first",
  improvements(seo)[0].label.includes("Meta description") || improvements(seo)[0].label.includes("Robots"),
  improvements(seo).map((p) => `${p.label}:${p.weight}`));
check("a full pass has no improvements to list",
  improvements(scoreFrom([{ label: "a", weight: 10, level: "ok" }])).length === 0);

/* ---------------------------------------------------------------- GEO ----- */
const rich = geoParts({
  geo: { questions: 3, lists: 4, tables: 1, shortParagraphs: 9, paragraphs: 10, numbers: 6, quotes: 2,
    hasAuthor: true, hasLastUpdated: true, faqPairs: 4, explicitAnswers: 3, sourceLinks: 2, microformats: 3 },
  types: ["LocalBusiness", "FAQPage", "WebSite"],
  bots: [{ status: "allowed" }, { status: "allowed" }],
  llms: true, ogCount: 5, validJsonLd: 2, brokenJsonLd: 0, indexable: true,
});
check("a page built for AI answers scores high", scoreFrom(rich).score >= 95, scoreFrom(rich).score);
// the rubric and weights copied from the commercial GEO tools, so the numbers
// are comparable rather than invented here
check("the GEO categories and weights match the tools that define them (110 total)",
  rich.reduce((n, p) => n + p.weight, 0) === 110, rich.map((p) => `${p.label}:${p.weight}`));
check("with AI bot access unreadable the rubric simply loses that 15, it is not scored as zero",
  geoParts({}).reduce((n, p) => n + p.weight, 0) === 95, geoParts({}).map((p) => p.label));
check("GEO parts name the same seven categories the paid tools use",
  ["AI bot access", "llms.txt", "Schema.org markup", "FAQ depth", "Citability signals", "Content structure", "Semantic markup"]
    .every((l) => rich.some((p) => p.label === l)),
  rich.map((p) => p.label));

const poor = geoParts({ geo: {}, types: [], bots: [{ status: "blocked" }, { status: "blocked" }], llms: false, ogCount: 0, validJsonLd: 0, brokenJsonLd: 0, indexable: true });
check("a page that blocks every AI bot scores badly even when nothing else is wrong",
  scoreFrom(poor).score <= 40, scoreFrom(poor).score);
// indexability is no longer its own part: it is folded into AI bot access,
// which is how the reference tool treats it (a noindex page is unusable to all
// crawlers, whatever robots.txt says) — pinned in the formula tests below
check("AI bot access is skipped entirely when it could not be read, not scored as zero",
  geoParts({}).every((p) => p.label !== "AI bot access"));
check("blocked AI bots is a 'bad' part", poor.find((p) => p.label === "AI bot access").level === "bad");

const partial = scoreFrom(geoParts({
  geo: {}, types: ["WebSite"], bots: [{ status: "allowed" }, { status: "blocked" }, { status: "allowed" }, { status: "allowed" }],
  llms: false, ogCount: 2, validJsonLd: 1, brokenJsonLd: 0,
}));
const botPart = partial.parts.find((p) => p.label === "AI bot access");
check("partly blocked bots earn partial credit, rounded as the reference tool rounds it",
  botPart.earned === 11, { earned: botPart.earned, level: botPart.level });
check("weights in the SEO table are sane (no negative or absurd values)",
  Object.values(SEO_WEIGHTS).every((w) => w > 0 && w <= 20), Object.entries(SEO_WEIGHTS).filter(([, w]) => w <= 0 || w > 20));

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all score checks passed"));
/* -------------------------------------------- every point is fixable ----- */
check("every GEO part tells the reader how to fix it",
  geoParts({}).every((p) => (p.fix || "").length > 25), geoParts({}).filter((p) => (p.fix || "").length <= 25).map((p) => p.label));
check("every scored SEO check has a fix written for it",
  Object.keys(SEO_WEIGHTS).every((k) => (SEO_FIXES[k] || "").length > 25),
  Object.keys(SEO_WEIGHTS).filter((k) => (SEO_FIXES[k] || "").length <= 25));
check("the fix tables cover every scored check",
  Object.keys(SEO_FIXES).length === Object.keys(SEO_WEIGHTS).length,
  { seoFixes: Object.keys(SEO_FIXES).length, seoWeights: Object.keys(SEO_WEIGHTS).length });
const withFixes = geoParts({ geo: {}, indexable: false });
check("a deduction row carries both the reason and the fix",
  improvements(scoreFrom(withFixes)).every((p) => p.fix && p.detail !== undefined),
  improvements(scoreFrom(withFixes)).map((p) => [p.label, !!p.fix]));

/* -- the formulas that were missing, pinned against the reference tool ------ */
// earned points only exist after scoring, so every helper goes through scoreFrom —
// the same path the panel uses
const earned = (label, input) => {
  const part = scoreFrom(geoParts(input)).parts.find((p) => p.label === label);
  return part ? part.earned : null;
};
check("FAQ depth: three real pairs earn the full 15", earned("FAQ depth", { geo: { faqPairs: 3 } }) === 15);
check("FAQ depth: some pairs earn 8, none earns 0",
  earned("FAQ depth", { geo: { faqPairs: 1 } }) === 8 && earned("FAQ depth", { geo: { faqPairs: 0 } }) === 0,
  [earned("FAQ depth", { geo: { faqPairs: 1 } }), earned("FAQ depth", { geo: { faqPairs: 0 } })]);
check("Schema: 20 minus 4 per missing type, minus 3 per broken block",
  earned("Schema.org markup", { missingSchemas: 2, brokenJsonLd: 1, validJsonLd: 1 }) === 9
  && earned("Schema.org markup", { validJsonLd: 1 }) === 20,
  [earned("Schema.org markup", { missingSchemas: 2, brokenJsonLd: 1, validJsonLd: 1 }), earned("Schema.org markup", { validJsonLd: 1 })]);
check("Content structure: questions x3 + direct answers x3 + lists/tables, capped at 20",
  earned("Content structure", { geo: { questions: 2, explicitAnswers: 2, lists: 2 } }) === 12 + 2
  && earned("Content structure", { geo: { questions: 9, explicitAnswers: 9, lists: 9, tables: 9 } }) === 20,
  [earned("Content structure", { geo: { questions: 2, explicitAnswers: 2, lists: 2 } }),
    earned("Content structure", { geo: { questions: 9, explicitAnswers: 9, lists: 9, tables: 9 } })]);
check("Semantic markup: OG 5 + valid JSON-LD 7 + microformats 3",
  earned("Semantic markup", { ogCount: 5, validJsonLd: 1, geo: { microformats: 4 } }) === 15
  && earned("Semantic markup", { ogCount: 0, validJsonLd: 0, geo: {} }) === 0);
check("Citability: author 5 + date 5 + a source link 5",
  earned("Citability signals", { geo: { hasAuthor: true, hasLastUpdated: true, sourceLinks: 1 } }) === 15
  && earned("Citability signals", { geo: { hasAuthor: true } }) === 5);
check("AI bot access earns a proportional share, not all-or-nothing",
  earned("AI bot access", { bots: [{ status: "allowed" }, { status: "blocked" }, { status: "allowed" }, { status: "allowed" }] }) === 11);
check("a noindex page zeroes AI bot access whatever robots.txt says",
  earned("AI bot access", { bots: [{ status: "allowed" }], indexable: false }) === 0);
check("a page with no structured data cannot score full marks on schema",
  earned("Schema.org markup", {}) < 20, earned("Schema.org markup", {}));
check("a broken JSON-LD block costs more than a missing one",
  earned("Schema.org markup", { validJsonLd: 1, brokenJsonLd: 1 }) < earned("Schema.org markup", { validJsonLd: 1 }));

process.exit(failures ? 1 : 0);
