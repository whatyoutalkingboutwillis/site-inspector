/**
 * The two scores, and the arithmetic behind them.
 *
 * A score here is nothing but weighted checks: every part is a label, a weight
 * and a level, and the panel shows the parts that cost you points. Nothing is
 * fetched, nothing is inferred from a model, and no weight is hidden — if a
 * number moves, the reason is a row you can read.
 *
 *   ok   → full weight      warn → half weight      bad → nothing
 *   info → not scored at all (it is context, not a finding), and its weight is
 *          removed from the total so the ceiling stays 100.
 */

/** SEO-side checks, by "Section|Key" as the audit names them. */
export const SEO_WEIGHTS = {
  "SEO essentials|Title": 12,
  "SEO essentials|Meta description": 10,
  "SEO essentials|H1": 8,
  "SEO essentials|Heading order": 4,
  "SEO essentials|Canonical": 6,
  "SEO essentials|Robots": 8,
  "SEO essentials|Viewport": 4,
  "SEO essentials|Language": 3,
  "SEO essentials|HTTPS": 8,
  "SEO essentials|Mixed content": 6,
  "Content|Word count": 8,
  "Content|DOM nodes": 3,
  "Social|Open Graph": 6,
  "Social|Twitter card": 2,
  "Images|Missing alt": 6,
  "Images|No width/height": 3,
  "Images|Insecure images": 3,
  "Structured data|JSON-LD blocks": 6,
};
/** Every scored SEO check says what to do about it — keyed like SEO_WEIGHTS. */
export const SEO_FIXES = {
  "SEO essentials|Title": "Write a 50–60 character title with the service and the city: \u201cConcrete Cutting Miami \u2014 Wall Sawing & Core Drilling\u201d.",
  "SEO essentials|Meta description": "Write a 120–160 character description that names the service, the city and one reason to choose you \u2014 it is the sentence under the link in search results.",
  "SEO essentials|H1": "Use exactly one <h1> per page, and make it the thing the page is about; other headings drop to <h2>.",
  "SEO essentials|Heading order": "Do not skip levels \u2014 an <h3> under an <h1> should become an <h2>, or the outline reads as broken to crawlers.",
  "SEO essentials|Canonical": "Add <link rel=\"canonical\" href=\"{{this page's full URL}}\"> so duplicates consolidate instead of competing.",
  "SEO essentials|Robots": "Remove noindex from the robots meta tag \u2014 with it set, the page cannot appear in results at all.",
  "SEO essentials|Viewport": "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> \u2014 without it the page is unreadable on phones.",
  "SEO essentials|Language": "Add lang=\"en-US\" to the <html> tag so search engines know the page's language.",
  "SEO essentials|HTTPS": "Serve the site over https \u2014 an http page is marked \u201cNot secure\u201d in the browser and ranks worse.",
  "SEO essentials|Mixed content": "Load every image and script over https:// \u2014 an http asset on an https page is blocked or flagged.",
  "Content|Word count": "Add the service's own copy: what you cut, the equipment, the limits, the areas you cover. Aim for 300+ words of real text.",
  "Content|DOM nodes": "The page carries a lot of markup \u2014 removing unused scripts and widget markup makes it faster to render.",
  "Social|Open Graph": "Add og:title, og:description and og:image \u2014 they decide how the page looks when it is shared on Facebook, LinkedIn or WhatsApp.",
  "Social|Twitter card": "Add <meta name=\"twitter:card\" content=\"summary_large_image\"> plus a twitter:image.",
  "Images|Missing alt": "Give every image an alt attribute describing what it shows \u2014 it feeds image search and screen readers.",
  "Images|No width/height": "Set width and height on images so the page does not jump while loading (it also improves the layout score).",
  "Images|Insecure images": "Serve those images over https:// \u2014 the browser blocks http content on a secure page.",
  "Structured data|JSON-LD blocks": "Add a valid JSON-LD block describing the business (LocalBusiness: name, address, telephone) and what it offers.",
};
/** A check the panel adds later still counts for something, at this weight. */
const UNKNOWN_WEIGHT = 3;

