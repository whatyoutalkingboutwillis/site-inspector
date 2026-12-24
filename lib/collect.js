import { api } from "../lib/browser-api.js";
/**
 * Page collector — this function is serialised and injected into the active
 * tab by panel.js (api.scripting.executeScript). It reads the DOM only:
 * no network, no api.* APIs, no page-script execution. Everything it
 * returns is plain JSON-serialisable data.
 *
 * It must stay self-contained: chrome serialises the function source, so it
 * can only use its own arguments and page globals (document/window/location).
 */

function collectPageData(fingerprints) {
  const doc = document;
  const out = {
    ok: true,
    url: location.href,
    title: doc.title || "",
    collectedAt: Date.now(),
  };

  const q = (sel, root) => (root || doc).querySelector(sel);
  const qa = (sel, root) => Array.from((root || doc).querySelectorAll(sel));

  // ---------------------------------------------------------------- meta
  const metaMap = {};
  for (const m of qa("meta")) {
    const key = (m.getAttribute("name") || m.getAttribute("property") || "").toLowerCase();
    const val = m.getAttribute("content");
    if (key && val && !(key in metaMap)) metaMap[key] = val;
  }
  const get = (k) => metaMap[k.toLowerCase()] || "";
  out.meta = {
    description: get("description"),
    robots: get("robots"),
    viewport: get("viewport"),
    charset: doc.characterSet || "",
    lang: doc.documentElement ? doc.documentElement.getAttribute("lang") || "" : "",
    canonical: (q('link[rel="canonical"]') || {}).href || "",
    generator: get("generator"),
  };
  out.og = {
    title: get("og:title"),
    description: get("og:description"),
    image: get("og:image"),
    type: get("og:type"),
    url: get("og:url"),
  };
  out.twitter = {
    card: get("twitter:card"),
    title: get("twitter:title"),
    description: get("twitter:description"),
    image: get("twitter:image"),
  };
  out.hreflang = qa('link[rel="alternate"][hreflang]')
    .slice(0, 25)
    .map((l) => ({ lang: l.getAttribute("hreflang") || "", href: l.href || "" }));

  // ------------------------------------------------------------ headings
  out.headings = [];
  for (const h of qa("h1, h2, h3, h4, h5, h6")) {
    out.headings.push({
      level: Number(h.tagName.charAt(1)),
      text: (h.textContent || "").trim().replace(/\s+/g, " ").slice(0, 140),
    });
    if (out.headings.length >= 200) break;
  }

  // -------------------------------------------------------------- images
  const imgs = qa("img");
  const imgList = [];
  let missingAlt = 0;
  let lazy = 0;
  let noDims = 0;
  let pixels = 0;
  let insecure = 0;
  // Counters are useless without the culprits: every countable check also
  // records WHICH elements it is talking about, with the element's index in
  // document.images so the panel can point at it on the page.
  const offenders = { missingAlt: [], noDimensions: [], insecure: [], trackingPixels: [] };
  const nameOf = (src, i) => {
    if (!src || src.indexOf("data:") === 0) return `(inline image #${i + 1})`;
    try { return decodeURIComponent(src.split("?")[0].split("/").pop() || src); } catch (e) { return src; }
  };
  // Real byte sizes and formats: resource timing already has what the browser
  // downloaded, so no extra request is needed and nothing leaves the machine.
  const resourceSizes = new Map();
  try {
    for (const entry of performance.getEntriesByType("resource")) {
      const key = String(entry.name).split("?")[0];
      const bytes = Math.round(entry.transferSize || entry.encodedBodySize || 0);
      if (bytes && !resourceSizes.has(key)) resourceSizes.set(key, bytes);
    }
  } catch (e) { /* older engines simply have no sizes */ }
  const formatOf = (src) => {
    const m = String(src).split("?")[0].match(/\.(webp|avif|jpe?g|png|gif|svg|bmp|ico)$/i);
    if (m) return m[1].toLowerCase().replace("jpeg", "jpg");
    if (/^data:image\/(\w+)/.test(String(src))) return RegExp.$1;
    return "";
  };

  for (let i = 0; i < imgs.length; i += 1) {
    const img = imgs[i];
    const src = img.currentSrc || img.src || "";
    const noAlt = !img.hasAttribute("alt");
    const noDim = !img.hasAttribute("width") && !img.hasAttribute("height");
    const isPixel = img.naturalWidth > 0 && img.naturalWidth <= 2 && img.naturalHeight <= 2;
    const insecureSrc = location.protocol === "https:" && src.indexOf("http://") === 0;
    if (noAlt) missingAlt += 1;
    if ((img.getAttribute("loading") || "").toLowerCase() === "lazy") lazy += 1;
    if (noDim) noDims += 1;
    if (isPixel) pixels += 1;
    if (insecureSrc) insecure += 1;
    const short = { index: i, src: src.slice(0, 400), name: nameOf(src, i), display: isPixel };
    if (noAlt && offenders.missingAlt.length < 60) offenders.missingAlt.push(short);
    if (noDim && offenders.noDimensions.length < 60) offenders.noDimensions.push(short);
    if (isPixel && offenders.trackingPixels.length < 60) offenders.trackingPixels.push(short);
    if (insecureSrc && offenders.insecure.length < 60) offenders.insecure.push(short);
    if (imgList.length < 300 && src && src.indexOf("data:") !== 0) {
      imgList.push({
        src,
        alt: img.getAttribute("alt"),
        w: img.naturalWidth || 0,
        h: img.naturalHeight || 0,
        loading: (img.getAttribute("loading") || "").toLowerCase(),
        pixel: isPixel,
        format: formatOf(src),
        bytes: resourceSizes.get(String(src).split("?")[0]) || 0,
        index: i,
      });
    }
  }
  out.images = {
    total: imgs.length,
    missingAlt,
    lazy,
    noDimensions: noDims,
    trackingPixels: pixels,
    insecure,
    list: imgList,
    offenders,
  };

  // --------------------------------------------------------------- videos
  // Three different animals, and they must not be confused:
  //   file   — <video src>/<source src> pointing at an mp4/webm: downloadable
  //   stream — .m3u8/.mpd playlists, and players fed by Media Source Extensions
  //            (YouTube, Vimeo embeds): there is no file URL to download at all
  //   embed  — a third-party iframe; the video never touches this origin
  const abs = (u) => { try { return new URL(u, location.href).href; } catch (e) { return u; } };
  const resourceBytes = (u) => {
    try {
      const entry = performance.getEntriesByType("resource").find((r) => r.name === u);
      return entry && entry.transferSize ? entry.transferSize : 0;
    } catch (e) {
      return 0;
    }
  };
  const videoList = [];
  const pushVideo = (item) => {
    const key = item.kind + "|" + (item.src || "");
    if (videoList.some((v) => v.kind + "|" + v.src === key)) return;
    videoList.push(item);
  };
  const classify = (s) => (/\.(m3u8|mpd)(\?|#|$)/i.test(s) ? "stream" : "file");
  qa("video").forEach((v, i) => {
    const poster = v.getAttribute("poster") ? abs(v.getAttribute("poster")) : "";
    const w = v.videoWidth || Number(v.getAttribute("width")) || 0;
    const h = v.videoHeight || Number(v.getAttribute("height")) || 0;
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : 0;
    const captions = [...v.querySelectorAll("track")].some((t) => /captions|subtitles/i.test(t.getAttribute("kind") || ""));
    const common = { poster, w, h, duration, captions, autoplay: !!v.autoplay, muted: !!v.muted,
      loop: !!v.loop, controls: !!v.controls, index: i, fromSchema: false };
    const sources = [...v.querySelectorAll("source")].map((s) => s.getAttribute("src") || "").filter(Boolean);
    const direct = v.getAttribute("src") || "";
    const all = sources.length ? sources : (direct ? [direct] : []);
    if (!all.length) {
      // a <video> with no src at all is fed by script (MSE) — no file to fetch
      pushVideo({ ...common, src: "", kind: "stream", bytes: 0 });
      return;
    }
    for (const s of all) {
      const url = abs(s);
      pushVideo({ ...common, src: url, kind: classify(url), bytes: resourceBytes(url) });
    }
  });
  qa("audio").forEach((a, i) => {
    const direct = a.getAttribute("src") || "";
    const source = [...a.querySelectorAll("source")].map((s) => s.getAttribute("src") || "").filter(Boolean)[0] || direct;
    if (!source) return;
    const url = abs(source);
    pushVideo({ src: url, kind: classify(url), poster: "", w: 0, h: 0, duration: 0, captions: false,
      autoplay: !!a.autoplay, muted: !!a.muted, loop: !!a.loop, controls: !!a.controls,
      index: i, audio: true, bytes: resourceBytes(url), fromSchema: false });
  });
  qa("iframe[src]").forEach((f) => {
    const src = abs(f.getAttribute("src") || "");
    if (!/(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|player\.twitch\.tv|wistia\.)/i.test(src)) return;
    pushVideo({ src, kind: "embed", poster: "", w: Number(f.getAttribute("width")) || 0, h: Number(f.getAttribute("height")) || 0,
      duration: 0, captions: false, autoplay: /autoplay=1/i.test(src), muted: false, loop: false,
      controls: true, index: -1, bytes: 0, fromSchema: false });
  });
  // a video can also be declared only in structured data (contentUrl / embedUrl)
  const rawForVideos = doc.documentElement ? doc.documentElement.outerHTML : "";
  for (const m of rawForVideos.matchAll(/"(?:contentUrl|embedUrl)"\s*:\s*"([^"]+)"/g)) {
    const url = abs(m[1]);
    if (/\.(mp4|webm|ogv|mov|m4v)(\?|#|$)/i.test(url)) {
      pushVideo({ src: url, kind: "file", poster: "", w: 0, h: 0, duration: 0, captions: false,
        autoplay: false, muted: false, loop: false, controls: true, index: -1, bytes: resourceBytes(url), fromSchema: true });
    } else if (/(youtube|youtu\.be|vimeo)/i.test(url)) {
      pushVideo({ src: url, kind: "embed", poster: "", w: 0, h: 0, duration: 0, captions: false,
        autoplay: false, muted: false, loop: false, controls: true, index: -1, bytes: 0, fromSchema: true });
    }
  }
  out.videos = {
    total: videoList.length,
    files: videoList.filter((v) => v.kind === "file").length,
    streams: videoList.filter((v) => v.kind === "stream").length,
    embeds: videoList.filter((v) => v.kind === "embed").length,
    hasVideoObject: /"VideoObject"/i.test(rawForVideos),
    list: videoList.slice(0, 40),
  };

  // --------------------------------------------------------------- links
  const anchors = qa("a[href]");
  let internal = 0;
  let external = 0;
  let nofollow = 0;
  let nonNav = 0;
  const externalSample = [];
  for (const a of anchors) {
    const href = a.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#" || /^(javascript|mailto|tel):/i.test(href)) {
      nonNav += 1;
      continue;
    }
    let abs;
    try {
      abs = new URL(href, location.href);
    } catch (e) {
      nonNav += 1;
      continue;
    }
    if (abs.origin === location.origin) {
      internal += 1;
    } else {
      external += 1;
      if (externalSample.length < 10) externalSample.push(abs.href);
    }
    if ((a.getAttribute("rel") || "").toLowerCase().indexOf("nofollow") !== -1) nofollow += 1;
  }
  out.links = { total: anchors.length, internal, external, nofollow, nonNav, externalSample };

  // ---------------------------------------------------------------- text
  const bodyText = ((doc.body && doc.body.innerText) || "").replace(/\s+/g, " ").trim();
  out.text = {
    wordCount: bodyText ? bodyText.split(" ").length : 0,
    domNodes: doc.getElementsByTagName("*").length,
  };

  // ------------------------------------------------------- structured data
  const jsonLd = [];
  for (const s of qa('script[type="application/ld+json"]')) {
    const raw = (s.textContent || "").trim();
    if (!raw) continue;
    const entry = { size: raw.length, valid: false, error: "", types: [], json: raw.slice(0, 20000) };
    try {
      const parsed = JSON.parse(raw);
      entry.valid = true;
      const nodes = Array.isArray(parsed) ? parsed : (parsed["@graph"] || [parsed]);
      const names = [];
      for (const n of Array.isArray(nodes) ? nodes : [parsed]) {
        const t = n && n["@type"];
        if (Array.isArray(t)) names.push(...t.map(String));
        else if (t) names.push(String(t));
      }
      entry.types = Array.from(new Set(names)).slice(0, 12);
    } catch (e) {
      entry.error = String(e && e.message ? e.message : e).slice(0, 200);
    }
    jsonLd.push(entry);
    if (jsonLd.length >= 40) break;
  }
  out.structured = { jsonLd, microdataItems: qa("[itemscope]").length };

  // -------------------------------------------------------------- contacts
  // What the page itself publishes about the people behind it. Registries
  // redact registrant details, so the site's own markup is usually the only
  // honest source for a phone number or an address — read locally, nothing sent.
  const phones = [];
  const mailto = [];
  const cfemail = [];
  const internalHrefs = [];
  const push = (list, value, cap = 60) => {
    const v = String(value || "").trim();
    if (v && list.indexOf(v) === -1 && list.length < cap) list.push(v);
  };
  // Footer and navigation links come FIRST and survive the cap: the terms,
  // privacy and legal pages that print an owner's address are linked from
  // there, never from the body, and a link-heavy page would push them out.
  const navigational = qa("footer a[href], nav a[href], header a[href], [class*='footer' i] a[href], [class*='menu' i] a[href]");
  for (const a of navigational) {
    const href = a.getAttribute("href") || "";
    if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    try {
      if (new URL(a.href, doc.baseURI).origin === location.origin) push(internalHrefs, href, 150);
    } catch (e) { /* skip */ }
  }
  for (const a of anchors) {
    const href = a.getAttribute("href") || "";
    if (/^mailto:/i.test(href)) push(mailto, href);
    else if (/^tel:/i.test(href)) {
      try { push(phones, decodeURIComponent(href.slice(4).split("?")[0])); } catch (e) { push(phones, href.slice(4).split("?")[0]); }
    } else if (href && !/^(#|javascript:)/i.test(href)) {
      try { if (new URL(a.href, doc.baseURI).origin === location.origin) push(internalHrefs, href, 150); } catch (e) { /* skip */ }
    }
  }
  for (const el of qa("[data-cfemail]")) push(cfemail, el.getAttribute("data-cfemail"));

  // ---------------------------------------------------- social profiles
  // Raw material only: lib/social.js classifies these (pure, unit-tested).
  const socialLinks = [];
  for (const a of anchors) {
    const href = a.getAttribute("href") || "";
    if (!/^(https?:)?\/\//i.test(href)) continue;
    if (socialLinks.length >= 300) break;
    socialLinks.push({ href, text: (a.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60) });
  }
  const sameAs = [];
  // read from the ORIGINAL markup, not the lowercased copy: profile paths are
  // case-sensitive on several platforms
  const rawHtml = doc.documentElement ? doc.documentElement.outerHTML.slice(0, 3000000) : "";
  for (const m of rawHtml.matchAll(/"sameAs"\s*:\s*(\[[^\]]*\]|"[^"]*")/g)) {
    for (const u of m[1].matchAll(/"(https?:\/\/[^"]+)"/g)) if (sameAs.length < 40) sameAs.push(u[1]);
  }
  out.socialLinks = socialLinks;
  out.sameAs = sameAs;

  const CONTACT_TYPES = new Set([
    "Organization", "LocalBusiness", "Corporation", "Store", "NGO", "Person",
    "ProfessionalService", "HomeAndConstructionBusiness", "GeneralContractor",
    "RoofingContractor", "Plumber", "Electrician", "HVACBusiness", "MovingCompany",
    "EducationalOrganization", "GovernmentOrganization",
  ]);
  const cards = [];
  const people = [];
  const addPerson = (value, role) => {
    if (!value) return;
    if (typeof value === "string") {
      const name = value.trim();
      if (name && name.length < 60) people.push({ name, role: role || "", source: "structured data" });
      return;
    }
    if (typeof value !== "object" || Array.isArray(value)) return;
    const name = String(value.name || value.alternateName || "").trim();
    if (!name) return;
    people.push({
      name,
      role: String(value.jobTitle || value.roleName || role || "").trim(),
      source: "structured data",
    });
  };
  const PERSON_PROPS = [["founder", "founder"], ["employee", "employee"], ["owner", "owner"],
    ["author", "author"], ["member", "member"], ["creator", "creator"]];
  const visit = (node) => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node["@graph"])) node["@graph"].forEach(visit);
    const t = node["@type"];
    const types = Array.isArray(t) ? t.map(String) : t ? [String(t)] : [];
    if (types.includes("Person") && node.name) {
      if (people.length < 20) addPerson(node, node.jobTitle);
    }
    for (const [prop, role] of PERSON_PROPS) {
      const value = node[prop];
      if (!value || people.length >= 20) continue;
      for (const entry of (Array.isArray(value) ? value : [value])) addPerson(entry, role);
    }
    if (types.some((x) => CONTACT_TYPES.has(x)) && (node.name || node.email || node.telephone)) {
      const adr = node.address && typeof node.address === "object" && !Array.isArray(node.address) ? node.address : null;
      const email = String(node.email || "").replace(/^mailto:/i, "").trim();
      const phone = String(node.telephone || "").trim();
      cards.push({
        types: types.slice(0, 3),
        name: String(node.legalName || node.name || "").trim(),
        email,
        phone,
        address: adr
          ? [
            adr.streetAddress,
            adr.addressLocality,
            [adr.addressRegion, adr.postalCode].filter(Boolean).join(" "),
            adr.addressCountry,
          ].filter(Boolean).join(", ")
          : "",
        url: typeof node.url === "string" ? node.url : "",
      });
      if (phone) push(phones, phone);
    }
  };
  for (const s of qa('script[type="application/ld+json"]')) {
    try { visit(JSON.parse((s.textContent || "").trim())); } catch (e) { /* the schema pane reports it */ }
  }
  // Emails are parsed in the panel, not here: an injected function cannot import
  // modules, and the panel shares its parser with the unit tests. These are the
  // raw ingredients: addresses linked, obfuscated, printed as text, or in schema.
  out.contacts = {
    mailto: mailto.slice(0, 12),
    cfemail: cfemail.slice(0, 12),
    // head AND tail: an address printed in the footer lives at the END of the
    // text, and a 30 KB head-only sample dropped it on long pages
    textSample: bodyText.length > 40000
      ? bodyText.slice(0, 20000) + "\n" + bodyText.slice(-20000)
      : bodyText,
    phones: phones.slice(0, 8),
    people: people.slice(0, 20),
    cards: cards.slice(0, 4),
    links: internalHrefs.slice(0, 150),
  };

  // ------------------------------------------------------------ GEO signals
  // What an AI assistant can lift out of this page: questions with answers
  // under them, lists and tables, figures, quotes, short paragraphs. All read
  // from the DOM — no model is called, nothing is sent.
  const paragraphs = qa("p")
    .map((p) => (p.textContent || "").trim().replace(/\s+/g, " "))
    .filter((t) => t.length > 40);
  const wordsOf = (t) => t.split(/\s+/).filter(Boolean).length;
  const numericFacts = (bodyText.match(/\b\d[\d.,]*\s?(?:%|percent|years?|months?|days?|hours?|minutes?|sq\.?\s?ft|square feet|miles?|km|USD|dollars?)\b/gi) || []).length;
  const rawJsonLd = (doc.documentElement ? doc.documentElement.outerHTML : "");
  // ---- answer-first signals (the four the paid GEO tools score and this panel
  // did not): Q&A pairs, an answer directly under a question heading, outbound
  // links to primary sources, and microformats.
  const mainText = (el) => ((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  const questionHead = (el) => /^h[1-6]$/i.test(el.tagName || "") && /\?\s*$/.test(mainText(el));
  const headingEls = qa("h1, h2, h3, h4, h5, h6");
  let explicitAnswers = 0;
  let faqPairs = 0;
  for (const h of headingEls) {
    if (!questionHead(h)) continue;
    // the answer is whatever comes before the next heading of any level
    let node = h.nextElementSibling;
    let words = 0;
    while (node && !/^h[1-6]$/i.test(node.tagName || "")) {
      if (/^(p|div|section|ul|ol|table)$/i.test(node.tagName || "")) words += mainText(node).split(/\s+/).filter(Boolean).length;
      if (words > 0 && words <= 120) break;   // an answer, not the rest of the page
      node = node.nextElementSibling;
    }
    if (words > 0) { explicitAnswers += 1; faqPairs += 1; }
  }
  // FAQPage markup often carries pairs that are not visible as headings
  const faqBlocks = (rawForVideos.match(/"@type"\s*:\s*"Question"/gi) || []).length;
  if (faqBlocks > faqPairs) faqPairs = faqBlocks;
  const host = (location && location.hostname) || "";
  const socialish = /(facebook|instagram|twitter|x\.com|youtube|linkedin|tiktok|pinterest|yelp|google\.com\/maps|wa\.me|t\.me|threads\.net)/i;
  const sampleCitations = [];
  for (const a of qa("a[href^='http']")) {
    const href = a.getAttribute("href") || "";
    let h = "";
    try { h = new URL(href).hostname.replace(/^www\./, ""); } catch (e) { continue; }
    if (!h || h === host.replace(/^www\./, "") || socialish.test(h)) continue;
    if (sampleCitations.length < 8) sampleCitations.push(h);
  }
  const sourceLinks = sampleCitations.length;
  const microformats = qa("[class]").filter((el) => {
    const c = el.getAttribute("class") || "";
    return /(^|\s)(h-card|h-entry|h-review|h-event|h-adr|h-product|h-recipe|hentry|vcard|vevent)(\s|$)/i.test(c);
  }).length;

  // server response timing, read from the browser's own navigation entry —
  // the one Core Web Vital that is available without an observer from page load
  let ttfb = 0;
  try {
    const nav = performance.getEntriesByType("navigation")[0];
    if (nav && nav.responseStart) ttfb = Math.round(nav.responseStart);
  } catch (e) { /* older engine */ }
  out.perf = { ttfb };

  out.geo = {
    questions: (out.headings || []).filter((h) => /\?\s*$/.test(h.text || "")).length,
    lists: qa("ul, ol").length,
    tables: qa("table").length,
    quotes: qa("blockquote").length + (bodyText.match(/"[^"]{30,}"/g) || []).length,
    numbers: numericFacts,
    paragraphs: paragraphs.length,
    shortParagraphs: paragraphs.filter((t) => wordsOf(t) <= 45).length,
    firstParagraph: (paragraphs[0] || "").slice(0, 220),
    hasLastUpdated: /(last\s+)?(updated|reviewed|modified)\s*(on|:)?\s*[A-Z][a-z]+\s+\d{1,2},?\s+\d{4}/i.test(bodyText),
    faqPairs,
    explicitAnswers,
    sourceLinks,
    microformats,
    // how many outbound links look like citations rather than navigation
    citationLinks: sampleCitations.length,
    hasDatesInSchema: /"dateModified"|"datePublished"/i.test(rawJsonLd),
    hasAuthor: /"author"\s*:/i.test(rawJsonLd),
  };

  // ------------------------------------------------------ tech detection
  const html = (doc.documentElement ? doc.documentElement.outerHTML : "").slice(0, 3000000).toLowerCase();
  const scripts = qa("script[src]").map((s) => (s.src || "").toLowerCase()).slice(0, 200);
  const styles = qa('link[href]').map((l) => ((l.getAttribute("rel") || "") + "|" + (l.href || "")).toLowerCase()).slice(0, 150);
  const cookieNames = (doc.cookie || "").split(";").map((c) => c.trim().split("=")[0].toLowerCase()).filter(Boolean);
  const metaValues = Object.values(metaMap).join(" ").toLowerCase();

  // A technology is reported when it has STRONG evidence, or at least TWO weak
  // signals. One weak substring is not evidence: "sites/default/files" left in
  // an old image URL would report Drupal, and a bare "seopress" word would claim
  // a WordPress SEO plugin on a static Astro site. A wrong row is worse than a
  // missing one.
  const versionIn = (text) => {
    const m = String(text || "").match(/\bv?(\d+(?:\.\d+){1,3})\b/);
    return m ? m[1] : "";
  };
  const collectHits = (patterns) => {
    const hits = [];
    for (const p of patterns.html || []) if (html.indexOf(p) !== -1) hits.push({ field: "html", pattern: p, value: p });
    for (const p of patterns.script || []) {
      const hit = scripts.find((s) => s.indexOf(p) !== -1);
      if (hit) hits.push({ field: "script", pattern: p, value: hit });
    }
    for (const p of patterns.link || []) {
      const hit = styles.find((s) => s.indexOf(p) !== -1);
      if (hit) hits.push({ field: "link", pattern: p, value: hit });
    }
    for (const p of patterns.meta || []) if (metaValues.indexOf(p) !== -1) hits.push({ field: "meta", pattern: p, value: p });
    for (const p of patterns.cookie || []) {
      const hit = cookieNames.find((c) => c.indexOf(p) === 0 || c === p);
      if (hit) hits.push({ field: "cookie", pattern: p, value: hit });
    }
    return hits;
  };

  const generator = String(metaMap.generator || "");
  out.tech = [];
  for (const item of fingerprints || []) {
    const strong = collectHits(item.strong || {});
    const weak = collectHits(item.weak || {});
    if (!strong.length && weak.length < 2) continue;
    let version = "";
    if (item.version) {
      const first = item.name.split(/[\s/]/)[0].toLowerCase();
      if (generator && generator.toLowerCase().indexOf(first) !== -1) version = versionIn(generator);
      if (!version) {
        const withNumbers = [...strong, ...weak].map((h) => h.value).find((v) => /\d+\.\d/.test(v));
        if (withNumbers) version = versionIn(withNumbers);
      }
    }
    out.tech.push({
      name: item.name,
      category: item.category,
      version,
      confidence: strong.length ? "solid" : "possible",
      evidence: [...strong, ...weak].slice(0, 6).map((h) => h.field + ": " + h.value.replace(/^\w+\|/, "")),
    });
  }
  return out;
}

export { collectPageData };
