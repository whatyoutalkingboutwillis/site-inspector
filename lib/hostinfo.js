/**
 * Who hosts this website?
 *
 * Four questions, answered from public records only — no scanning, no probing,
 * no third party asked:
 *
 *   1. platform  — response headers the origin itself sends
 *   2. dns       — the nameservers that answer for the domain
 *   3. email     — MX and SPF: who handles mail for the domain (a strong hint
 *                  about who the owner pays, and often the same company)
 *   4. origin    — whether the real server is visible at all, or masked behind
 *                  a proxy like Cloudflare
 *
 * Everything here is pure: give it strings, get an answer, so the rules can be
 * tested without a network.
 */

/** A header the platform sets, and what it means. */
const HEADER_HOSTS = [
  [/x-vercel/i, "Vercel"],
  [/x-nf-request-id/i, "Netlify"],
  [/x-github-request-id/i, "GitHub Pages"],
  [/x-amz-cf-id|via.*cloudfront|x-cache.*cloudfront/i, "Amazon CloudFront"],
  [/x-amz-request-id|x-amz-id-2/i, "Amazon S3"],
  [/x-azure-ref|x-msedge-ref/i, "Microsoft Azure"],
  [/x-fastly-request-id|x-served-by.*cache-/i, "Fastly"],
  [/x-akamai|x-akamai-request-id/i, "Akamai"],
  [/x-kinsta-cache/i, "Kinsta"],
  [/x-litespeed-cache/i, "LiteSpeed hosting"],
  [/x-powered-by:\s*wp engine/i, "WP Engine"],
  [/x-powered-by:\s*plesk|plesklin/i, "Plesk server"],
  [/x-powered-by:\s*express/i, "Node/Express server"],
  [/x-powered-by:\s*php/i, "PHP server"],
  [/x-shopify/i, "Shopify"],
  [/x-squarespace/i, "Squarespace"],
  [/x-wix|wix/i, "Wix"],
  [/cf-ray|server:\s*cloudflare|cf-cache-status/i, "Cloudflare"],
  [/x-powered-by.*hostinger|hostinger/i, "Hostinger"],
  [/x-powered-by.*hostgator|hostgator/i, "HostGator"],
  [/x-powered-by.*bluehost|bluehost/i, "Bluehost"],
];

/** Nameserver suffix → the company that runs the DNS. */
const NS_HOSTS = [
  [/cloudflare\.com$/i, "Cloudflare"],
  [/domaincontrol\.com$/i, "GoDaddy"],
  [/awsdns-\d+\.(com|net|org)$/i, "Amazon Route 53"],
  [/nsone\.net$|p\d+\.nsone\.net$/i, "NS1"],
  [/wordpress\.com$/i, "WordPress.com"],
  [/wixdns\.net$|wix\.com$/i, "Wix"],
  [/registrar-servers\.com$/i, "Namecheap"],
  [/gandi\.net$/i, "Gandi"],
  [/digitalocean\.com$/i, "DigitalOcean"],
  [/linode\.com$/i, "Linode / Akamai"],
  [/vultr\.com$/i, "Vultr"],
  [/bluehost\.com$/i, "Bluehost"],
  [/hostgator\.com$/i, "HostGator"],
  [/siteground\.(net|com)$/i, "SiteGround"],
  [/kinsta\.com$/i, "Kinsta"],
  [/wpengine\.com$/i, "WP Engine"],
  [/dreamhost\.com$/i, "DreamHost"],
  [/ionos\.(com|de)$|ui-dns\.(com|org|biz|de)$/i, "IONOS"],
  [/secureserver\.net$/i, "GoDaddy"],
  [/hostinger\.[a-z]+$/i, "Hostinger"],
  [/dnsimple\.com$/i, "DNSimple"],
  [/name\.com$/i, "Name.com"],
  [/hover\.com$/i, "Hover"],
  [/dnsmadeeasy\.com$/i, "DNS Made Easy"],
  [/dns\.neustar|ultradns/i, "Neustar / UltraDNS"],
  [/vercel-dns\.com$/i, "Vercel DNS"],
  [/netlify\.com$/i, "Netlify DNS"],
  [/azure-dns\.(com|net|org|info)$/i, "Azure DNS"],
  [/googledomains\.com$|google\.com$/i, "Google Cloud DNS"],
  [/vercel\.com$/i, "Vercel"],
];

