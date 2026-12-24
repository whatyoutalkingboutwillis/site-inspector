/**
 * Unit tests for lib/schema-tips.js — the checklist shown on the Schema tab.
 *   node test_schema_tips.mjs
 */
import { schemaTips } from "../lib/schema-tips.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};
const levels = (tips) => tips.map((t) => t.level);
const titles = (tips) => tips.map((t) => t.title).join(" | ");

/* ------------------------- the Nova case: a WebSite entity and nothing else */
const nova = schemaTips({
  types: ["WebSite"],
  cards: [],
  socialLinks: [{ href: "https://www.facebook.com/novaconcretecutting" }, { href: "https://www.instagram.com/novaconcretecutting" }],
  sameAs: [],
  // the real title, verbatim: the first segment is "Home", not the business name
  title: "Home | Nova Concrete Cutting",
  phone: "+1-305-555-0142",
  url: "https://www.novaconcretecutting.com/",
});
const novaTodo = nova.filter((t) => t.level === "todo");
check("a business page with only a WebSite entity gets a 'todo' to say it is a business",
  novaTodo.some((t) => /no entity says so/i.test(t.title)), novaTodo.map((t) => t.title));
check("the copy-paste snippet uses the business name, not the word 'Home'",
  /\)"?,?"name":"Nova Concrete Cutting"/.test(novaTodo.map((t) => t.detail).join("")) || /"name":"Nova Concrete Cutting"/.test(novaTodo.map((t) => t.detail).join("")),
  novaTodo.map((t) => t.detail.slice(60, 160)));
check("and the tip names the trade's specific schema.org type",
  novaTodo.some((t) => /GeneralContractor/.test(t.detail)), novaTodo.map((t) => t.detail.slice(0, 80)));
check("a generic title on a business URL still counts as a business",
  schemaTips({ types: ["WebSite"], title: "Home", url: "https://www.acmeroofingpros.com/", phone: "+13055550100" })
    .some((t) => /local business/i.test(t.title)));
const genericSite = schemaTips({ types: ["WebSite"], title: "Home | My Personal Blog", url: "https://notes.example.org/", socialLinks: [{ href: "https://twitter.com/someone" }] });
check("but a personal site with the same shape is not", !genericSite.some((t) => /local business/i.test(t.title)), genericSite.map((t) => t.title));
const quiet = schemaTips({ types: ["WebSite"], title: "Personal Blog Notes", url: "https://example.org/" });
check("a personal page with a bare WebSite is not treated as a business",
  !quiet.some((t) => /local business/i.test(t.title)), quiet.map((t) => t.title));
check("the multi-entity checklist fires for the business page",
  nova.some((t) => /needs more than one entity/i.test(t.title)), nova.map((t) => t.title));
check("the checklist names the entities worth adding, not just 'add more schema'",
  /Service/.test(nova.find((t) => /needs more than one entity/i.test(t.title))?.detail || "")
  && /Review/.test(nova.find((t) => /needs more than one entity/i.test(t.title))?.detail || ""),
  nova.find((t) => /needs more than one entity/i.test(t.title))?.detail);
check("a spare-page checklist does not repeat the same fix twice",
  nova.filter((t) => /local business/i.test(t.title)).length <= 2, nova.filter((t) => /local business/i.test(t.title)).length);
const withFaq = schemaTips({
  types: ["WebSite", "LocalBusiness", "Service", "FAQPage", "BreadcrumbList", "AggregateRating"],
  cards: [{ types: ["LocalBusiness"], name: "Nova", address: "1 Main St", phone: "+13055550100", url: "https://nova.test/" }],
  title: "Nova Concrete Cutting", url: "https://nova.test/services/",
});
check("a business with the full set is left alone",
  !withFaq.some((t) => /needs more than one entity/i.test(t.title)), withFaq.map((t) => t.title));

/* ------------------------------------------------------- no schema at all */
const empty = schemaTips({ url: "https://acme.com/" });
check("a page with no schema gets the top-priority 'todo'", empty[0].level === "todo", levels(empty));
check("and it comes with a copy-paste starting point",
  /LocalBusiness/.test(empty[0].detail) && /PostalAddress/.test(empty[0].detail), empty[0].detail);

