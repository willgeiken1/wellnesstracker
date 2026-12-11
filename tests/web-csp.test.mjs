// The web app runs no script from another host except the pinned, integrity-checked
// Sentry build. Everything else it runs is a file this repo serves, and the content
// security policy in index.html holds the browser to that.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL("../" + rel, import.meta.url), "utf8");
const bytes = (rel) => readFileSync(new URL("../" + rel, import.meta.url));
const html = read("logger/index.html");

const LIB = {
  "supabase-js-2.117.2.js": "59d39487c3589843b410322d8a3d562ce022aba1e5ccb16898ef3fb2a0da2ecd",
  "zxing-library-0.21.3.min.js": "d7cc8f69dd70bdcf3ac00c9ae572bf2acb9f4132ba379c72df842e4db918652d",
  "posthog-js-1.458.9.no-external.js": "bd13daf393e98b1da520d40bf641b677dad6345d448ce4c0026e838261de6704",
};

function policy() {
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(m, "index.html has no content security policy");
  const out = {};
  for (const part of m[1].split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out[name] = values;
  }
  return out;
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

test("the policy comes before every stylesheet and script", () => {
  const meta = html.indexOf('http-equiv="Content-Security-Policy"');
  assert.ok(meta > 0);
  for (const tag of ["<link", "<script", "<style"]) {
    const first = html.indexOf(tag);
    if (first >= 0) assert.ok(meta < first, `${tag} appears before the policy`);
  }
});

test("scripts: this site, the one inline theme script by hash, and the Sentry CDN only", () => {
  const csp = policy();
  assert.deepEqual(csp["default-src"], ["'self'"]);
  const scripts = csp["script-src"];
  for (const banned of ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", "*", "https:", "data:", "blob:"]) {
    assert.ok(!scripts.includes(banned), `script-src allows ${banned}`);
  }
  const hosts = scripts.filter((v) => /^https:\/\//.test(v));
  const sentrySrc = read("logger/js/sentry.js").match(/const SENTRY_SRC = "([^"]+)"/)[1];
  assert.deepEqual(hosts, [sentrySrc], "script-src names the exact pinned Sentry file, not the whole CDN");

  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const hashes = scripts.filter((v) => v.startsWith("'sha256-"));
  assert.equal(inline.length, hashes.length, "every inline script needs exactly one hash");
  for (const body of inline) {
    const h = "'sha256-" + createHash("sha256").update(body).digest("base64") + "'";
    assert.ok(hashes.includes(h), "the inline theme script changed: update its hash in the policy");
  }
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, "inline event handlers would be blocked");
});

test("plugins, base and form targets are shut", () => {
  const csp = policy();
  assert.deepEqual(csp["object-src"], ["'none'"]);
  assert.deepEqual(csp["base-uri"], ["'none'"]);
  assert.deepEqual(csp["form-action"], ["'none'"]);
  assert.ok(!(csp["connect-src"] || []).some((v) => v === "*" || v === "https:"), "connect-src is open");
});

test("connect-src covers every host the app talks to, and nothing else", () => {
  const csp = policy();
  const cloud = read("logger/js/shared/cloud.js");
  const sentry = read("logger/js/sentry.js");
  const usage = read("logger/js/usage.js");
  const food = read("logger/js/pages/food.js");
  const sb = cloud.match(/const SB_URL = "(https:\/\/[^"]+)"/)[1];
  const dsnHost = new URL(sentry.match(/const DSN = "([^"]+)"/)[1]).host;
  const ph = usage.match(/const POSTHOG_HOST = "([^"]+)"/)[1];
  const off = new URL(food.match(/fetch\(`(https:\/\/[^/`]+)/)[1]).origin;
  const want = ["'self'", sb, "https://" + dsnHost, ph, ph.replace(".i.posthog.com", "-assets.i.posthog.com"), off];
  assert.deepEqual([...csp["connect-src"]].sort(), want.sort());
});

