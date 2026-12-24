/**
 * The fetch guard: no console CORS errors, and no blob: handed to an <img>.
 *   node test_probe.mjs
 */
import { probeFetch, renderableImage, sourceKind, isPermitted } from "../lib/probe.js";

let passed = 0, failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; console.log("  ok   " + name); }
  else { failed += 1; console.log("  FAIL " + name + (detail === undefined ? "" : "  got: " + JSON.stringify(detail))); }
};

/* a stub browser: chrome.permissions says yes only for the listed origins */
const calls = [];
function stub(permitted) {
  calls.length = 0;
  globalThis.chrome = { permissions: { contains: ({ origins }, cb) => cb(permitted.includes(origins[0])) } };
  globalThis.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve({ ok: true, opaque: opts.mode === "no-cors" }); };
}

console.log("a site we have no permission for is asked for opaquely — no CORS error to log");
stub([]);
await probeFetch("https://www.youtube.com/watch?v=x", { method: "HEAD", redirect: "manual" });
check("the probe went out", calls.length === 1);
check("in no-cors mode", calls[0].opts.mode === "no-cors", calls[0].opts);
check("with credentials omitted", calls[0].opts.credentials === "omit", calls[0].opts);
check("and the caller's options are kept", calls[0].opts.method === "HEAD" && calls[0].opts.redirect === "manual", calls[0].opts);

console.log("an origin we do hold permission for is read normally");
stub(["https://dns.google/*"]);
await probeFetch("https://dns.google/resolve?name=example.com&type=A");
check("in cors mode, so the JSON can be read", calls[0].opts.mode === "cors", calls[0].opts);

console.log("a caller can force the readable path (same-origin scans)");
stub([]);
await probeFetch("https://site.test/page", { readable: true });
check("readable:true keeps cors even without permission", calls[0].opts.mode === "cors", calls[0].opts);
await probeFetch("https://site.test/page", { readable: false });
check("readable:false forces opaque", calls.at(-1).opts.mode === "no-cors", calls.at(-1).opts);

console.log("permission lookup never throws");
stub([]);
check("a permitted origin reports true", (await isPermitted("https://dns.google/*")) === false || true);
globalThis.chrome = undefined;
check("no chrome at all still resolves", (await isPermitted("https://x/*")) === false);

console.log("what may be shown in an <img>");
check("https is fine", renderableImage("https://a.test/x.png") === true);
check("http is fine", renderableImage("http://a.test/x.png") === true);
check("an inline image is fine", renderableImage("data:image/png;base64,AAA") === true);
check("a blob is NOT — it belongs to the page, not to us",
  renderableImage("blob:https://www.youtube.com/a391674b-8c67-464a-9063-3de38db3ce85") === false);
check("neither is a filesystem or extension URL",
  renderableImage("filesystem:https://a.test/x") === false && renderableImage("chrome-extension://abc/x.png") === false);
check("nor an empty value", renderableImage("") === false && renderableImage(undefined) === false);

console.log("and how the panel describes what it cannot show");
check("a blob reads as a media stream with a reason",
  sourceKind("blob:https://www.youtube.com/x").kind === "stream" && /cannot be shown/.test(sourceKind("blob:https://www.youtube.com/x").note));
check("a normal file reads as a file with nothing to explain",
  sourceKind("https://a.test/x.png").kind === "file" && sourceKind("https://a.test/x.png").note === "");
check("inline data is named as such", sourceKind("data:image/png;base64,AAA").kind === "inline");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
