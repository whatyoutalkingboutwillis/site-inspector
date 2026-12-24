/**
 * Domain helpers — the only place in this extension that touches the network,
 * and only these two public, neutral services:
 *
 *   rdap.org    — RDAP redirector run by the RDAP community (registration data)
 *   dns.google  — Google Public DNS JSON API (DNS records)
 *
 * Both are queried directly from your machine with the domain you asked about.
 * No analytics, no accounts, no proxying through a vendor backend.
 */

const MULTI_PART_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "net.uk", "sch.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "id.au",
  "co.nz", "net.nz", "org.nz",
  "co.jp", "or.jp", "ne.jp", "ac.jp", "go.jp",
  "com.br", "net.br", "org.br",
  "com.mx", "com.ar", "com.co", "com.pe", "com.ve",
  "co.in", "net.in", "org.in", "gen.in", "firm.in",
  "co.za", "org.za", "net.za",
  "com.sg", "com.my", "com.ph", "com.tw", "com.hk", "com.cn",
  "co.kr", "or.kr", "co.il", "co.th", "com.tr", "com.ua", "com.pl",
  "co.es", "com.es", "org.es", "gob.es",
]);

/** Best-effort registrable domain (eTLD+1) without shipping a full PSL. */
export function registrableDomain(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  const labels = host.split(".").filter(Boolean);
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join(".");
  if (MULTI_PART_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join(".");
  }
  return lastTwo;
}

async function getJson(url, headers) {
  const res = await fetch(url, { headers: headers || { Accept: "application/json" }, redirect: "follow" });
  if (!res.ok) {
    throw new Error("HTTP " + res.status + " from " + new URL(url).host);
  }
  return res.json();
}

function pickRegistrar(entities) {
  if (!Array.isArray(entities)) return "";
  for (const ent of entities) {
    const roles = ent.roles || [];
    if (roles.indexOf("registrar") === -1) continue;
    const vcard = ent.vcardArray && ent.vcardArray[1];
    if (Array.isArray(vcard)) {
      for (const row of vcard) {
        if (row[0] === "fn" && row[3]) return String(row[3]);
      }
    }
    if (ent.handle) return String(ent.handle);
  }
  return "";
}

/** One vCard (RFC 6350, as RDAP carries it) → flat contact fields. Anything the
 *  registry redacted simply arrives empty, which is information too. */
export function vcardToContact(vcardArray) {
  const out = { name: "", org: "", email: "", phone: "", address: "", url: "" };
  const rows = vcardArray && vcardArray[1];
  if (!Array.isArray(rows)) return out;
  const flat = (v) => (Array.isArray(v) ? v.filter(Boolean).join(" ") : String(v == null ? "" : v)).trim();
  for (const row of rows) {
    const key = row[0];
    const value = row[3];
    if (key === "fn") out.name = flat(value);
    else if (key === "org") out.org = flat(value);
    else if (key === "email") out.email = flat(value).replace(/^mailto:/i, "");
    else if (key === "tel") out.phone = flat(value).replace(/^tel:/i, "");
    else if (key === "url") out.url = flat(value);
    else if (key === "adr" && Array.isArray(value)) {
      const [, , street, city, region, code, country] = value;
      out.address = [
        flat(street), flat(city), [flat(region), flat(code)].filter(Boolean).join(" "), flat(country),
      ].filter(Boolean).join(", ");
    }
  }
  return out;
}

/** Every entity in the RDAP tree, flattened, roles preserved (registrar holds
 *  the nested abuse contact, so "top level only" would lose it). */
export function contactsFromEntities(entities) {
  const out = [];
  const walk = (list) => {
    for (const ent of list || []) {
      const c = vcardToContact(ent.vcardArray);
      const roles = (ent.roles || []).map(String);
      if (roles.length || c.name || c.email || c.phone) out.push({ roles, ...c });
      walk(ent.entities);
    }
  };
  walk(entities);
  return out;
}

/** Field names the registry says it removed (ICANN redaction, "Server policy"). */
export function redactionsFrom(data) {
  const fields = [];
  for (const r of data.redacted || []) {
    const label = r && r.name && (r.name.type || r.name.description);
    if (label) fields.push(String(label));
  }
  return Array.from(new Set(fields));
}

/** Pure mapper: RDAP JSON → what the panes need. Exported so the unit tests can
 *  replay a captured real response (see tests/fixtures/rdap-*.json). */
export function normalizeRdap(data, fallbackDomain = "") {
  const events = {};
  for (const ev of data.events || []) {
    if (ev.eventAction && ev.eventDate) events[ev.eventAction] = ev.eventDate;
  }
  return {
    domain: data.ldhName || fallbackDomain,
    status: data.status || [],
    registrar: pickRegistrar(data.entities),
    events,
    nameservers: (data.nameservers || []).map((ns) => ns.ldhName || ns.unicodeName || "").filter(Boolean).slice(0, 12),
    contacts: contactsFromEntities(data.entities).slice(0, 12),
    redacted: redactionsFrom(data).slice(0, 60),
  };
}

/** RDAP registration data for a domain. */
export async function rdapLookup(domain) {
  const data = await getJson(
    "https://rdap.org/domain/" + encodeURIComponent(domain),
    { Accept: "application/rdap+json, application/json" }
  );
  return normalizeRdap(data, domain);
}

/** DNS records via Google Public DNS. */
export async function dnsLookup(name, type) {
  const data = await getJson(
    "https://dns.google/resolve?name=" + encodeURIComponent(name) + "&type=" + encodeURIComponent(type),
    { Accept: "application/dns-json" }
  );
  const answers = (data.Answer || []).map((a) => ({ name: a.name, type: a.type, ttl: a.TTL, data: String(a.data) }));
  return { type, status: data.Status, answers };
}
