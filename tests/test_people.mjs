/**
 * Unit tests for lib/people.js — finding the humans a site names, without
 * inventing them.   node test_people.mjs
 */
import { peopleFromText, peopleFromStructured, peopleFromEmails, mergePeople } from "../lib/people.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------------------- roles in prose -- */
const prose = "Ray Rodriguez, owner of Acme Concrete Cutting, has cut driveways since 2005. "
  + "For scheduling ask for Tracy, our office manager. Owner: Mike Smith. "
  + "Our foreman John O'Brien runs the crew. Contact us for a free estimate.";
const fromText = peopleFromText(prose);
const names = fromText.map((p) => p.name);
check("finds 'Name, role'", names.includes("Ray Rodriguez"), names);
check("finds 'our <role>' after the name", names.includes("Tracy"), names);
check("finds '<Role>: Name'", names.includes("Mike Smith"), names);
check("finds names with an apostrophe", names.includes("John O'Brien"), names);
check("keeps the role with the person",
  fromText.find((p) => p.name === "Ray Rodriguez")?.role === "owner", fromText.find((p) => p.name === "Ray Rodriguez"));
check("keeps the phrase as evidence",
  /driveways/.test(fromText.find((p) => p.name === "Ray Rodriguez")?.evidence || ""),
  fromText.find((p) => p.name === "Ray Rodriguez"));
check("'Contact us for a free estimate' is not a person", !names.includes("Us") && !names.includes("Contact Us"), names);
check("roles in ordinary sentences do not invent people",
  peopleFromText("Our staff will arrive on time. The crew is professional.").length === 0,
  peopleFromText("Our staff will arrive on time. The crew is professional."));
check("empty text is safe", peopleFromText("").length === 0 && peopleFromText(null).length === 0);
// the two false positives this module actually produced on a real page
const nav = peopleFromText("About Contact Blog partner with us. Follow us on social media.");
check("navigation words are never a person", nav.length === 0, nav);
check("a place glued to the front of a name is stripped",
  peopleFromText("Concrete Cutting Miami Ray Rodriguez, owner.").map((p) => p.name).includes("Ray Rodriguez"),
  peopleFromText("Concrete Cutting Miami Ray Rodriguez, owner.").map((p) => p.name));

/* --------------------------------------------------------- email names -- */
const fromEmails = peopleFromEmails(["ray@concretecutting.miami", "tracy@concretecutting.miami", "info@acme.com",
  "sales@acme.com", "no-reply@acme.com", "office@acme.com", "accounts@acme.com"]);
check("ray@ becomes Ray", fromEmails.some((p) => p.name === "Ray"), fromEmails.map((p) => p.name));
check("tracy@ becomes Tracy", fromEmails.some((p) => p.name === "Tracy"), fromEmails.map((p) => p.name));
check("info@/sales@/office@/accounts@/no-reply@ are not people",
  !fromEmails.some((p) => /^(Info|Sales|Office|Accounts|No-RePs?ly)$/i.test(p.name)), fromEmails.map((p) => p.name));
check("first.last@ becomes 'First Last'",
  peopleFromEmails(["ray.rodriguez@acme.com"])[0]?.name === "Ray Rodriguez", peopleFromEmails(["ray.rodriguez@acme.com"]));
check("digits are stripped before judging", peopleFromEmails(["ray2@acme.com"])[0]?.name === "Ray");
check("the address is kept as evidence",
  peopleFromEmails(["ray@acme.com"])[0]?.evidence === "ray@acme.com", peopleFromEmails(["ray@acme.com"]));

/* ------------------------------------------------------------- merging -- */
const merged = mergePeople([
  peopleFromStructured([{ name: "Ray Rodriguez", role: "Owner", source: "structured data" }]),
  peopleFromEmails(["ray@acme.com"]),
  peopleFromText("Ray Rodriguez, owner, is on site daily."),
]);
check("one person, not three rows", merged.filter((p) => /ray/i.test(p.name)).length === 1, merged);
check("the fuller name wins over the email short form",
  merged.find((p) => /ray/i.test(p.name))?.name === "Ray Rodriguez", merged.find((p) => /ray/i.test(p.name)));
check("roles survive the merge", merged.find((p) => /ray/i.test(p.name))?.role === "owner", merged);
check("sources are combined so the row can be checked",
  (merged.find((p) => /ray/i.test(p.name))?.sources || []).length >= 2, merged.find((p) => /ray/i.test(p.name)));
check("people with a role sort first",
  merged.length > 1 ? !!merged[0].role : true, merged.map((p) => [p.name, p.role]));
check("empty input is safe", mergePeople([]).length === 0 && mergePeople([null, undefined]).length === 0);
check("structured data without a name is dropped",
  peopleFromStructured([{ role: "Owner" }, { name: "  " }]).length === 0);

/* -- account names are not people (a WordPress "author": "admin") ---------- */
check("structured 'admin' is not a person",
  peopleFromStructured([{ name: "admin", role: "author" }]).length === 0,
  peopleFromStructured([{ name: "admin", role: "author" }]));
check("other placeholders are rejected too",
  peopleFromStructured([{ name: "Editor" }, { name: "webmaster" }, { name: "Guest" }]).length === 0,
  peopleFromStructured([{ name: "Editor" }, { name: "webmaster" }, { name: "Guest" }]));
check("a real name still passes", peopleFromStructured([{ name: "Ray Rodriguez", role: "owner" }]).length === 1);

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all people checks passed"));
process.exit(failures ? 1 : 0);
