/**
 * People the site names — owners, managers, staff — from three local sources:
 *
 *   1. structured data  (Person nodes, founder / employee / owner / author) —
 *      the collector hands these over already labelled
 *   2. visible text     (a role beside a name: "Ray Rodriguez, owner")
 *   3. email addresses  (ray@… → Ray — the talking part of an address)
 *
 * Every entry keeps the phrase it came from, because a guessed name is only
 * useful if the owner can check it. Nothing here is a scraping service: it is
 * the page's own words, read locally.
 *
 * There is no ML and no name dictionary — the patterns are deliberately narrow
 * (a role word next to a capitalised name), because a wrong person is worse
 * than a missing one.
 */

export const ROLES = [
  "co-owner", "owner", "co-founder", "founder", "president", "vice president", "vp",
  "ceo", "coo", "cfo", "managing member", "managing partner", "partner",
  "general manager", "operations manager", "office manager", "project manager",
  "production manager", "sales manager", "service manager", "manager", "supervisor",
  "foreman", "estimator", "project estimator", "operator", "lead operator", "technician",
  "dispatcher", "scheduler", "accountant", "bookkeeper", "sales representative",
  "representative", "apprentice", "staff", "crew lead", "team lead", "crew",
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Roles appear capitalised ("Owner: Ray") and lowercase ("our owner Ray") in the
 *  same page, while names must stay case-sensitive — so each role word accepts
 *  either case for its first letter instead of making the whole pattern /i. */
const roleWord = (role) => role.split(" ")
  .map((w) => `[${w.charAt(0).toUpperCase()}${w.charAt(0)}]${escape(w.slice(1))}`)
  .join(" ");
const ROLE_ALT = ROLES.map(roleWord).join("|");
/** A capitalised name: one to three words. No dots — "Mike Smith. Our" came out
 *  as a name when the class allowed them. */
const WORD = "[A-Z][\\p{L}'’-]*";
const NAME = `${WORD}(?:\\s+${WORD}){0,2}`;
const ROLE_WORD = `(?:${ROLE_ALT})`;

/** `\p{L}` needs the u flag or the class silently loses its letters. */
const U = "gu";

/** Words that look like a name only because the sentence was capitalised. */
const NOT_A_NAME = /^(?:Us|We|Our|The|Your|This|That|It|They|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|Concrete|Miami|Florida|USA|US|LLC|Inc|Call|Contact|About|Home|Services|Reviews|Blog|Estimate|Free|Get)$/i;
/** Function words at the start of a match that are never part of a name. */
const LEADING_NOISE = /^(?:and|or|the|our|your|with|for|from|by|to|at|in|on|call|contact|ask|meet|email|phone)\s+/i;
/** Tokens that mean a "name" is really navigation or a headline: "About Contact
 *  Blog" attached itself to the word "partner" and read as a person. */
const NAV_WORDS = /^(?:About|Contact|Blog|Home|Services?|Reviews?|Menu|Search|Legal|Policy|Terms|Privacy|Careers?|Gallery|Projects?|Estimate|Quote|Phone|Email|Address|Hours|Locations?|Team|Staff|News|Events|Shop|Cart|Login|Account|Sitemap|Spanish|English|More|Read|Partner|Partners|Clients?|Portfolio|Prices?|Pricing)$/i;
/** Leading tokens to strip before validating: a place or a section name glued to
 *  the front of a real name ("Miami Ray Rodriguez" → "Ray Rodriguez"). */
const CLEAN_LEAD = /^(?:Miami|Florida|Ft|Fort|South|North|East|West|Concrete|Cutting|Our|Your|Meet|Ask|For|At|In|The)\s+/i;

/** Trim a phrase down to the sentence it came from, for the tooltip. */
function evidenceAround(text, index, length) {
  const start = Math.max(0, text.lastIndexOf(".", index) + 1);
  const end = text.indexOf(".", index + length);
  return text.slice(start, end === -1 ? index + length : end + 1).trim().replace(/\s+/g, " ").slice(0, 120);
}

/** Names with a role beside them, in the page's own words. */
export function peopleFromText(text) {
  const src = String(text || "");
  if (!src) return [];
  const found = [];
  const push = (name, role, evidence) => {
    let clean = String(name || "").replace(LEADING_NOISE, "").replace(/[’']s$/, "").trim();
    while (CLEAN_LEAD.test(clean)) clean = clean.replace(CLEAN_LEAD, "").trim();
    if (!clean || NOT_A_NAME.test(clean)) return;
    const words = clean.split(/\s+/);
    if (words.length > 3) return;
    // a nav / section / business word anywhere means this is not a person
    if (words.some((w) => NAV_WORDS.test(w))) return;
    found.push({ name: clean, role: String(role || "").toLowerCase(), source: "page text", evidence });
  };

  // "Ray Rodriguez, owner of …" / "Ray Rodriguez — owner" / "Ray Rodriguez is our owner"
  // dashes as escapes, not literal glyphs: a mis-encoded em dash in this file
  // once made the whole pattern silently never match
  const after = new RegExp(`(${NAME})\\s*(?:,|\\u2013|\\u2014|-|\\bis\\b|\\bas\\b)?\\s*(?:the\\s+|our\\s+|a\\s+)?(${ROLE_WORD})\\b`, U);
  for (const m of src.matchAll(after)) push(m[1], m[2], evidenceAround(src, m.index, m[0].length));

  // "Owner: Ray Rodriguez" / "Owner — Ray Rodriguez"
  const before = new RegExp(`\\b(${ROLE_WORD})\\s*[:\\u2013\\u2014]\\s*(${NAME})`, U);
  for (const m of src.matchAll(before)) push(m[2], m[1], evidenceAround(src, m.index, m[0].length));

  // "our foreman John O'Brien runs the crew"
  const roleFirst = new RegExp(`\\b(${ROLE_WORD})\\s+(${NAME})\\b`, U);
  for (const m of src.matchAll(roleFirst)) push(m[2], m[1], evidenceAround(src, m.index, m[0].length));

  return found.slice(0, 12);
}

/** Account names, section words and placeholders — never a person's name. */
export const NOT_A_PERSON = /^(?:admin|administrator|author|editor|webmaster|user|guest|staff|team|office|info|sales|support|billing|accounts?|noreply|no-reply|unknown|anonymous|test|demo|example|wordpress|site|website|owner\d*|manager\d*)$/i;

/** Structured data already arrives labelled; this just normalises it. */
export function peopleFromStructured(list) {
  return (list || [])
    .map((p) => ({
      name: String((p && p.name) || "").trim(),
      role: String((p && p.role) || "").toLowerCase(),
      source: (p && p.source) || "structured data",
      evidence: (p && p.evidence) || "",
    }))
    .filter((p) => p.name && p.name.length < 60 && !NOT_A_NAME.test(p.name) && !NOT_A_PERSON.test(p.name));
}

/** Addresses whose local part is a person's name: ray@ → Ray, not info@. */
const NOBODY_LOCALPARTS = /^(?:info|sales|office|contact|admin|support|hello|hi|help|team|billing|accounts?|accounting|service|services|mail|email|enquiries|inquiries|quotes?|estimate|estimates|scheduling|dispatch|jobs?|careers|hr|webmaster|postmaster|noreply|no-reply|marketing|media|press|legal|privacy|security|abuse|news|newsletter|orders|shop|store|reservations|bookings?)/;
export function peopleFromEmails(emails) {
  const out = [];
  for (const email of emails || []) {
    const address = String(email || "").trim().toLowerCase();
    const local = address.split("@")[0].split("+")[0].replace(/\d+/g, "");
    if (!local || local.length < 2 || local.length > 14) continue;
    if (!/^[a-z][a-z.'’-]*$/.test(local)) continue;      // ray, ray.rodriguez — not r2d2
    if (NOBODY_LOCALPARTS.test(local)) continue;
    const parts = local.split(/[.'’-]/).filter(Boolean);
    if (parts.length > 2) continue;
    const name = parts.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    out.push({ name, role: "", source: "email address", evidence: address });
  }
  return out;
}

/** One person, one row: roles and sources merge, the fullest name wins. */
export function mergePeople(lists) {
  const all = [].concat(...(lists || []).map((l) => l || [])).filter((p) => p && p.name);
  const byKey = new Map();
  const norm = (name) => String(name).toLowerCase().replace(/[^a-z\s'’-]/g, "").replace(/\s+/g, " ").trim();

  for (const person of all) {
    const key = norm(person.name);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, { name: person.name, role: "", evidence: "", sources: [] });
    const rec = byKey.get(key);
    if (!rec.role && person.role) rec.role = String(person.role).toLowerCase();
    if (!rec.evidence && person.evidence) rec.evidence = person.evidence;
    if (person.source && !rec.sources.includes(person.source)) rec.sources.push(person.source);
    if (String(person.name).length > rec.name.length) rec.name = person.name;
  }

  // an email gives "Ray"; the page gives "Ray Rodriguez" — one person, not two
  for (const [key, rec] of [...byKey.entries()]) {
    if (key.includes(" ")) continue;
    const full = [...byKey.entries()].find(([other]) => other.startsWith(key + " ") && other !== key);
    if (!full) continue;
    const target = full[1];
    if (!target.role && rec.role) target.role = rec.role;
    if (!target.evidence && rec.evidence) target.evidence = rec.evidence;
    for (const source of rec.sources) if (!target.sources.includes(source)) target.sources.push(source);
    byKey.delete(key);
  }

  return [...byKey.values()]
    .sort((a, b) => (b.role ? 1 : 0) - (a.role ? 1 : 0) || a.name.localeCompare(b.name))
    .slice(0, 10);
}
