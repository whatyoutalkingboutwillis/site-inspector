/**
 * What a page's schema *should* contain, judged against what it already has.
 *
 * This is deliberately a checklist, not a score: each entry says what is there,
 * what is missing, and why it matters — with the page's own data as evidence
 * (its organisation card, the social profiles it links to, its headings). Rules
 * are local and explainable; nothing is fetched and nothing is guessed.
 *
 * Levels:
 *   todo → something is missing that costs the site visibility
 *   tip  → worth adding, but the page is fine without it
 *   ok   → present and complete enough to say so out loud
 */

const hasType = (types, name) => (types || []).some((t) => String(t).toLowerCase() === String(name).toLowerCase());
const isBusinessCard = (card) => /(business|organization|store|contractor|service|shop|restaurant|localbusiness)/i
  .test((card.types || []).join(" "));

/** A minimal, correct starting point — copy-paste-able, with their real values. */
function localBusinessSnippet(card, url) {
  const name = (card && card.name) || "Your business name";
  return [
    '{"@context":"https://schema.org","@type":"LocalBusiness",',
    `"name":"${name}","url":"${url || "https://example.com/"}",`,
    '"telephone":"+1-000-000-0000",',
    '"address":{"@type":"PostalAddress","streetAddress":"…","addressLocality":"…",',
    '"addressRegion":"FL","postalCode":"…","addressCountry":"US"}}',
  ].join("");
}

/** Trades → the most specific schema.org type available, which beats "LocalBusiness". */
const TRADE_TYPES = [
  [/concrete|cutting|sawing|masonry|paving/i, "GeneralContractor (or HomeAndConstructionBusiness)"],
  [/roof/i, "RoofingContractor"],
  [/plumb/i, "Plumber"],
  [/electric/i, "Electrician"],
  [/hvac|air condition|heating/i, "HVACBusiness"],
  [/clean/i, "HousePainter or a ProfessionalService"],
  [/paint/i, "HousePainter"],
  [/landscap|lawn|garden/i, "LandscapingBusiness"],
  [/moving|hauling/i, "MovingCompany"],
  [/restaurant|cafe|catering/i, "Restaurant"],
  [/law|attorney/i, "LegalService"],
  [/dentist|clinic|medical/i, "MedicalBusiness"],
];

