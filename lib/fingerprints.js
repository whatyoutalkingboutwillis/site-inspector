/**
 * Local technology fingerprints — no network, no remote list, no updates phone
 * home. Everything is matched against signals already present in the page:
 * the HTML source, script/link URLs, meta tags and cookie names.
 *
 * EVIDENCE RULES (the point of this file):
 *   strong → a marker that is effectively unique to that product. One match
 *            is enough to report it.
 *   weak   → a substring that can appear by accident: a legacy asset path in an
 *            old post, "wordpress" in a blog link, "astro" in a colour name.
 *            Weak signals only count when TWO of them match.
 *
 * Why the split exists: one leftover "sites/default/files" URL made a
 * WordPress-built site report Drupal, and a bare "seopress" substring claimed a
 * WordPress SEO plugin on an Astro site. A wrong row is worse than a missing
 * one — the owner reads it as the tool guessing.
 *
 * `version: true` extracts a version from the generator meta tag when the
 * product writes one (Astro and WordPress do), or from the matched script URL.
 */

/**
 * Where each technology lives. Clicking a row in the Tech tab opens this when we
 * know it, the asset we actually matched when we do not, and a search as the
 * last resort — every row is clickable either way.
 */
export const TECH_URLS = {
  "WordPress": "https://wordpress.org",
  "Drupal": "https://www.drupal.org",
  "Joomla": "https://www.joomla.org",
  "TYPO3": "https://typo3.org",
  "Craft CMS": "https://craftcms.com",
  "Webflow": "https://webflow.com",
  "Ghost": "https://ghost.org",
  "Squarespace": "https://www.squarespace.com",
  "Wix": "https://www.wix.com",
  "HubSpot CMS": "https://www.hubspot.com",
  "Astro": "https://astro.build",
  "Next.js": "https://nextjs.org",
  "Nuxt": "https://nuxt.com",
  "Gatsby": "https://www.gatsbyjs.com",
  "Jekyll": "https://jekyllrb.com",
  "Hugo": "https://gohugo.io",
  "Vite": "https://vite.dev",
  "Shopify": "https://www.shopify.com",
  "WooCommerce": "https://woocommerce.com",
  "Magento": "https://business.adobe.com/products/magento/magento-commerce.html",
  "BigCommerce": "https://www.bigcommerce.com",
  "PrestaShop": "https://www.prestashop.com",
  "React": "https://react.dev",
  "Vue.js": "https://vuejs.org",
  "Angular": "https://angular.dev",
  "Svelte": "https://svelte.dev",
  "Alpine.js": "https://alpinejs.dev",
  "htmx": "https://htmx.org",
  "jQuery": "https://jquery.com",
  "jQuery Migrate": "https://github.com/jquery/jquery-migrate",
  "Bootstrap": "https://getbootstrap.com",
  "Tailwind CSS": "https://tailwindcss.com",
  "GSAP": "https://gsap.com",
  "Swiper": "https://swiperjs.com",
  "Lodash": "https://lodash.com",
  "Font Awesome": "https://fontawesome.com",
  "Google Analytics 4 / gtag": "https://developers.google.com/analytics",
  "Google Tag Manager": "https://tagmanager.google.com",
  "Meta Pixel": "https://www.facebook.com/business/tools/meta-pixel",
  "Hotjar": "https://www.hotjar.com",
  "Microsoft Clarity": "https://clarity.microsoft.com",
  "Matomo": "https://matomo.org",
  "Plausible": "https://plausible.io",
  "Fathom": "https://usefathom.com",
  "Sentry": "https://sentry.io",
  "Stripe": "https://stripe.com",
  "PayPal": "https://www.paypal.com",
  "Square": "https://squareup.com",
  "reCAPTCHA": "https://www.google.com/recaptcha/about/",
  "Cloudflare Turnstile": "https://www.cloudflare.com/products/turnstile/",
  "hCaptcha": "https://www.hcaptcha.com",
  "Cloudflare": "https://www.cloudflare.com",
  "Cloudflare CDN": "https://www.cloudflare.com",
  "Cloudflare Pages": "https://pages.cloudflare.com",
  "Cloudflare Browser Insights": "https://www.cloudflare.com/web-analytics/",
  "Cloudflare Web Analytics": "https://www.cloudflare.com/web-analytics/",
  "CloudFront": "https://aws.amazon.com/cloudfront/",
  "CloudFront / S3": "https://aws.amazon.com/cloudfront/",
  "Amazon S3": "https://aws.amazon.com/s3/",
  "Fastly": "https://www.fastly.com",
  "Akamai": "https://www.akamai.com",
  "jsDelivr": "https://www.jsdelivr.com",
  "unpkg": "https://unpkg.com",
  "Netlify": "https://www.netlify.com",
  "Vercel": "https://vercel.com",
  "GitHub Pages": "https://pages.github.com",
  "nginx": "https://nginx.org",
  "Apache": "https://httpd.apache.org",
  "LiteSpeed": "https://www.litespeedtech.com",
  "Microsoft IIS": "https://www.iis.net",
  "Caddy": "https://caddyserver.com",
  "PHP": "https://www.php.net",
  "ASP.NET": "https://dotnet.microsoft.com/apps/aspnet",
  "Express": "https://expressjs.com",
  "Yoast SEO": "https://yoast.com",
  "Rank Math": "https://rankmath.com",
  "All in One SEO": "https://aioseo.com",
  "SEOPress": "https://www.seopress.org",
  "Google Site Kit": "https://sitekit.withgoogle.com",
  "Google Ads / remarketing": "https://ads.google.com",
  "LinkedIn Insight": "https://www.linkedin.com/help/lms/answer/a417772",
  "TikTok Pixel": "https://business.tiktok.com",
  "Intercom": "https://www.intercom.com",
  "Zendesk": "https://www.zendesk.com",
  "Crisp": "https://crisp.chat",
  "Tidio": "https://www.tidio.com",
  "Mailchimp": "https://mailchimp.com",
  "Segment": "https://segment.com",
  "Mixpanel": "https://mixpanel.com",
  "Open Graph": "https://ogp.me",
  "Twitter Card": "https://developer.x.com/en/docs/twitter-for-websites/cards/overview/abouts-cards",
  "DMCA badge": "https://www.dmca.com",
  "HSTS": "https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security",
  "Content-Security-Policy": "https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP",
  "YouTube embed": "https://www.youtube.com",
  "Vimeo embed": "https://vimeo.com",
};

