/**
 * Generative Engine Optimisation, checked locally.
 *
 * "GEO" means: will an AI assistant quote this site? Nothing here talks to a
 * model — every signal is read from the page's own markup and from robots.txt,
 * because that is what the crawlers behind those assistants actually obey.
 *
 * The single most consequential check is the last one: a robots.txt that
 * disallows everything (or a group meant for one bot that catches the others)
 * silently removes the site from AI answers, and it is invisible from the page.
 */

/** Crawlers that feed AI assistants, and what blocking each one costs. */
export const AI_BOTS = [
  { name: "GPTBot", vendor: "OpenAI — training and answers", id: "gptbot" },
  { name: "OAI-SearchBot", vendor: "ChatGPT search results", id: "oai-searchbot" },
  { name: "ChatGPT-User", vendor: "ChatGPT browsing a page on request", id: "chatgpt-user" },
  { name: "ClaudeBot", vendor: "Anthropic (Claude)", id: "claudebot" },
  { name: "anthropic-ai", vendor: "Anthropic (legacy agent)", id: "anthropic-ai" },
  { name: "PerplexityBot", vendor: "Perplexity", id: "perplexitybot" },
  { name: "Google-Extended", vendor: "Gemini and AI Overviews", id: "google-extended" },
  { name: "Applebot-Extended", vendor: "Apple Intelligence", id: "applebot-extended" },
  { name: "meta-externalagent", vendor: "Meta AI", id: "meta-externalagent" },
  { name: "Bytespider", vendor: "ByteDance / TikTok", id: "bytespider" },
  { name: "CCBot", vendor: "Common Crawl — feeds many models", id: "ccbot" },
];

/** robots.txt → groups of agents and the rules that follow them. */
export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      // consecutive user-agent lines share one rule block
      if (!current || current.rules.length) {
        current = { agents: [], rules: [], disallowAll: false };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if (field === "sitemap") {
      sitemaps.push(value);
      continue;
    }
    if (!current) continue;
    if (field === "allow" || field === "disallow") {
      current.rules.push({ allow: field === "allow", path: value });
      if (field === "disallow" && (value === "/" || value === "/*")) current.disallowAll = true;
    }
  }
  return { groups, sitemaps };
}

/** Is this bot's access blocked, allowed on purpose, or simply not mentioned? */
export function botAccess(robotsText, botName) {
  const name = String(botName || "").toLowerCase();
  const { groups } = parseRobots(robotsText);
  const exact = groups.find((g) => g.agents.includes(name));
  const star = groups.find((g) => g.agents.includes("*"));
  if (exact) {
    // an explicit group is the site's decision, and an Allow: / overrides it
    const allowed = exact.rules.some((r) => r.allow && (r.path === "/" || r.path === ""));
    if (allowed) return { status: "allowed", why: "allowed explicitly in its own robots.txt group" };
    return exact.disallowAll
      ? { status: "blocked", why: "blocked by its own User-agent group" }
      : { status: "allowed", why: "has its own group with no full-site block" };
  }
  if (star) {
    return star.disallowAll
      ? { status: "blocked", why: 'caught by the "User-agent: *" block' }
      : { status: "allowed", why: 'follows the "User-agent: *" group, which does not block it' };
  }
  return { status: "unmentioned", why: "robots.txt does not mention it — crawlers treat that as allowed" };
}

/** Does robots.txt disallow this path for the wildcard agent?
 *  Standard rule order: the longest matching Allow/Disallow wins, and `*` / `$`
 *  are wildcards. Anything not mentioned is allowed. */
export function robotsDisallows(robotsText, path) {
  const { groups } = parseRobots(robotsText);
  // only the wildcard group answers this question: a rule written for one bot
  // says nothing about what a general crawler may do
  const group = groups.find((g) => g.agents.includes("*"));
  if (!group) return false;
  const target = String(path || "/") || "/";
  const matchLen = (rule) => {
    const raw = String(rule || "");
    if (raw === "" ) return -1;
    if (raw === "/") return 0;                       // "Disallow: /" matches everything
    const anchored = raw.endsWith("$");
    const body = raw.replace(/\$$/, "")
      .replace(/[.+^${}()|[\]\\?]/g, "\\$&")     // escape regex metacharacters
      .replace(/\*/g, ".*");                           // robots.txt wildcard
    let re;
    try { re = new RegExp("^" + body + (anchored ? "$" : "")); } catch (e) { return -1; }
    const m = re.exec(target);
    return m ? m[0].length : -1;
  };
  let decision = null;
  let best = -1;
  for (const rule of group.rules) {
    const len = matchLen(rule.path);
    if (len < 0) continue;
    const wins = len > best || (len === best && rule.allow);   // Allow wins ties
    if (wins) { best = len; decision = rule.allow; }
  }
  return decision === false;
}

/** Every AI crawler with its verdict, for the panel to render in one pass. */
export function aiBotReport(robotsText) {
  return AI_BOTS.map((bot) => ({ ...bot, ...botAccess(robotsText, bot.name) }));
}
