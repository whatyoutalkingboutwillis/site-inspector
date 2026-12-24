# Site Inspector

![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white)
![Chromium](https://img.shields.io/badge/Chromium-Chrome%20%C2%B7%20Edge%20%C2%B7%20Brave%20%C2%B7%20Vivaldi-blue)
![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial-blue)

One local extension that replaces most of the SEO/domain extensions in Vivaldi — with **no
telemetry, no accounts, and no middleman servers**. Everything runs on the page you're looking
at, on your machine.

It also paints the **toolbar icon with the flag of the country the current site's server
network belongs to** — the thing the "IP Domain Country Flag" extension does, but resolved
through DNS instead of a vendor backend — and scores the domain you are on.

**Where it opens.** The toolbar icon opens the **dropdown** — the action popup — and the document
asks for 640×1000. Browsers cap action popups (Chromium documents 800×600), so whatever is
actually granted is printed in the panel's footer as `v0.6.0 · popup 640×600`; that footer is the
only honest way to know a popup's real size, because a popup cannot be opened without a toolbar.

When the dropdown is too small, the **⤢ button** opens the same panel bigger — by default in its
own window placed where the dropdown sits (top-right, under the toolbar, no tab bar or address
bar, size remembered). Settings → *Where ⤢ opens it* switches that destination to the browser's
**docked side panel** (full window height, stays open while you browse, re-scans as you switch
tabs) or a **full tab**.

Implementation notes: `panel.html` (dropdown), `sidepanel.html` (docked) and `mode=window` differ
only by a body class, because the panel's chrome — header, tabs, panes, footer — is built in
`panel.js`. `background.js` explicitly calls `sidePanel.setPanelBehavior({openPanelOnActionClick:
false})` on startup: that flag persists in the profile, so a build that once routed the click to
the side panel would keep hijacking the click after the popup is restored.

```
┌──────────────────────────────────────────────┐
│ SI  Site Inspector            host/path   ⟳  │
├──────────────────────────────────────────────┤
│ Page │ Structured │ Tech │ Domain │ Images   │
├──────────────────────────────────────────────┤
│ OK   Title      58 chars — …                 │
│ WARN Meta desc  26 chars — …                 │
│ OK   H1         1 × — …                      │
│ BAD  HTTPS      no — plain http              │
│ …                                            │
└──────────────────────────────────────────────┘
```

## Install (Vivaldi / Chrome / Edge)

1. Open `vivaldi://extensions` (or `chrome://extensions`)
2. Enable **Developer mode** (top right)
3. **Load unpacked** → select this folder: `~/extension-dev/site-inspector`

No build step — it's plain files. After editing code, press the reload icon on the
extensions page.

## Permissions — and why

| Permission | Why it's needed |
|---|---|
| `activeTab` | Read the current tab's DOM, only when you click the toolbar icon |
| `scripting` | Inject the collector function into that one tab |
| `downloads` | Save selected images from the Images pane |
| `storage` | Remember your settings (flag mode, optional API key) |
| `tabs` | Know which site the active tab is on, so the flag icon can follow you |
| `sidePanel` | Put the panel in the browser's docked side panel instead of a 600 px popup |
| host: `rdap.org`, `dns.google` | Domain pane lookups; also the flag's DNS queries |
| *optional* host: `ipwho.is` | Only if you enable server-location lookups |
| *optional* host: `openpagerank.keywordseverywhere.com` | Only if you add an API key; the permission is given back if you clear the key |
| *optional* host: `tranco-list.eu` | Only if you press **Download the Tranco top-100k** in the panel's Ranking card; one request, cached in the browser |

There is **no `<all_urls>`**, no remote code, and no analytics. Page content never leaves the
machine: the flag and Domain features exchange DNS records and (only when you opt in) an IP
address with the services listed above.

## The five panes

| Pane | What it checks |
|---|---|
| **Page** | Title, meta description, H1 count, heading-order jumps, canonical, robots (flags `noindex`), viewport, lang, HTTPS + mixed content, word count, DOM size, Open Graph/Twitter, links, images, JSON-LD summary — plus the full heading outline. Every countable finding expands to **name its culprits** — the actual image files, the invalid JSON-LD block with its parse error, each heading jump — and where an element can be pointed at, a **show on page** button scrolls to it and outlines it in the live page |
| **Structured** | Every `application/ld+json` block: parsed, types extracted, invalid blocks flagged with the parse error, pretty-printed |
| **Tech** | ~100 local fingerprints across CMS, site generators (Astro, Next.js, Nuxt, Gatsby, Vite…), frameworks, analytics, advertising pixels, payments, security, CDNs, hosting and SEO plugins. Each finding carries the evidence that matched, its **version** where the site publishes one, and a **"possible"** label when only weak signals matched — a technology is reported on strong evidence or two independent weak signals, never on a single substring. The DOM is only half the picture: the page's own **HTTP response headers** are read too (one `HEAD` request, cookies omitted), which is where the web server, the CDN and the host live (`server: cloudflare`, `cf-ray`, `x-powered-by`, `x-vercel-id`, HSTS/CSP) |
| **Contacts** | Two halves, both labelled by source. *Published on this page*: the organisation card from the site's own markup — name, phone, email, full postal address — plus every `mailto:`/`tel:` on the page and any address printed as plain text or hidden behind Cloudflare's `data-cfemail` obfuscation. *Emails found on the site*: a business publishes more addresses across its own pages than on the one you happen to be reading. The panel reads the site's own **sitemap.xml** (falling back to `sitemap_index.xml` / `wp-sitemap.xml`) instead of guessing paths, ranks the pages it lists — contact first, then about/team, then terms/privacy/legal/FAQ — skips blog and date archives, and reads up to **six** pages (same origin only, cookies omitted, once per scan). A **terms page** is included deliberately: that is where owners print their own address. **Every address it knows about is listed**, including the ones published on the page itself (labelled *this page*), each with a clickable source page; the lines under the list name the pages checked (clickable), whether the site's sitemap supplied them, and any page that refused to load. Footer and navigation links are collected first, so pages linked only from the footer — terms, privacy, legal — are not lost behind the link cap. Platform noise — `sentry.io`, `wixpress`, placeholder domains, `no-reply@`, file-like matches — is filtered out. *Registry record (RDAP)*: the entities the registry actually publishes (registrar, abuse desk, and the registrant when it is not redacted), with a plain statement of how many registrant fields were withheld and why. On most commercial domains the site's own markup is the only free source for a phone number, because registries redact registrant contact data under ICANN policy. |
| **Domain** | **Age** band first: `Age 11 years, 0 months, 22 days · since 10/16/2015`, computed from the RDAP registration date (green once the domain is over a year old, amber while it is new). **Server**: IPv4 **and** IPv6 addresses, reverse DNS (PTR) — printing "no PTR record" rather than a blank row, network (ASN + organisation), network country with flag, per-family prefixes, registry, extra `IPv6 network`/`IPv6 country` rows when the v6 block belongs to a different ASN than the v4 — and optional city/region. **Ranking**: Tranco rank + 0-100 popularity score (computed locally) and an optional Open PageRank score. **Registration**: RDAP (registrar, status, dates, nameservers, renewal countdown). **DNS**: A, AAAA, NS, MX, TXT |
| **Social** | Every social profile the site publishes — from its own links and its `sameAs` structured data — each with a monogram badge in the platform's colour, the handle, and the address as a link. Share/dialog URLs (`facebook.com/sharer`, `twitter.com/intent`, `/pin/`, `/watch`) are recognised as *not* profiles; 20 platforms covered including Yelp, Google Business Profile, Nextdoor, Houzz and Angi |
| **Images** | Every image on the page as a large thumbnail that **opens the full image in a new tab**, with per-image **copy address / download / open** actions, its **dimensions, format and real file size** (read from the browser's own resource timing — no extra request), missing-alt and 1×1-pixel flags, select-all/none, and bulk download |

## What it replaces

| Your Vivaldi extension | Site Inspector |
|---|---|
| SEOMarkup Structured Data Schema Inspector | **Structured** pane |
| CMS Detect | **Tech** pane |
| Image Downloader | **Images** pane |
| Domo · Website Info · Lookup (domain parts) | **Domain** pane (DNS + RDAP) |
| IP Address and Domain Information · IP Domain Country Flag | **Toolbar flag** + Server section (network country via DNS; optional server location via ipwho.is) |
| AI SEO & GEO Site Audit · OnPageSEO.ai · Sorank (audit parts) | **Page** pane (the local 80%; no AI/cloud half) |
| Lighthouse | not replaced — Google's own, local; or `npx lighthouse <url>` |
| Hard Refresh | not needed — `Ctrl+Shift+R` exists |

## Toolbar flag

The toolbar icon becomes the flag of the country owning the server's network: `example.com` →
🇺🇸 US (Cloudflare), a German-hosted site → 🇩🇪. Hovering the icon shows the provider, country
and IP.

Two modes, switchable in the settings (right-click the icon → Options):

| Mode | Source | Trade-off |
|---|---|---|
| **Network country** (default) | A record + Team Cymru ASN TXT via `dns.google` | DNS only — no third party learns the IP. Shows where the *network* is registered (a CDN's home country). |
| **Server location** | `ipwho.is` | Where the hardware actually sits (e.g. an Akamai node in Frankfurt). Sends each new site's IP to ipwho.is. |

Results are cached per host for 6 h. Turn the whole feature off in the settings and no
background lookups happen at all. If no emoji font is present, the icon falls back to a
two-letter country tile.

## Ranking (and why there is no "PR" number)

The classic Google PageRank number is not public any more — anything claiming to show it is
either a third-party estimate or a guess. Two numbers instead, each labelled honestly:

- **Tranco rank** — the research-grade top-**1,000,000** domain list (Crux / Farsight /
  Majestic / Radar / Umbrella data). It is not shipped: the top-100k (~0.9 MB) is downloaded
  once from tranco-list.eu when you press the button in the Ranking card, cached in the
  browser, and looked up locally and instantly from then on: `example.com` → #179,
  `ups.com` → #658. Log-scaled score to 0-100.
- **Open PageRank** *(optional)* — a real third-party 0-10 authority score, a global rank and a
  monthly trend line, with **hundreds of millions of domains** indexed, i.e. it can score the
  small sites Tranco stops at. Off by default; the extension asks for the host permission only
  when you add a key, and gives it back when you clear it.

### Getting an Open PageRank key (optional, ~2 minutes)

1. Sign in at [openpagerank.keywordseverywhere.com](https://openpagerank.keywordseverywhere.com/)
   with a Keywords Everywhere account (free to create).
2. Open the **Open Page Rank** tab and create an API key — it looks like `opr_live_…`.
3. Paste it into the extension settings and press **Test key**; the page scores `example.com`
   live and tells you whether the key works.
4. Set your IPv4 address on the account page. **A free key is bound to one address** — from any
   other network the API answers `403 address_error`, which the panel explains in place.

Free tier: 30,000 domains a month, 60 requests a minute. The extension asks for at most one
request per domain per 24 h (results are cached in `chrome.storage.local`), so normal browsing
uses a few dozen of that allowance.

Migrating note: Open PageRank moved off `openpagerank.com` during 2026 (bearer auth, `opr_live_`
keys) and keys from the old DomCop store stopped working on 30 September 2026. The client
speaks the current API — `POST /v1/domains/bulk` with a JSON body (a `GET` on that path answers
`405 Method GET not allowed … Allowed: POST`, verified against the live service) — and falls
back to the legacy `/api/v1.0/getPageRank` shape if that path ever moves again.

The settings page sanity-checks the key format before spending a request: keys start with
`opr_live_`, and a plain hex string (the Keywords Everywhere sign-in key) is named as such
instead of being sent to the API to fail.

**If another tool shows your site 7/100 and this one shows nothing:** that tool is scoring a
proprietary dataset that reaches far below the public lists. Tranco and Cisco Umbrella (checked
both) simply do not contain `concretecutting.miami` in their top 1M — the honest answer is "not
in any public top-1M list", not a fabricated zero. Use the Site Inspector score for a number
that works at any size, and add an Open PageRank key if you want a third-party one.

`python3 tools/update-tranco.py` can still build the full top-1M list into `data/tranco.txt.gz`
(defaults to 1M); the extension no longer reads that file at runtime — it fetches and caches
its own copy.

## Privacy notes

- The pages you visit are **never** sent anywhere. The collector reads the DOM locally and
  the data stays inside the popup.
- No extension analytics, no update pings, no remote config.
- The Domain pane tells the two services the domain you asked about — the same information
  DNS/RDAP inherently involves. If you don't want that, don't open that tab.
- Fingerprints are compiled into `lib/fingerprints.js` — auditable, editable, yours.

## Tests

The gate is self-contained — the suites are vendored in `tests/` and run against this repo's
own `lib/` and fixtures, so a fresh clone verifies itself with one command:

```bash
bash tools/verify.sh
```

On the first run, if `node_modules` is missing, the gate installs its dev dependencies itself
(`npm install --no-save --no-audit --no-fund` — `jsdom` for the DOM suites, `ws` for the CDP
harnesses). Nothing under `node_modules/` is ever committed. The gate exits 0 only when every
suite passes, and prints `VERIFIED — safe to load`.

`test_serverinfo.mjs` runs last as **advisory**: it makes live DNS lookups (dns.google, Team
Cymru) and the upstream services rate-limit and answer empty roughly a third of the time, so
its result is reported but never fails the gate.

A single suite runs the same way: `node tests/test_collect.mjs` (jsdom against the fixture page
— 60+ assertions).

The heavier end-to-end harness — real headless Chromium driving a throwaway `ext-test` copy of
the extension with extra host permissions, so it can click through the panel without a toolbar —
is a dev-only tool that lives outside this repo in the shared `~/extension-dev/tests` tree. The
gate above does not need it. Screenshots land in `/tmp/si-shots`.

## Layout

```
site-inspector/
├── manifest.json          MV3, minimal + optional permissions
├── background.js          service worker — paints the toolbar flag
├── panel.html/.css/.js    the popup UI (ES module)
├── options.html/.css/.js  settings page
├── lib/
│   ├── collect.js         injected into the page — DOM reads only
│   ├── fingerprints.js    the local tech table
│   ├── domain.js          RDAP + DNS primitives
│   ├── serverinfo.js      ASN/country, flag emoji, Tranco, geo, Open PageRank
│   └── settings.js        stored settings
├── data/                  Tranco meta (the list itself is fetched on first use)
├── tests/                 the gate's suites + fixtures, run by tools/verify.sh
├── tools/
│   ├── verify.sh          syntax + manifest + every vendored suite
│   └── update-tranco.py   builds the optional offline top-1M index
├── package.json           dev-only: ES-module marker + jsdom/ws devDependencies
└── icons/
```

## Updating an already-loaded copy

After code changes: `vivaldi://extensions` → the Site Inspector card → **↻ reload**. If a
release adds permissions (like 0.2.0 adding `tabs`/`storage` and the service worker), Vivaldi
may show the card as disabled with an *Enable* button — accept it once.

0.3.0 replaced the 100k Tranco index with the 1M one; since 0.52 the list is downloaded on
first use (~0.9 MB, cached in the browser) instead of shipped, so the extension folder is
~430 KB — all code, no data.

## Limits

- Can't inspect `chrome://` / `vivaldi://` pages, the web store, or the PDF viewer — no DOM.
- Bulk download is capped at 100 images per click.
- The fingerprint table covers ~75 common products; add your own entries to
  `lib/fingerprints.js` (format: `fp("Name", "Category", { html: ["marker"], script: [...] })`).