function fp(name, category, opts = {}) {
  return {
    name,
    category,
    strong: opts.strong || {},
    weak: opts.weak || {},
    version: !!opts.version,
  };
}

/**
 * Headers seen in the page's own HTTP response. The DOM can never show these,
 * and they are where a whole class of technologies lives: the web server, the
 * CDN, the language runtime, the host. Matched against a plain lowercase object
 * so `techFromHeaders()` is pure and unit-testable.
 */
export const HEADER_FINGERPRINTS = [
  { name: "Cloudflare", category: "CDN", header: "server", matches: ["cloudflare"] },
  { name: "Cloudflare", category: "CDN", header: "cf-ray", any: true },
  { name: "Cloudflare", category: "CDN", header: "cf-cache-status", any: true },
  { name: "Netlify", category: "Hosting", header: "x-nf-request-id", any: true },
  { name: "Vercel", category: "Hosting", header: "x-vercel-id", any: true },
  { name: "Shopify", category: "E-commerce", header: "x-shopify-stage", any: true },
  { name: "Shopify", category: "E-commerce", header: "x-shopid", any: true },
  { name: "GitHub Pages", category: "Hosting", header: "server", matches: ["github.com"] },
  { name: "Amazon S3", category: "Hosting", header: "server", matches: ["amazons3"] },
  { name: "CloudFront", category: "CDN", header: "x-amz-cf-id", any: true },
  { name: "Fastly", category: "CDN", header: "x-served-by", matches: ["fastly"] },
  { name: "Akamai", category: "CDN", header: "server", matches: ["akamaighost"] },
  { name: "nginx", category: "Server", header: "server", matches: ["nginx"] },
  { name: "Apache", category: "Server", header: "server", matches: ["apache"] },
  { name: "LiteSpeed", category: "Server", header: "server", matches: ["litespeed"] },
  { name: "Microsoft IIS", category: "Server", header: "server", matches: ["iis", "microsoft-httpapi"] },
  { name: "Caddy", category: "Server", header: "server", matches: ["caddy"] },
  { name: "PHP", category: "Server", header: "x-powered-by", matches: ["php"], version: true },
  { name: "ASP.NET", category: "Server", header: "x-powered-by", matches: ["asp.net"], version: true },
  { name: "Express", category: "Server", header: "x-powered-by", matches: ["express"] },
  { name: "Next.js", category: "Site generator", header: "x-powered-by", matches: ["next.js"], version: true },
  { name: "Drupal", category: "CMS", header: "x-generator", matches: ["drupal"] },
  { name: "WordPress", category: "CMS", header: "x-pingback", any: true },
  { name: "HSTS", category: "Security", header: "strict-transport-security", any: true },
  { name: "Content-Security-Policy", category: "Security", header: "content-security-policy", any: true },
];