/** MX / SPF → who runs the mail. */
const MAIL_HOSTS = [
  [/google\.com$|googlemail\.com$|_spf\.google\.com$/i, "Google Workspace"],
  [/outlook\.com$|protection\.outlook\.com$|microsoft\.com$/i, "Microsoft 365"],
  [/secureserver\.net$|godaddy\.com$/i, "GoDaddy email"],
  [/zoho\.(com|eu|in)$/i, "Zoho Mail"],
  [/ionos\.(com|de)$|1and1\.(com|fr|es)$/i, "IONOS mail"],
  [/emailsrvr\.com$|rackspace\.com$/i, "Rackspace email"],
  [/messagingengine\.com$|fastmail\.com$/i, "Fastmail"],
  [/protonmail\.ch$|proton\.me$/i, "Proton Mail"],
  [/yahoodns\.net$|yahoo\.com$|aol\.com$/i, "Yahoo / AOL"],
  [/privateemail\.com$/i, "Namecheap Private Email"],
  [/tutanota\.(de|com)$/i, "Tuta"],
  [/icloud\.com$/i, "Apple iCloud"],
  [/pphosted\.com$|proofpoint/i, "Proofpoint"],
  [/mimecast\.com$/i, "Mimecast"],
  [/mailgun\.org$|mailgun\.com$/i, "Mailgun"],
  [/sendgrid\.net$/i, "SendGrid"],
  [/bpmsend\.com$/i, "GoDaddy (outbound)"],
  [/shopifyemail\.com$/i, "Shopify email"],
  [/wix\.com$/i, "Wix email"],
  [/squarespace\.com$/i, "Squarespace email"],
];