export function schemaTips(input) {
  // a default parameter only covers `undefined` — null reached the body and threw
  const {
    types = [], cards = [], sameAs = [], socialLinks = [], headings = [], url = "",
    hasFaqPage = false, hasBreadcrumb = false, hasArticle = false,
    title = "", phone = "", address = "",
  } = input || {};

  // derive the type-based flags from `types` when the caller did not supply them —
  // a test proved relying on the caller to pass them is a footgun
  const typeList = (types || []).join(" ");
  const faqPresent = hasFaqPage || /faqpage/i.test(typeList);
  const crumbsPresent = hasBreadcrumb || /breadcrumblist/i.test(typeList);
  const articlePresent = hasArticle || /article|blogposting|newsarticle/i.test(typeList);

  const tips = [];
  const businessCards = (cards || []).filter(isBusinessCard);
  const hasBizEntity = businessCards.length > 0 || hasType(types, "LocalBusiness") || hasType(types, "Organization");
  const primary = businessCards[0] || cards[0] || null;

  // A business page does not always say it is one: novaconcretecutting.com ships
  // a bare WebSite entity, a phone number and Facebook/Instagram links. Requiring
  // an existing business entity meant the most important advice never fired.
  // "Home | Nova Concrete Cutting" → the business name is the LONGEST segment,
  // not the first one (which is usually a nav word)
  const pageName = String(title || "").split(/[|–—]| - /).map((s) => s.trim()).filter(Boolean)
    .sort((a, b) => b.length - a.length)[0]?.slice(0, 60) || "";
  const reachable = (String(phone || "").replace(/\D/g, "").length >= 7) || !!address
    || (socialLinks || []).length > 0;
  // judge the page name AND the URL together: a real title is "Home | Nova
  // Concrete Cutting", so testing the first segment alone looked at the word
  // "Home" and the `|| url` fallback never ran.
  const businessWords = /(concrete|construction|cutting|sawing|contract|roof|plumb|electric|hvac|clean|paint|landscap|moving|law|dental|clinic|restaurant|services?|llc|inc\.?|corp)/i;
  const businessyName = businessWords.test(`${pageName} ${url}`);
  const looksLikeBusiness = hasBizEntity || (reachable && businessyName);
  const tradeType = (TRADE_TYPES.find(([re]) => re.test(`${pageName} ${url}`)) || [])[1] || "LocalBusiness";
  const onSubpage = (() => {
    try {
      const p = new URL(url, "https://example.invalid").pathname;
      return p.replace(/\/+$/, "") !== "" && !/^\/(index\.\w+)?$/.test(p);
    } catch (e) {
      return false;
    }
  })();
  const questionHeadings = (headings || []).filter((h) => /\?\s*$/.test(String((h && h.text) || "")));

  /* ------------------------------------------------- the one that matters */
  if (!types.length) {
    tips.push({
      level: "todo",
      title: "No structured data at all",
      detail: "Search engines are guessing what this page is about. Start with one block describing the business — "
        + localBusinessSnippet(primary, url),
    });
  } else if (looksLikeBusiness && !hasBizEntity) {
    tips.push({
      level: "todo",
      title: `This is a local business page, but no entity says so — it only declares ${types.join(", ") || "nothing"}`,
      detail: `LocalBusiness (here: ${tradeType}) is what Google's local results, maps and AI answers read for `
        + "name, address and phone. Everything you already publish on the page has to be repeated in the markup: "
        + localBusinessSnippet(primary || { name: pageName }, url),
    });
  }

  /* ---------------------------------------------------- the required bits */
  if (primary) {
    const missing = [];
    if (!primary.address) missing.push("a postal address (PostalAddress)");
    if (!primary.phone) missing.push("a telephone number");
    if (!primary.url) missing.push("a url");
    if (missing.length) {
      tips.push({
        level: "todo",
        title: `Your organisation entry is missing ${missing.length === 1 ? missing[0] : missing.join(", ")}`,
        detail: "Google's local results read these fields directly from the markup — without them the entry "
          + "carries less weight than the text on the page already does.",
      });
    } else {
      tips.push({
        level: "ok",
        title: "Your organisation entry is complete",
        detail: "Name, postal address, phone and URL are all present — that is the block search engines use "
          + "most for local results.",
      });
    }
  }

  /* ------------------------------------------------------- sameAs / social */
  const linkedHosts = (socialLinks || []).map((l) => {
    try { return new URL(l.href, "https://example.invalid").hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }).filter(Boolean);
  const sameAsHosts = (sameAs || []).map((u) => {
    try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }).filter(Boolean);
  const unlisted = [...new Set(linkedHosts)].filter((h) => !sameAsHosts.some((s) => s.includes(h) || h.includes(s)));
  if (unlisted.length) {
    tips.push({
      level: "tip",
      title: `You link to ${unlisted.slice(0, 3).join(", ")} but your schema does not mention ${unlisted.length === 1 ? "it" : "them"}`,
      detail: "Adding those profile URLs to `sameAs` tells search engines the profiles and the site are the same "
        + "business — it is how a Knowledge Panel gets its social links.",
    });
  } else if (sameAsHosts.length) {
    tips.push({ level: "ok", title: "Social profiles are declared in sameAs", detail: `${sameAsHosts.length} profile(s) linked to the business entity.` });
  }

  /* ------------------------------------------------------------ breadcrumbs */
  if (onSubpage && !crumbsPresent) {
    tips.push({
      level: "tip",
      title: "No BreadcrumbList on an inner page",
      detail: "A breadcrumb trail in the schema is what lets search results show Home › Services › This page "
        + "instead of a bare URL.",
    });
  }

  /* ------------------------------------------------------------------- FAQ */
  if (!faqPresent && questionHeadings.length >= 2) {
    tips.push({
      level: "tip",
      title: `${questionHeadings.length} questions on the page, no FAQPage markup`,
      detail: "The questions and answers are already written here — wrapping them in FAQPage is the cheapest "
        + "rich result a business site can earn.",
    });
  }
  if (faqPresent) {
    tips.push({ level: "ok", title: "FAQPage is present", detail: "Questions on this page can appear directly in search results." });
  }

  /* --------------------------------------------------- articles and services */
  if (new RegExp("/(blog|news|article|post|insights)/", "i").test(url) && !articlePresent) {
    tips.push({
      level: "tip",
      title: "This looks like an article without Article markup",
      detail: "BlogPosting/Article with author and datePublished is what makes an article eligible for "
        + "Top Stories and rich results.",
    });
  }
  if (looksLikeBusiness) {
    // A one-page business site is rarely one entity: each type below earns
    // something different, so they are listed together rather than one by one.
    const missing = [];
    if (!hasBizEntity) missing.push("LocalBusiness");
    if (!hasType(types, "Service") && !hasType(types, "Product")) missing.push("Service — one per offering");
    if (!faqPresent && questionHeadings.length >= 2) missing.push("FAQPage");
    if (onSubpage && !crumbsPresent) missing.push("BreadcrumbList");
    if (!/review|aggregaterating/i.test(types.join(" "))) missing.push("Review / AggregateRating if you show reviews");
    if (missing.length) {
      tips.push({
        level: hasBizEntity ? "tip" : "todo",
        title: `A local business needs more than one entity — still missing: ${missing.slice(0, 3).join(", ")
          }${missing.length > 3 ? ` (+${missing.length - 3} more)` : ""}`,
        detail: `Suggested set for a site like this: LocalBusiness (${tradeType}) with name, address, telephone and `
          + "sameAs · WebSite with a SearchAction · Service per offering · FAQPage for the questions you already "
          + "answer · Review or AggregateRating if you display reviews — each one is a different rich result.",
      });
    }
  }

  const order = { todo: 0, tip: 1, ok: 2 };
  return tips.sort((a, b) => order[a.level] - order[b.level]).slice(0, 8);
}