/** Which technologies the response headers reveal. Pure: pass a plain object. */
export function techFromHeaders(headers) {
  const get = (name) => String((headers || {})[name] || "").toLowerCase();
  const out = [];
  const seen = new Set();
  for (const rule of HEADER_FINGERPRINTS) {
    const value = get(rule.header);
    if (!value) continue;
    if (!rule.any && !(rule.matches || []).some((m) => value.includes(m))) continue;
    const version = rule.version ? ((value.match(/[\d]+(?:\.[\d]+){1,3}/) || [])[0] || "") : "";
    if (seen.has(rule.name)) continue;
    seen.add(rule.name);
    out.push({
      name: rule.name,
      category: rule.category,
      version,
      confidence: "solid",
      evidence: [`header: ${rule.header}: ${value.slice(0, 60)}`],
      from: "headers",
    });
  }
  return out;
}

export const FINGERPRINTS = [
  // ---------------------------------------------------------------- CMS
  fp("WordPress", "CMS", {
    strong: { html: ["wp-content/", "wp-includes/"], meta: ["wordpress"], link: ["wp-json"], cookie: ["wordpress_", "wp-settings-"] },
    version: true,
  }),
  fp("Drupal", "CMS", {
    strong: { html: ["drupal-settings-json", "/core/misc/drupal.js", "data-drupal-"], meta: ["drupal"] },
    weak: { html: ["sites/default/files"] },   // a legacy image URL is not a CMS
    version: true,
  }),
  fp("Joomla", "CMS", {
    strong: { html: ["/components/com_", "joomla-script-options"], meta: ["joomla"] },
    weak: { html: ["joomla"] },
  }),
  fp("TYPO3", "CMS", { strong: { html: ["typo3temp/", "typo3conf/"], meta: ["typo3"] } }),
  fp("Craft CMS", "CMS", { strong: { html: ["/cpresources/"], cookie: ["craftsessionid"] }, weak: { html: ["craftcms"] } }),
  fp("Webflow", "CMS", { strong: { html: ["assets.website-files.com", "webflow.js"], meta: ["webflow"] } }),
  fp("Ghost", "CMS", { strong: { meta: ["ghost"], html: ["ghost.org/assets"] }, weak: { html: ["ghost-"] } }),
  fp("Squarespace", "CMS", { strong: { html: ["static1.squarespace.com", "squarespace-cdn.com"] } }),
  fp("Wix", "CMS", { strong: { html: ["static.parastorage.com", "wixstatic.com"] } }),
  fp("HubSpot CMS", "CMS", { strong: { script: ["hs-scripts.com"], html: ["hs-scripts.com"] } }),

  // ----------------------------------------------------------- Site builders
  fp("Astro", "Site generator", {
    strong: { meta: ["astro"], html: ["data-astro-cid-", "astro-island", "astro-slot"] },
    weak: { html: ["astro-"], script: ["astro"] },
    version: true,
  }),
  fp("Next.js", "Site generator", { strong: { html: ["__next_data__", "/_next/static"], script: ["/_next/"] } }),
  fp("Nuxt", "Site generator", { strong: { html: ["__nuxt", "/_nuxt/"], script: ["/_nuxt/"] } }),
  fp("Gatsby", "Site generator", { strong: { html: ["___gatsby", "/page-data.json"] } }),
  fp("Jekyll", "Site generator", { strong: { meta: ["jekyll"] }, weak: { html: ["jekyll"] } }),
  fp("Hugo", "Site generator", { strong: { meta: ["hugo"] }, weak: { html: ["hugo-"] } }),
  fp("Vite", "Build tool", { strong: { html: ["/assets/index-"], link: ["/assets/index-"] } }),
  // Hosted site builders: their asset CDNs are the giveaway, and they are the
  // "site generator" on a page that otherwise looks hand-built.
  fp("Duda", "Site generator", {
    strong: { html: ["cdn-website.com", "multiscreensite.com", "dudamobile"], script: ["cdn-website.com", "multiscreensite.com", "dudaone"] },
    weak: { html: ["duda"] },
  }),
  fp("Weebly", "Site generator", {
    strong: { html: ["editmysite.com", "weebly.com/uploads"], script: ["editmysite.com"] },
    weak: { html: ["weebly"] },
  }),
  fp("GoDaddy Website Builder", "Site generator", {
    strong: { html: ["img1.wsimg.com", "websitebuilder.godaddy"], script: ["img1.wsimg.com"] },
  }),
  fp("Jimdo", "Site generator", { strong: { html: ["jimdo.com", "jimdofree.com", "jimcdn.com"] } }),
  // small/white-label platforms: the asset host is the only public evidence
  fp("Spacecrafted", "Site generator", { strong: { html: ["static.spacecrafted.com", "spacecrafted.com"] } }),
  fp("Strikingly", "Site generator", { strong: { html: ["strikingly.com", "strikinglycdn.com"] } }),
  fp("Elementor", "Page builder", {
    // paths only: a class name travels with copied markup and cannot identify
    // the builder (an Astro site carried "elementor-widget" in its CSS)
    strong: { html: ["/plugins/elementor/", "/uploads/elementor/", "elementor/css/"], link: ["/plugins/elementor/"] },
  }),
  // markers only: a bare "divi" matched inside "data-divider" on a Duda site
  fp("Divi", "Page builder", {
    strong: { html: ["/et-cache/", "/plugins/et-core-plugin/"], link: ["/et-core-plugin/", "divi/"] },
  }),

  // ------------------------------------------------------------- E-commerce
  fp("Shopify", "E-commerce", { strong: { html: ["cdn.shopify.com", "shopify.theme"], script: ["cdn.shopify.com"] } }),
  fp("WooCommerce", "E-commerce", {
    strong: { html: ["woocommerce-page", "woocommerce-", "wc-blocks"], link: ["woocommerce"] },
    weak: { html: ["woocommerce"] },
    version: true,
  }),
  fp("Magento", "E-commerce", {
    strong: { html: ["mage/cookies", "/skin/frontend/"], script: ["mage/requirejs", "mage/bootstrap"] },
    weak: { html: ["/static/version"] },
  }),
  fp("BigCommerce", "E-commerce", { strong: { html: ["bigcommerce.com"] } }),
  fp("PrestaShop", "E-commerce", { strong: { meta: ["prestashop"], html: ["prestashop"] } }),
  fp("Salesforce Commerce", "E-commerce", { strong: { html: ["demandware.net", "dwstatic.com"] } }),

  // ------------------------------------------------------------ Frameworks
  fp("React", "Framework", {
    strong: { html: ["data-reactroot", "data-reactid"], script: ["react-dom", "react.production", "react.development"] },
    weak: { html: ["react"] },
  }),
  fp("Vue.js", "Framework", {
    strong: { html: ["data-v-"], script: ["vue.min.js", "vue.runtime", "vue.global", "@vue/"] },
    weak: { script: ["vue"] },
    version: true,
  }),
  fp("Angular", "Framework", { strong: { html: ["ng-version", "_nghost"], script: ["angular."] }, weak: { html: ["ng-app"] } }),
  fp("Svelte", "Framework", { strong: { html: ["svelte-"], script: ["svelte"] } }),
  fp("Alpine.js", "Library", { strong: { html: ["x-data=", "x-init="], script: ["alpine"] } }),
  fp("htmx", "Library", { strong: { html: ["hx-get=", "hx-post="], script: ["htmx"] } }),

  // ------------------------------------------------------------- Libraries
  fp("jQuery", "Library", { strong: { script: ["jquery"] }, version: true }),
  fp("jQuery Migrate", "Library", { strong: { script: ["jquery-migrate"] }, version: true }),
  fp("Bootstrap", "Library", { strong: { link: ["bootstrap"], script: ["bootstrap"] }, version: true }),
  fp("Tailwind CSS", "Library", { strong: { link: ["tailwind"] }, weak: { html: ["tailwindcss"] } }),
  fp("GSAP", "Library", { strong: { script: ["gsap"] }, version: true }),
  fp("Swiper", "Library", { strong: { script: ["swiper"], link: ["swiper"] }, version: true }),
  fp("Lodash", "Library", { strong: { script: ["lodash"] }, version: true }),
  fp("Font Awesome", "UI", { strong: { link: ["font-awesome", "fontawesome"] }, weak: { html: ["fontawesome"] } }),

  // -------------------------------------------------------------- Analytics
  fp("Google Analytics 4 / gtag", "Analytics", { strong: { script: ["googletagmanager.com/gtag"], html: ["gtag("] }, weak: { html: ["google-analytics.com"] } }),
  fp("Google Tag Manager", "Analytics", { strong: { script: ["googletagmanager.com/gtm"], html: ["gtm.js"] } }),
  fp("Google Ads / remarketing", "Advertising", { strong: { script: ["googleadservices.com", "googlesyndication.com", "doubleclick.net"] } }),
  fp("Meta Pixel", "Advertising", { strong: { script: ["connect.facebook.net"], html: ["fbq("] } }),
  fp("Hotjar", "Analytics", { strong: { script: ["static.hotjar.com"], html: ["hj("] } }),
  fp("Microsoft Clarity", "Analytics", { strong: { script: ["clarity.ms"], html: ["clarity("] } }),
  fp("Matomo", "Analytics", { strong: { script: ["matomo", "piwik"], html: ["_paq"] } }),
  fp("Plausible", "Analytics", { strong: { script: ["plausible.io"] } }),
  fp("Fathom", "Analytics", { strong: { script: ["usefathom.com"] } }),
  fp("Segment", "Analytics", { strong: { script: ["cdn.segment.com"], html: ["analytics.load("] } }),
  fp("Mixpanel", "Analytics", { strong: { script: ["mixpanel.com"], html: ["mixpanel.init"] } }),
  fp("Amplitude", "Analytics", { strong: { script: ["amplitude.com"] } }),
  fp("Sentry", "Error tracking", { strong: { script: ["browser.sentry-cdn.com", "sentry.io"] } }),
  fp("FullStory", "Analytics", { strong: { script: ["fullstory.com"] } }),

  // -------------------------------------------------------------- Marketing
  fp("LinkedIn Insight", "Advertising", { strong: { script: ["snap.licdn.com"] } }),
  fp("TikTok Pixel", "Advertising", { strong: { script: ["analytics.tiktok.com"], html: ["ttq.load"] } }),
  fp("Pinterest Tag", "Advertising", { strong: { script: ["ct.pinterest.com"], html: ["pintrk"] } }),
  fp("X/Twitter Pixel", "Advertising", { strong: { script: ["static.ads-twitter.com"], html: ["twq("] } }),
  fp("Criteo", "Advertising", { strong: { script: ["criteo.com"] } }),
  fp("HubSpot Marketing", "Marketing", { strong: { script: ["hs-scripts.com", "hsforms.net", "hs-analytics"] } }),
  fp("Mailchimp", "Marketing", { strong: { script: ["chimpstatic.com", "mailchimp.com"] } }),
  fp("Intercom", "Support", { strong: { script: ["widget.intercom.io", "intercomcdn.com"] } }),
  fp("Drift", "Support", { strong: { script: ["js.driftt.com"] }, weak: { html: ["drift.com"] } }),
  fp("Tidio", "Support", { strong: { script: ["tidio.co"] } }),
  fp("Zendesk", "Support", { strong: { script: ["zdassets.com", "zendesk.com"] } }),
  fp("Crisp", "Support", { strong: { script: ["crisp.chat"] } }),

  // --------------------------------------------------------------- Payments
  fp("Stripe", "Payments", { strong: { script: ["js.stripe.com"], html: ["stripe.js"] } }),
  fp("PayPal", "Payments", { strong: { script: ["paypal.com/sdk", "paypalobjects.com"] } }),
  fp("Square", "Payments", { strong: { script: ["squareup.com", "js.squareup.com"] } }),
  fp("Klarna", "Payments", { strong: { script: ["klarnaservices.com"] } }),

  // --------------------------------------------------------------- Security
  fp("reCAPTCHA", "Security", { strong: { script: ["recaptcha"], html: ["g-recaptcha"] } }),
  fp("Cloudflare Turnstile", "Security", { strong: { script: ["challenges.cloudflare.com"] } }),
  fp("hCaptcha", "Security", { strong: { script: ["hcaptcha.com"] } }),
  fp("DMCA badge", "Security", { strong: { html: ["dmca.com/protection-badge", "images.dmca.com"] } }),

  // -------------------------------------------------------------------- CDN
  fp("Cloudflare CDN", "CDN", { strong: { script: ["cdnjs.cloudflare.com"], html: ["cdnjs.cloudflare.com"] } }),
  fp("Cloudflare Browser Insights", "Analytics", { strong: { script: ["cloudflareinsights.com"] } }),
  fp("jsDelivr", "CDN", { strong: { script: ["cdn.jsdelivr.net"], link: ["cdn.jsdelivr.net"] } }),
  fp("unpkg", "CDN", { strong: { script: ["unpkg.com"], link: ["unpkg.com"] } }),
  fp("CloudFront / S3", "CDN", { strong: { script: ["cloudfront.net", "amazonaws.com"] } }),
  fp("Fastly", "CDN", { strong: { script: ["fastly.net"] } }),
  fp("Akamai", "CDN", { strong: { script: ["akamaihd.net", "akamai.net"] } }),
  fp("Google Fonts", "CDN", { strong: { link: ["fonts.googleapis.com"] }, weak: { html: ["fonts.gstatic.com"] } }),
  fp("Netlify", "Hosting", { strong: { html: ["netlify.app"] }, weak: { html: ["netlify"] } }),
  fp("Vercel", "Hosting", { strong: { html: ["vercel.app", "_vercel/"] } }),
  fp("GitHub Pages", "Hosting", { strong: { html: ["github.io"] } }),
  fp("Cloudflare Pages", "Hosting", { strong: { html: ["pages.dev"] } }),

  // -------------------------------------------------------------- Media / UI
  fp("YouTube embed", "Media", { strong: { html: ["youtube.com/embed", "youtube-nocookie.com/embed"] } }),
  fp("Vimeo embed", "Media", { strong: { html: ["player.vimeo.com"] } }),
  fp("Open Graph", "Meta tags", { strong: { html: ["property=\"og:", "property='og:"] } }),
  fp("Twitter Card", "Meta tags", { strong: { html: ["name=\"twitter:card\"", "name='twitter:card'"] } }),

  // --------------------------------------------------- SEO / WordPress plugins
  fp("Yoast SEO", "SEO plugin", {
    strong: { html: ["yoast-schema-graph"], meta: ["yoast"] },
    weak: { link: ["yoast"], html: ["yoast"] },
  }),
  fp("Rank Math", "SEO plugin", { strong: { html: ["rank-math"], link: ["rank-math"] } }),
  fp("All in One SEO", "SEO plugin", { strong: { html: ["aioseo"] } }),
  // only asset URLs count: "seopress" as a bare word appears in articles about SEO
  fp("SEOPress", "SEO plugin", { strong: { script: ["seopress"], link: ["seopress"] } }),
  fp("Google Site Kit", "SEO plugin", { strong: { html: ["google-site-kit"] } }),
];