/** DNS answers arrive in presentation form: "10 aspmx.l.google.com." */
const cleanName = (value) => String(value || "").trim()
  .replace(/^\d+\s+/, "")          // MX priority
  .replace(/\.$/, "")              // trailing root dot
  .replace(/^https?:\/\//i, "")
  .split("/")[0];

/** Where each company's own site is, so a name in the panel can be a link. */
export const PROVIDER_URLS = {
  "Cloudflare": "https://www.cloudflare.com/",
  "GoDaddy": "https://www.godaddy.com/",
  "GoDaddy email": "https://www.godaddy.com/email",
  "Amazon Route 53": "https://aws.amazon.com/route53/",
  "Amazon CloudFront": "https://aws.amazon.com/cloudfront/",
  "Amazon S3": "https://aws.amazon.com/s3/",
  "NS1": "https://ns1.com/",
  "WordPress.com": "https://wordpress.com/",
  "Wix": "https://www.wix.com/",
  "Namecheap": "https://www.namecheap.com/",
  "Gandi": "https://www.gandi.net/",
  "DigitalOcean": "https://www.digitalocean.com/",
  "Linode / Akamai": "https://www.linode.com/",
  "Vultr": "https://www.vultr.com/",
  "Bluehost": "https://www.bluehost.com/",
  "HostGator": "https://www.hostgator.com/",
  "SiteGround": "https://www.siteground.com/",
  "Kinsta": "https://kinsta.com/",
  "WP Engine": "https://wpengine.com/",
  "DreamHost": "https://www.dreamhost.com/",
  "IONOS": "https://www.ionos.com/",
  "Hostinger": "https://www.hostinger.com/",
  "DNSimple": "https://dnsimple.com/",
  "Name.com": "https://www.name.com/",
  "Hover": "https://hover.com/",
  "DNS Made Easy": "https://dnsmadeeasy.com/",
  "Neustar / UltraDNS": "https://www.home.neustar/",
  "Vercel DNS": "https://vercel.com/",
  "Netlify DNS": "https://www.netlify.com/",
  "Azure DNS": "https://azure.microsoft.com/products/dns",
  "Google Cloud DNS": "https://cloud.google.com/dns",
  "Vercel": "https://vercel.com/",
  "Netlify": "https://www.netlify.com/",
  "GitHub Pages": "https://pages.github.com/",
  "Fastly": "https://www.fastly.com/",
  "Akamai": "https://www.akamai.com/",
  "Microsoft Azure": "https://azure.microsoft.com/",
  "LiteSpeed hosting": "https://www.litespeedtech.com/",
  "Plesk server": "https://www.plesk.com/",
  "Shopify": "https://www.shopify.com/",
  "Squarespace": "https://www.squarespace.com/",
  "Google Workspace": "https://workspace.google.com/",
  "Microsoft 365": "https://www.microsoft.com/microsoft-365",
  "Zoho Mail": "https://www.zoho.com/mail/",
  "IONOS mail": "https://www.ionos.com/email/",
  "Rackspace email": "https://www.rackspace.com/email-hosting",
  "Fastmail": "https://www.fastmail.com/",
  "Proton Mail": "https://proton.me/mail",
  "Yahoo / AOL": "https://www.yahoo.com/",
  "Namecheap Private Email": "https://www.namecheap.com/hosting/email/",
  "Tuta": "https://tuta.com/",
  "Apple iCloud": "https://www.icloud.com/",
  "Proofpoint": "https://www.proofpoint.com/",
  "Mimecast": "https://www.mimecast.com/",
  "Mailgun": "https://www.mailgun.com/",
  "SendGrid": "https://sendgrid.com/",
  "Shopify email": "https://www.shopify.com/email-marketing",
  "Wix email": "https://www.wix.com/",
  "Squarespace email": "https://www.squarespace.com/email-marketing",
};

/** A name from this module → a link. Unknown names fall back to a search. */
export function providerUrl(name) {
  const n = String(name || "").trim();
  if (!n) return "";
  if (PROVIDER_URLS[n]) return PROVIDER_URLS[n];
  return "https://duckduckgo.com/?q=" + encodeURIComponent(n + " hosting company");
}

/** Handy canonical lookups, so a row can always point somewhere real. */
export const ipUrl = (ip) => (ip ? "https://duckduckgo.com/?q=" + encodeURIComponent(ip + " whois") : "");
export const asnUrl = (asn) => (asn ? "https://bgp.tools/as/" + String(asn).replace(/[^0-9]/g, "") : "");
export const rdapUrl = (domain) => (domain ? "https://rdap.org/domain/" + encodeURIComponent(domain) : "");

const matchIn = (table, values) => {
  for (const raw of values || []) {
    const v = cleanName(raw);
    if (!v) continue;
    for (const [re, name] of table) if (re.test(v)) return { name, value: v };
  }
  return null;
};

/** Platform names hinted by response headers (in priority order). */
export function hostFromHeaders(headers) {
  const flat = [];
  for (const [k, v] of Object.entries(headers || {})) {
    const val = Array.isArray(v) ? v.join(", ") : String(v == null ? "" : v);
    flat.push(`${k}: ${val}`);
  }
  const out = [];
  for (const [re, name] of HEADER_HOSTS) {
    const hit = flat.find((line) => re.test(line));
    if (hit && !out.some((o) => o.name === name)) out.push({ name, evidence: hit });
  }
  return out;
}

/** DNS provider from the domain's nameservers. */
export function hostFromNameservers(nameservers) {
  return matchIn(NS_HOSTS, nameservers);
}

/** Mail provider from MX hosts and SPF includes. */
export function hostFromMail(mxRecords, txtRecords) {
  const mx = matchIn(MAIL_HOSTS, mxRecords);
  if (mx) return { ...mx, via: "MX" };
  // an SPF record is a whole sentence ("v=spf1 include:_spf.google.com ~all"),
  // so the hostnames have to be pulled out of it before they can be matched
  const spf = (txtRecords || []).filter((t) => /v=spf1/i.test(String(t)));
  const spfHosts = spf
    .flatMap((t) => String(t).match(/(?:include|a|mx|redirect)[:=][^\s]+/gi) || [])
    .map((token) => token.replace(/^[^:=]+[:=]/i, "").replace(/^https?:\/\//i, "").split("/")[0]);
  const fromSpf = matchIn(MAIL_HOSTS, spfHosts);
  if (fromSpf) return { ...fromSpf, via: "SPF" };
  return null;
}

/**
 * Everything the section shows. `server` is the { asn, org, cc } the server
 * lookup already produced; `platforms` is the header hints.
 */
export function describeHost(input) {
  // a default parameter only covers undefined — null reached the body and threw
  const { nameservers = [], mxRecords = [], txtRecords = [], headers = {}, server = null } = input || {};
  const platforms = hostFromHeaders(headers);
  const proxy = platforms.find((p) => /cloudflare|cloudfront|fastly|akamai|netlify|vercel/i.test(p.name)) || null;
  const dns = hostFromNameservers(nameservers);
  const mail = hostFromMail(mxRecords, txtRecords);
  const hasMx = (mxRecords || []).some((m) => String(m || "").trim());

  const lines = [];
  if (platforms.length) {
    lines.push({
      label: "Platform",
      value: platforms.map((p) => p.name).join(", "),
      evidence: platforms[0].evidence,
    });
  } else {
    lines.push({ label: "Platform", value: server && server.org ? server.org : "not identifiable from the response", evidence: "" });
  }

  if (proxy && server) {
    lines.push({
      label: "Origin server",
      value: `masked — traffic is answered by ${proxy.name}, so the machine behind it is not visible`
        + (server.asn ? ` (edge AS${server.asn}${server.org ? `, ${server.org}` : ""})` : ""),
      evidence: proxy.evidence,
    });
  } else if (server && (server.asn || server.org)) {
    lines.push({
      label: "Origin server",
      value: `${server.org || "unnamed network"}${server.asn ? ` · AS${server.asn}` : ""}${server.cc ? ` · ${server.cc}` : ""}`,
      evidence: "",
    });
  } else {
    lines.push({ label: "Origin server", value: "not resolved — no address record for this host", evidence: "" });
  }

  lines.push({
    label: "DNS",
    value: dns ? `${dns.name} (${dns.value})` : (nameservers.length ? `unrecognised: ${nameservers.slice(0, 2).join(", ")}` : "no nameservers returned"),
    evidence: dns ? dns.value : "",
  });

  lines.push({
    label: "Email",
    value: mail ? `${mail.name} (via ${mail.via})`
      : hasMx ? `an unrecognised mail host: ${mxRecords.slice(0, 2).join(", ")}`
        : "no MX records — the domain cannot receive email",
    evidence: mail ? mail.value : "",
  });

  for (const line of lines) {
    if (line.label === "Platform") line.href = line.value && !/not identifiable/i.test(line.value) ? providerUrl(line.value.split(",")[0].trim()) : "";
    if (line.label === "DNS") line.href = dns ? providerUrl(dns.name) : "";
    if (line.label === "Email") line.href = mail ? providerUrl(mail.name) : "";
    if (line.label === "Origin server") line.href = proxy ? providerUrl(proxy.name) : (server && server.asn ? asnUrl(server.asn) : "");
  }

  return {
    platform: platforms[0] ? platforms[0].name : null,
    proxy: proxy ? proxy.name : null,
    originMasked: !!(proxy && server),
    dns: dns ? dns.name : null,
    mail: mail ? mail.name : null,
    hasMx,
    lines,
  };
}