test("every script the page loads is served from this site, except Sentry with its integrity hash", () => {
  for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    assert.ok(!/^(https?:)?\/\//.test(m[1]), `index.html loads ${m[1]} from another host`);
  }
  const sentry = read("logger/js/sentry.js");
  assert.match(sentry, /const SENTRY_SRC = "https:\/\/browser\.sentry-cdn\.com\/\d+\.\d+\.\d+\/bundle\.min\.js";/);
  assert.match(sentry, /const SENTRY_INTEGRITY = "sha384-[A-Za-z0-9+/=]{64}";/);
  assert.match(sentry, /script\.integrity = SENTRY_INTEGRITY;/);
  assert.match(sentry, /addEventListener\("securitypolicyviolation"/, "a blocked request should reach crash reports");
  assert.match(read("logger/js/usage.js"), /script\.src = POSTHOG_SRC;/);
  assert.match(read("logger/js/pages/food.js"), /app\.loadScript\(ZXING_SRC\)/);

  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true })) {
      const rel = dir + "/" + e.name;
      if (e.isDirectory()) { if (rel !== "logger/js/lib") walk(rel); } else if (rel.endsWith(".js")) files.push(rel);
    }
  };
  walk("logger/js");
  for (const rel of files) {
    const src = read(rel);
    assert.doesNotMatch(src, /cdn\.jsdelivr\.net|unpkg\.com|-assets\.i\.posthog\.com|static\/array\.js/, `${rel} still loads a script from a CDN`);
  }
});

test("pinned copies are byte-for-byte the files recorded here", () => {
  const dir = "logger/js/lib";
  const present = readdirSync(new URL("../" + dir, import.meta.url)).filter((f) => f.endsWith(".js")).sort();
  assert.deepEqual(present, Object.keys(LIB).sort(), "a file in js/lib is not pinned in this test");
  for (const [name, hash] of Object.entries(LIB)) {
    const buf = bytes(`${dir}/${name}`);
    assert.equal(sha256(buf), hash, `${name} changed`);
    assert.doesNotMatch(buf.toString("utf8"), /sourceMappingURL/, `${name} points at a source map that is not served`);
  }
  for (const lic of ["supabase-js.txt", "zxing-library.txt", "posthog-js.txt"]) {
    assert.ok(existsSync(new URL(`../${dir}/licenses/${lic}`, import.meta.url)), `missing license ${lic}`);
  }
});

test("the served Supabase client is the same version the tests pin, and the shell caches it", () => {
  const pkg = JSON.parse(read("package.json"));
  const pin = pkg.devDependencies["@supabase/supabase-js"];
  assert.match(html, new RegExp(`<script src="js/lib/supabase-js-${pin.replaceAll(".", "\\.")}\\.js"></script>`));
  assert.match(read("logger/sw.js"), new RegExp(`"\\./js/lib/supabase-js-${pin.replaceAll(".", "\\.")}\\.js"`));
});

test("GitHub Pages publishes js/lib", () => {
  const cfg = read("_config.yml");
  const excludes = [...cfg.matchAll(/^\s*-\s*(\S+)\s*$/gm)].map((m) => m[1]);
  for (const ex of excludes) assert.ok(!"logger/js/lib/".startsWith(ex.replace(/\/?$/, "/")), `_config.yml excludes ${ex}`);
});

test("a blocked load reaches Sentry as two checked tags and nothing else", async () => {
  const { scrubEvent } = await import("../logger/js/sentry-scrub.js");
  const sentry = read("logger/js/sentry.js");
  assert.match(sentry, /captureMessage\("Security policy blocked a load", \{ level: "warning", tags: \{ "csp\.directive": directive, "csp\.blocked": blocked \} \}\)/);

  const kept = scrubEvent({ message: "Security policy blocked a load", level: "warning", tags: { "csp.directive": "connect-src", "csp.blocked": "evil.example.com:8443" } });
  assert.deepEqual(kept.tags, { "csp.directive": "connect-src", "csp.blocked": "evil.example.com:8443" });
  assert.equal(kept.message, "message");

  for (const blocked of ["inline", "eval", "data", "blob"]) {
    assert.equal(scrubEvent({ tags: { "csp.blocked": blocked } }).tags["csp.blocked"], blocked);
  }
  const junk = scrubEvent({ tags: { "csp.directive": "connect-src ate 3 eggs", "csp.blocked": "https://x.example.com/path?email=a@b.c" } });
  assert.equal(junk.tags, undefined);
});

test("the blocked source is reduced to a host or a kind", async () => {
  globalThis.window = globalThis.window || {};
  const src = read("logger/js/sentry.js");
  const body = src.match(/export function cspBlocked\(uri\) \{[\s\S]*?\n\}/)[0].replace("export ", "");
  const cspBlocked = new Function(body + "; return cspBlocked;")();
  assert.equal(cspBlocked("https://evil.example.com/steal?token=abc"), "evil.example.com");
  assert.equal(cspBlocked("inline"), "inline");
  assert.equal(cspBlocked("eval"), "eval");
  assert.equal(cspBlocked("data:text/javascript,alert(1)"), "data");
  assert.equal(cspBlocked("blob:https://x/1"), "blob");
  assert.equal(cspBlocked(""), "inline");
  assert.equal(cspBlocked("weird-thing"), "inline");
});