const EARNED = { ok: 1, warn: 0.5, bad: 0, info: null };

export function band(score) {
  if (score === null) return "unknown";
  if (score >= 90) return "excellent";
  if (score >= 75) return "good";
  if (score >= 50) return "fair";
  return "poor";
}

/** parts → { score, band, parts, total } — score is 0-100, or null when nothing scored. */
export function scoreFrom(parts) {
  let earned = 0;
  let total = 0;
  const scored = [];
  for (const part of parts || []) {
    const fraction = part.fractionOverride !== undefined ? part.fractionOverride : EARNED[part.level];
    if (fraction === null || fraction === undefined) continue; // info / unset
    const weight = Number(part.weight) || 0;
    if (!weight) continue;
    earned += weight * fraction;
    total += weight;
    scored.push({ ...part, weight, earned: weight * fraction });
  }
  return {
    score: total ? Math.round((earned / total) * 100) : null,
    band: band(total ? Math.round((earned / total) * 100) : null),
    earned: Math.round(earned),
    total,
    parts: scored,
  };
}

/** The SEO half: straight from the audit's own rows. */
export function partsFromChecks(checks) {
  // the audit rows are { section, label, value, status } — the first version of
  // this read c.key/c.level, which do not exist, so every part was skipped and
  // the score came out as "—"
  return (checks || [])
    .filter((c) => c.section !== "GEO")
    .map((c) => {
      const name = c.label || c.key || "";
      return {
        label: `${c.section}: ${name}`,
        short: name,
        weight: SEO_WEIGHTS[`${c.section}|${name}`] ?? UNKNOWN_WEIGHT,
        level: c.status || c.level,
        detail: c.value,
        fix: SEO_FIXES[`${c.section}|${name}`] || "",
      };
    });
}

/**
 * The GEO half: what makes a page quotable by an AI answer, in six parts that
 * mirror the paid tools' categories — crawl access, schema, llms.txt, structure,
 * citability, semantic markup.
 */
/**
 * The GEO score, in the seven categories the commercial tools use — with their
 * weights — implemented on what this panel can actually read:
 *
 *   AI bot access 15 · llms.txt 10 · Schema.org 20 · FAQ depth 15 ·
 *   Citability 15 · Content structure 20 · Semantic markup 15
 *
 * Points are computed per category and handed to scoreFrom as a fraction, so
 * the total is normalised exactly as before. Anything unreadable (a redirected
 * robots.txt) is left unscored rather than counted against the page.
 */
