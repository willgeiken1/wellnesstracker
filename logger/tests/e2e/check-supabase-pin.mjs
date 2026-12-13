// Warn when the pinned supabase-js devDependency is not the latest 2.x.
// The app serves the same pin from logger/js/lib, so a bump means copying the new
// dist/umd/supabase.js there too (tests/web-csp.test.mjs checks they agree).
// This is a warning only. It needs the npm registry, so it runs outside the OS lock.
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));
const pinned = pkg.devDependencies && pkg.devDependencies["@supabase/supabase-js"];
if (!pinned) {
  console.warn("WARNING: @supabase/supabase-js is not pinned in devDependencies.");
  process.exit(0);
}
let res;
try {
  res = await fetch("https://registry.npmjs.org/@supabase/supabase-js/latest", {
    signal: AbortSignal.timeout(8000),
  });
} catch (err) {
  const message = err && err.message ? err.message : err;
  console.warn(`WARNING: npm registry unreachable (${message}). Pin remains ${pinned}.`);
  process.exit(0);
}
if (!res.ok) {
  console.warn(`WARNING: could not read the latest supabase-js version (${res.status}). Pin remains ${pinned}.`);
  process.exit(0);
}
let latest;
try {
  latest = (await res.json()).version;
} catch (err) {
  const message = err && err.message ? err.message : err;
  console.warn(`WARNING: npm registry returned an unreadable body (${message}). Pin remains ${pinned}.`);
  process.exit(0);
}
if (latest !== pinned) {
  console.warn(
    `WARNING: pinned @supabase/supabase-js@${pinned} is not latest 2.x (${latest}). ` +
    "To move up, bump the devDependency and replace logger/js/lib/supabase-js-*.js with the new dist/umd/supabase.js."
  );
} else {
  console.log(`supabase-js pin ${pinned} matches latest ${latest}.`);
}