/* ------------------------------------------- a complete business entity */
const complete = schemaTips({
  types: ["LocalBusiness", "WebSite", "FAQPage"],
  cards: [{ types: ["LocalBusiness"], name: "Acme", address: "1 Main St, Miami, FL", phone: "+13055550100", url: "https://acme.com/" }],
  url: "https://acme.com/",
  hasFaqPage: true,
});
check("a complete business entry is praised, not nagged",
  complete.some((t) => t.level === "ok" && /organisation entry is complete/.test(t.title)), titles(complete));
check("FAQPage counts as present", complete.some((t) => /FAQPage is present/.test(t.title)), titles(complete));
check("nothing is marked 'todo' when the essentials are there",
  !complete.some((t) => t.level === "todo"), levels(complete));

/* ------------------------------------------------ a business missing bits */
const partial = schemaTips({
  types: ["Organization"],
  cards: [{ types: ["Organization"], name: "Acme", url: "https://acme.com/" }],
  url: "https://acme.com/",
});
const partialTodo = partial.find((t) => t.level === "todo") || {};
check("a missing address and phone is a 'todo'", !!partialTodo.title, titles(partial));
check("the tip names exactly what is missing",
  /postal address/.test(partialTodo.title) && /telephone/.test(partialTodo.title), partialTodo.title);

/* --------------------------------------------- social profiles vs sameAs */
const social = schemaTips({
  types: ["LocalBusiness"],
  cards: [{ types: ["LocalBusiness"], name: "Acme", address: "x", phone: "y", url: "z" }],
  socialLinks: [{ href: "https://www.facebook.com/acme" }, { href: "https://www.instagram.com/acme" }],
  sameAs: [],
  url: "https://acme.com/",
});
check("profiles linked but not in sameAs produce a tip",
  social.some((t) => t.level === "tip" && /facebook/i.test(t.title)), titles(social));
check("the tip explains why sameAs matters",
  /Knowledge Panel|same business/i.test(social.find((t) => /facebook/i.test(t.title))?.detail || ""),
  social.find((t) => /facebook/i.test(t.title)));
const socialDone = schemaTips({
  types: ["LocalBusiness"],
  cards: [{ types: ["LocalBusiness"], name: "Acme", address: "x", phone: "y", url: "z" }],
  socialLinks: [{ href: "https://www.facebook.com/acme" }],
  sameAs: ["https://www.facebook.com/acme"],
  url: "https://acme.com/",
});
check("once sameAs covers them, it says so", socialDone.some((t) => t.level === "ok" && /sameAs/.test(t.title)), titles(socialDone));

/* --------------------------------------------------------- other signals */
const inner = schemaTips({ types: ["LocalBusiness"], cards: [{ types: ["LocalBusiness"], name: "A", address: "b", phone: "c", url: "d" }], url: "https://acme.com/services/concrete-cutting" });
check("an inner page without breadcrumbs gets a tip",
  inner.some((t) => t.level === "tip" && /BreadcrumbList/.test(t.title)), titles(inner));
check("the home page does not get the breadcrumb nag",
  !schemaTips({ types: ["LocalBusiness"], cards: [{ types: ["LocalBusiness"], name: "A", address: "b", phone: "c", url: "d" }], url: "https://acme.com/" })
    .some((t) => /BreadcrumbList/.test(t.title)));
const faqish = schemaTips({ types: ["LocalBusiness"], cards: [{ types: ["LocalBusiness"], name: "A", address: "b", phone: "c", url: "d" }],
  headings: [{ text: "How much does it cost?" }, { text: "Do you offer free estimates?" }, { text: "About us" }], url: "https://acme.com/" });
check("questions without FAQPage are pointed out",
  faqish.some((t) => t.level === "tip" && /questions on the page/.test(t.title)), titles(faqish));
check("a blog URL without Article markup is pointed out",
  schemaTips({ types: ["Organization"], cards: [{ types: ["Organization"], name: "A", address: "b", phone: "c", url: "d" }], url: "https://acme.com/blog/how-to-cut-concrete" })
    .some((t) => /Article markup/.test(t.title)));
check("no more than eight entries are ever shown", empty.length <= 8 && faqish.length <= 8, faqish.length);
check("empty input never throws", schemaTips().length >= 1 && schemaTips(null).length >= 1);

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all schema-tip checks passed"));
process.exit(failures ? 1 : 0);
