/**
 * RDAP mapping, tested against a captured real response
 * (fixtures/rdap-concretecutting.json — a .miami domain whose registrant fields
 * are redacted under registry policy, which is exactly the case that matters).
 *   node test_rdap.mjs
 */
import { readFileSync } from "node:fs";
import { normalizeRdap, vcardToContact, contactsFromEntities, redactionsFrom } from "../lib/domain.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------------------------ vcard parsing */
const vcard = ["vcard", [
  ["version", {}, "text", "4.0"],
  ["fn", {}, "text", "Cloudflare, Inc."],
  ["org", {}, "text", ["Cloudflare", "Inc."]],
  ["email", {}, "text", "registrar-public@cloudflare.com"],
  ["tel", { type: ["voice"] }, "uri", "tel:+1.4153197517"],
  ["adr", {}, "text", ["", "", ["101 Townsend St", "", ""], "San Francisco", "CA", "94107", "US"]],
]];
const c = vcardToContact(vcard);
check("vcard: fn -> name", c.name === "Cloudflare, Inc.", c.name);
check("vcard: org array joined", c.org === "Cloudflare Inc.", c.org);
check("vcard: mailto: stripped", c.email === "registrar-public@cloudflare.com", c.email);
check("vcard: tel: stripped", c.phone === "+1.4153197517", c.phone);
check("vcard: address assembled from parts", c.address === "101 Townsend St, San Francisco, CA 94107, US", c.address);
check("vcard: junk tolerated", vcardToContact(null).name === "" && vcardToContact(["vcard"]).email === "");

/* ------------------------------------------------- real captured response */
const real = JSON.parse(readFileSync(new URL("./fixtures/rdap-concretecutting.json", import.meta.url), "utf8"));
const r = normalizeRdap(real, "concretecutting.miami");
check("rdap: domain echoed", r.domain === "concretecutting.miami", r.domain);
check("rdap: registrar", r.registrar === "Cloudflare, Inc.", r.registrar);
check("rdap: nameservers", r.nameservers.length === 2 && r.nameservers.includes("dana.ns.cloudflare.com"), r.nameservers);
check("rdap: registration event", String(r.events.registration).startsWith("2015-10-16"), r.events.registration);
check("rdap: expiration event", String(r.events.expiration).startsWith("2031-10-16"), r.events.expiration);

check("rdap: registrar contact with email", r.contacts.some((x) => x.roles.includes("registrar") && x.email === "registrar-public@cloudflare.com"), r.contacts);
check("rdap: registrar address", r.contacts.some((x) => x.roles.includes("registrar") && /San Francisco/.test(x.address)), r.contacts);
check("rdap: nested abuse contact flattened out of the registrar",
  r.contacts.some((x) => x.roles.includes("abuse") && /4153197517/.test(x.phone) && /registrar-abuse@/.test(x.email)), r.contacts);
const registrant = r.contacts.find((x) => x.roles.includes("registrant"));
check("rdap: registrant entity present", !!registrant, r.contacts.map((x) => x.roles));
check("rdap: registrant details are empty (redacted by the registry)",
  registrant && !registrant.name && !registrant.email && !registrant.phone, registrant);

check("redactions: registrant name listed", r.redacted.includes("Registrant Name"), r.redacted.slice(0, 5));
check("redactions: registrant email listed", r.redacted.includes("Registrant Email"));
check("redactions: registrant phone listed", r.redacted.includes("Registrant Phone"));
check("redactions: at least 8 registrant fields withheld",
  r.redacted.filter((f) => /^Registrant /.test(f)).length >= 8,
  r.redacted.filter((f) => /^Registrant /.test(f)));
check("redactions: helper dedupes", redactionsFrom({ redacted: [{ name: { type: "A" } }, { name: { type: "A" } }, {}] }).join() === "A");
check("redactions: empty input safe", redactionsFrom({}).length === 0 && contactsFromEntities(null).length === 0);

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all RDAP checks passed"));
process.exit(failures ? 1 : 0);
