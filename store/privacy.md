# Site Inspector — Privacy Policy

_Last updated: 7 November 2026_

Site Inspector is a local page-inspection tool. **It collects nothing about you and sends nothing to the developer.**

## What is stored, and where

All of it stays in your own browser profile:

- **Settings** (theme, panel layout, flags) in `chrome.storage.local`.
- **Your Open PageRank API key**, if you enter one, in `chrome.storage.local`. It is sent only to `openpagerank.keywordseverywhere.com`, the service that issued it.
- **The Tranco ranking list**, if you download it, in IndexedDB.
- Nothing else. There is no account, no identifier, no telemetry, no crash reporting, and no analytics of any kind.

## What leaves your machine, and when

Only what you ask for, and only to the service that answers it:

| When | Where | What is sent |
|---|---|---|
| You inspect a page's domain | `rdap.org` | the domain name, to fetch its public registration record |
| You inspect a page's domain | `dns.google` | the domain name, for public DNS records (DNS-over-HTTPS) |
| You open the Contacts section | the site you are inspecting | a request for its own pages (e.g. `/contact`), with cookies omitted |
| You press Download next to a video or image | the site you are inspecting | a request for that file, through the browser's own downloader |
| You turn on IP geolocation (off by default) | `ipwho.is` | your public IP address, to look up the city and country |
| You turn on Open PageRank (off by default) | `openpagerank.keywordseverywhere.com` | the domain and your API key, to fetch its rank |
| You download the ranking list | `tranco-list.eu` | nothing but the request itself |

The developer of this extension operates no servers and receives no data. There is nothing to hand to a third party, because nothing is collected.

## What is not done

- No browsing history is recorded, transmitted, or stored.
- No page content is transmitted to the developer, or to anyone other than the service named in the table above.
- No advertising, no profiling, no data sale.
- No remote code is loaded or executed.

## Removing your data

Uninstall the extension, or clear its storage from `chrome://extensions` → Site Inspector → Details. Both remove every item listed above immediately, since all of it lives in your browser profile.

## Contact

Raidel Rodriguez — the developer. Questions about this policy can be raised through the store listing's support channel.
