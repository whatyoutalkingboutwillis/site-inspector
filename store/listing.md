# Chrome Web Store listing — Site Inspector

## Short description (132 chars max)
Audit the page you are on: SEO/GEO checks, schema, tech, media, contacts, DNS and who hosts it. Local only — no accounts, no analytics.

## Detailed description

Site Inspector tells you what a web page actually is — and shows the evidence for every line it prints.

**What it shows**
- **Domain** — web host (platform, DNS provider, mail provider), server network and ASN, country, RDAP registration, contacts found on the page and across the site (emails and phone numbers), and the owner's name when the page names them.
- **Tech** — what the site is built with, from markup and from the response headers: generator, CMS, analytics, CDNs, libraries. Vendor URLs and asset paths are evidence; a bare class name never is.
- **SEO/GEO** — two honest scores out of 100, with the arithmetic shown: every deduction names the row it came from and how to fix it. The GEO half covers what makes a page quotable by AI answers — crawler access in robots.txt, llms.txt, structured data, question headings, freshness, authorship.
- **Schema** — every JSON-LD block, split into its entities, plus a checklist of what this page type should carry (LocalBusiness for a business, FAQPage, breadcrumbs, Service, reviews).
- **Social** — the profiles the page links to, separated from business listings, with search URLs filtered out.
- **Media** — images and videos in two sub-tabs: dimensions, format, real byte size, and per-item open / copy / download. Video files get a real first-frame thumbnail.

**What it does not do**
- No account, no sign-in, no analytics, no telemetry, no crash reporting.
- Nothing is sent anywhere except the lookups the panel shows you: RDAP and DNS-over-HTTPS for the domain you are inspecting, and the site's own pages when you ask it to hunt for contact details. The Open PageRank and IP-geolocation lookups only happen if you switch them on and supply your own key.
- It never modifies the pages you visit. The only thing it injects is the outline that flashes around an element when you click "show on page".

**Permissions, and why**
- `activeTab` + `scripting` — to read the page when you click the toolbar button.
- `storage` — your settings and the cached Tranco ranking list stay in your browser.
- `tabs` — to open the panel in its own window and keep it pointed at the tab you chose.
- `downloads` — the image and video download buttons.
- `sidePanel` — the optional side-panel layout.
- Host access to `rdap.org` and `dns.google` for the registration and DNS sections. `ipwho.is`, Open PageRank and `tranco-list.eu` are **optional** and requested only when you use those features.

**The ranking list** is not bundled: the top-100k Tranco list (~0.9 MB) is downloaded once, when you ask for a rank, and cached locally. Until then the panel simply leaves ranking out.

## Category
Developer Tools

## Notes for the reviewer
The panel reads the current tab's DOM through `scripting.executeScript` on an `activeTab` grant, and renders locally. No remote code of any kind is loaded or evaluated (`eval` and `new Function` appear nowhere in the package). Network access is limited to the hosts listed above. Every network request the extension can make is named on the Options page.