export function geoParts(input = {}) {
  const {
    geo = {}, types = [], bots = null, llms = null, ogCount = 0,
    validJsonLd = 0, brokenJsonLd = 0, missingSchemas = 0, indexable,
  } = input;
  const typeStr = (types || []).join(" ").toLowerCase();
  const parts = [];
  const add = (label, max, points, detail, level, fix) => parts.push({
    label, short: label, weight: max, detail, fix,
    fractionOverride: Math.max(0, Math.min(1, points / max)),
    level: level || (points >= max ? "ok" : points > 0 ? "warn" : "bad"),
  });

  /* 1 — AI bot access (15): share of AI crawlers that may read the page. A page
     that is noindex is unusable to all of them, whatever robots.txt says. */
  if (bots && bots.length && indexable !== false) {
    const usable = bots.filter((b) => b.status !== "blocked").length;
    const blocked = bots.length - usable;
    add("AI bot access", 15, Math.round((usable / bots.length) * 15),
      `${usable} of ${bots.length} AI crawlers allowed${blocked ? `, ${blocked} blocked` : ""}`,
      blocked === 0 ? "ok" : usable === 0 ? "bad" : "warn",
      "The blocked crawlers are listed below — add a robots.txt group for each with `Allow: /` if you want AI assistants to read the site.");
  } else if (bots && bots.length && indexable === false) {
    add("AI bot access", 15, 0, "the page is noindex, so no AI crawler may use it",
      "bad", "Remove the noindex robots meta tag — AI crawlers honour it exactly like search engines do.");
  }

  /* 2 — llms.txt (10) */
  add("llms.txt", 10, llms ? 10 : 0, llms ? "published" : "not published (optional)",
    llms ? "ok" : "warn",
    "Publish /llms.txt: a short Markdown file listing the business and its key pages, the way robots.txt guides crawlers.");

  /* 3 — Schema.org (20): 20 minus 4 per missing expected type, minus 3 per block
     that does not parse. */
  // a page with no markup at all is missing everything: without this, an empty
  // page scored 20/20 on the schema category
  const missing = validJsonLd ? missingSchemas : Math.max(1, missingSchemas);
  const schemaPoints = Math.max(0, 20 - missing * 4 - brokenJsonLd * 3);
  add("Schema.org markup", 20, schemaPoints,
    `${validJsonLd} valid block(s)${brokenJsonLd ? `, ${brokenJsonLd} broken` : ""}`
      + `${missingSchemas ? `, ${missingSchemas} expected type(s) missing` : ""}`,
    null,
    "The Schema tab lists exactly which types this page type should carry, and names any block that fails to parse.");

  /* 4 — FAQ depth (15): three real question-and-answer pairs earn full marks. */
  const faqPairs = geo.faqPairs || 0;
  const hasFaqType = /faqpage/.test(typeStr);
  const faqPoints = faqPairs >= 3 ? 15 : (faqPairs > 0 || hasFaqType) ? 8 : 0;
  add("FAQ depth", 15, faqPoints,
    faqPairs ? `${faqPairs} question/answer pair(s)` : hasFaqType ? "FAQPage markup, but no readable pairs" : "no questions answered on the page",
    faqPairs >= 3 ? "ok" : faqPairs > 0 || hasFaqType ? "warn" : "bad",
    "Three or more real Q&A pairs is what gets a page quoted: phrase the heading as the question, answer it in the first sentence under it.");

  /* 5 — Citability (15): an author, a date, and a link to a primary source. */
  const citability = (geo.hasAuthor ? 5 : 0)
    + ((geo.hasLastUpdated || geo.hasDatesInSchema) ? 5 : 0)
    + ((geo.sourceLinks || 0) > 0 ? 5 : 0);
  add("Citability signals", 15, citability,
    `${geo.hasAuthor ? "author" : "no author"} · ${geo.hasLastUpdated || geo.hasDatesInSchema ? "dates" : "no dates"} · ${geo.sourceLinks || 0} outbound source link(s)`,
    null,
    "Name the author, show an updated date, and link to where the facts come from — the three things an AI answer needs before it will cite a page.");

  /* 6 — Content structure (20): question headings, an answer under each, and
     lists or tables. */
  const contentPoints = Math.min(20,
    (geo.questions || 0) * 3 + (geo.explicitAnswers || 0) * 3
    + Math.min(6, (geo.lists || 0) + (geo.tables || 0) * 2));
  add("Content structure", 20, contentPoints,
    `${geo.questions || 0} question heading(s) · ${geo.explicitAnswers || 0} with a direct answer · ${geo.lists || 0} list(s), ${geo.tables || 0} table(s)`,
    null,
    "Best format for AI: a question subheading, then the answer in the first paragraph — and turn specs or steps into a list or table.");

  /* 7 — Semantic markup (15): Open Graph, valid JSON-LD, microformats. */
  const semantic = (ogCount >= 3 ? 5 : ogCount ? 2 : 0) + (validJsonLd ? 7 : 0) + ((geo.microformats || 0) ? 3 : 0);
  add("Semantic markup", 15, semantic,
    `${ogCount}/5 OG tags · ${validJsonLd ? "valid JSON-LD" : "no JSON-LD"} · ${geo.microformats || 0} microformat node(s)`,
    null,
    "Add the og: tags, keep the JSON-LD parsing cleanly, and microformat classes (h-card, h-entry) still help older tools understand the page.");

  return parts;
}

/** The worst parts first — this is the "what to improve" list. */
export function improvements(result, limit = 4) {
  return (result.parts || [])
    .filter((p) => p.level === "warn" || p.level === "bad")
    .sort((a, b) => (b.weight * (1 - (b.earned / b.weight))) - (a.weight * (1 - (a.earned / a.weight))))
    .slice(0, limit);
}
