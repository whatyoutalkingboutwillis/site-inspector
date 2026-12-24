/**
 * Unit tests for lib/social.js — finding the profiles a business publishes,
 * without ever calling a platform's API.
 *   node test_social.mjs
 */
import { platformFor, profileLabel, socialProfile, socialFromLinks, socialFromHtml,
  isSearchUrl, isListing } from "../lib/social.js";

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log("PASS  " + name);
  else {
    failures += 1;
    console.log("FAIL  " + name + (detail !== undefined ? "  got: " + JSON.stringify(detail) : ""));
  }
};

/* ------------------------------------------------------------- platforms */
check("facebook: subdomains and fb.me count",
  platformFor("https://www.facebook.com/x")?.id === "facebook" && platformFor("https://fb.me/x")?.id === "facebook");
check("instagram recognised", platformFor("https://instagram.com/x")?.id === "instagram");
check("x.com and twitter.com are the same platform",
  platformFor("https://x.com/acme")?.id === "x" && platformFor("https://twitter.com/acme")?.id === "x");
check("linkedin subdomain (business) recognised", platformFor("https://business.linkedin.com/x")?.id === "linkedin");
check("wa.me recognised as WhatsApp", platformFor("https://wa.me/13055550100")?.id === "whatsapp");
check("google maps links count as a Google Business profile",
  platformFor("https://maps.app.goo.gl/abc")?.id === "google-business"
  && platformFor("https://www.google.com/maps/place/acme")?.id === "google-business");
check("an unrelated site is not a platform", platformFor("https://example.com/acme") === null);
check("nonsense does not throw", platformFor("not a url") === null || platformFor("not a url") === null);

/* -------------------------------------------------------------- handles */
check("facebook page handle", profileLabel(platformFor("https://www.facebook.com/acmeconcrete"), "https://www.facebook.com/acmeconcrete") === "@acmeconcrete");
check("facebook profile.php is not a handle",
  profileLabel(platformFor("https://www.facebook.com/profile.php?id=1"), "https://www.facebook.com/profile.php?id=1") === "Facebook");
check("instagram handle", profileLabel(platformFor("https://instagram.com/acme.concrete"), "https://instagram.com/acme.concrete") === "@acme.concrete");
check("youtube @handle kept", profileLabel(platformFor("https://youtube.com/@acme"), "https://youtube.com/@acme") === "@acme");
check("linkedin company slug", profileLabel(platformFor("https://linkedin.com/company/acme"), "https://linkedin.com/company/acme") === "acme");
check("whatsapp number shown as a number",
  profileLabel(platformFor("https://wa.me/13055550100"), "https://wa.me/13055550100") === "+13055550100");
check("yelp's /biz/ prefix is not the handle",
  profileLabel(platformFor("https://www.yelp.com/biz/acme-concrete-cutting-miami"), "https://www.yelp.com/biz/acme-concrete-cutting-miami") === "acme-concrete-cutting-miami",
  profileLabel(platformFor("https://www.yelp.com/biz/acme-concrete-cutting-miami"), "https://www.yelp.com/biz/acme-concrete-cutting-miami"));
check("bare domain falls back to the platform name",
  profileLabel(platformFor("https://instagram.com"), "https://instagram.com") === "Instagram");

/* ------------------------------------------------------- share buttons -- */
check("a share dialog is not the business's profile",
  socialProfile("https://www.facebook.com/sharer/sharer.php?u=x") === null);
check("a facebook pixel path is not a profile",
  socialProfile("https://www.facebook.com/tr?id=1") === null);
check("a twitter intent link is not a profile", socialProfile("https://twitter.com/intent/tweet?text=x") === null);
check("a youtube watch link is not a channel", socialProfile("https://www.youtube.com/watch?v=x") === null);
check("a pinterest pin is not a profile", socialProfile("https://pinterest.com/pin/123") === null);
check("a real profile passes", socialProfile("https://www.instagram.com/acme.concrete/")?.handle === "@acme.concrete");

