// The food AI functions give a use back only when the model never answered. An answered call is paid for, so a
// prompt that makes the model skip the JSON can't be refunded and looped past the daily cap. Unexpected errors
// show a fixed message; only messages written for the person (Friendly) reach the app.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../supabase/functions/${path}`, import.meta.url), "utf8");

for (const [name, kind] of [["food-photo", "PHOTO_KIND"], ["food-describe", "DESCRIBE_KIND"]]) {
  test(`${name} keeps the count once the model has answered`, () => {
    const src = read(`${name}/index.ts`);
    const ok = src.indexOf("if (!res.ok)");
    const charged = src.indexOf("charged = true;");
    const parse = src.indexOf("await res.json()");
    assert.ok(ok > 0 && charged > ok && charged < parse, "charged is set after the ok check and before reading the answer");
    assert.match(src, new RegExp(`if \\(counted && !charged && userId && day\\) await releaseQuota\\(userId, day, ${kind}\\)`));
    assert.doesNotMatch(src, /if \(counted && userId && day\) await releaseQuota/);
  });
  test(`${name} sends provider failures to the status-only logger`, () => {
    const src = read(`${name}/index.ts`);
    assert.match(src, /if \(!res\.ok\)\s*\{\s*await logFoodProviderFailure\(res\);\s*throw new Friendly\(/);
    assert.doesNotMatch(src, /console\s*\./);
  });
  test(`${name} never sends raw error text to the app`, () => {
    const src = read(`${name}/index.ts`);
    assert.doesNotMatch(src, /json\(\{ error: msg \}/);
    assert.match(src, /shownError\(e, "/);
    assert.doesNotMatch(src, /throw new Error\("/, "user-facing throws are Friendly");
  });
}

test("oura-connect and pwa-import don't pass on database text or trust the caller's key", () => {
  const oura = read("oura-connect/index.ts");
  assert.doesNotMatch(oura, /error: error\.message/);
  assert.doesNotMatch(oura, /error: e instanceof Error \? e\.message/);
  const pwa = read("pwa-import/index.ts");
  assert.doesNotMatch(pwa, /req\.headers\.get\("apikey"\)/);
});

test("quota release failures use a fixed log message", () => {
  const src = read("_shared/quota.ts");
  assert.deepEqual(src.match(/console\..+/g), ['console.error("release_ai_quota failed");']);
});

test("food provider failures discard the body and log only the status", async (t) => {
  const { logFoodProviderFailure } = await import("../supabase/functions/_shared/food-error.js");
  const logger = t.mock.method(console, "error", () => {});
  let cancelled = 0;
  for (const fail of [false, true]) {
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("synthetic private detail")); },
      cancel() {
        cancelled++;
        if (fail) throw new Error("synthetic cleanup detail");
      },
    });
    await logFoodProviderFailure(new Response(body, { status: 503, statusText: "synthetic detail" }));
  }
  assert.equal(cancelled, 2);
  assert.deepEqual(logger.mock.calls.map(call => call.arguments), [
    ["Food provider error", 503],
    ["Food provider error", 503],
  ]);
});