/* ----------------------------------------------------------- deduping -- */
const many = socialFromLinks([
  { href: "https://www.facebook.com/acmeconcrete", text: "Facebook" },
  { href: "https://facebook.com/acmeconcrete/", text: "FB again" },
  { href: "https://www.facebook.com/acmeconcrete?utm_source=x", text: "tracked" },
  { href: "https://www.instagram.com/acme.concrete/", text: "Instagram" },
  { href: "https://example.com/contact", text: "Contact" },
]);
check("duplicates collapse, unrelated links are dropped", many.length === 2, many.map((p) => p.platform));
check("first label wins (the site's own wording is kept)", many[0].label === "Facebook", many[0]);
check("query strings and fragments are stripped from the profile URL",
  many[0].url === "https://www.facebook.com/acmeconcrete", many[0].url);
check("empty input is safe", socialFromLinks([]).length === 0 && socialFromLinks(null).length === 0);

/* --------------------------------------------------- structured data --- */
const ld = `<script type="application/ld+json">{"@type":"LocalBusiness","sameAs":["https://www.linkedin.com/company/acme","https://g.page/acme"]}</script>`;
const fromLd = socialFromHtml(ld);
check("sameAs entries become profiles", fromLd.length === 2, fromLd.map((p) => p.platform));
check("sameAs keeps the platform names right",
  fromLd.some((p) => p.platform === "LinkedIn") && fromLd.some((p) => p.platform === "Google Business Profile"),
  fromLd.map((p) => p.platform));
check("html without structured data yields nothing",
  socialFromHtml("<p>hello</p>").length === 0 && socialFromHtml(null).length === 0);

console.log("\n" + (failures ? `${failures} FAILURE(S)` : "all social checks passed"));
/* ---------------------------------------- a search is not a profile ------- */
check("google maps search URL is not a profile",
  platformFor("https://www.google.com/maps/search/?api=1&query=concrete+cutting+miami") === null,
  platformFor("https://www.google.com/maps/search/?api=1&query=concrete+cutting+miami"));
check("a google maps coordinate view is not a profile",
  platformFor("https://www.google.com/maps/@25.76,-80.19,15z") === null);
check("a google maps place link IS the business profile",
  platformFor("https://www.google.com/maps/place/Acme+Concrete/@25.7,-80.1,17z")?.name === "Google Business Profile");
check("a g.page short link is still a profile",
  platformFor("https://g.page/acme-concrete")?.name === "Google Business Profile");
check("the maps.app.goo.gl share link from the sameAs data is kept",
  platformFor("https://maps.app.goo.gl/CNz9ejTNCWJMbHLn9")?.name === "Google Business Profile");
check("a bare ?q= on any platform is treated as a search",
  isSearchUrl("https://www.yelp.com/search?q=concrete") && isSearchUrl("https://example.com/?q=test"),
  [isSearchUrl("https://www.yelp.com/search?q=concrete"), isSearchUrl("https://example.com/?q=test")]);
check("a profile URL with an id is NOT mistaken for a search",
  !isSearchUrl("https://www.facebook.com/profile.php?id=100071234567"), isSearchUrl("https://www.facebook.com/profile.php?id=100071234567"));
check("a plain profile path is not a search", !isSearchUrl("https://www.instagram.com/concretecutting.miami"));
check("socialProfile rejects search URLs before they reach the panel",
  socialProfile("https://www.google.com/maps/search/?api=1&query=x") === null);

/* ------------------------------- listings are separated from social feeds - */
check("Google Business Profile counts as a listing", isListing({ name: "Google Business Profile" }));
check("Yelp, BBB, Angi, Houzz and Trustpilot are listings",
  ["Yelp", "BBB", "Angi", "Houzz", "Trustpilot"].every((n) => isListing({ name: n })), ["Yelp", "BBB", "Angi", "Houzz", "Trustpilot"].map((n) => [n, isListing({ name: n })]));
check("Instagram, Facebook, YouTube and LinkedIn are social",
  ["Instagram", "Facebook", "YouTube", "LinkedIn", "X (Twitter)"].every((n) => !isListing({ name: n })));
check("an empty platform is not a listing", !isListing(null) && !isListing(""));

process.exit(failures ? 1 : 0);
