import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { callbackTarget, finishLogin, LOGIN_WINDOW_MS, PHONE_RETURN } from "../supabase/functions/_shared/oura-login.js";

// Connecting Oura in two halves (supabase/functions/_shared/oura-login.js). Made-up accounts, codes and tokens only.
const WEB = "https://example.test/logger/";
const NOW = Date.parse("2026-12-11T12:00:00Z");
const ago = (ms) => new Date(NOW - ms).toISOString();
const params = (q) => new URLSearchParams(q);
const target = (url) => { const u = new URL(url); return { base: `${u.protocol}//${u.host}${u.pathname}`, q: Object.fromEntries(u.searchParams) }; };

test("callback: a fresh login started in the app goes back into the app with the code, and nothing is used up", async () => {
  const seen = [];
  const url = await callbackTarget(params("code=made-up-code&state=app.11111111-2222-4333-8444-555555555555"), async (s) => { seen.push(s); return { created_at: ago(60_000) }; }, WEB, NOW);
  assert.ok(url.startsWith(`${PHONE_RETURN}?`));
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.split("?")[1])), { oura: "finish", code: "made-up-code", state: "app.11111111-2222-4333-8444-555555555555" });
  assert.deepEqual(seen, ["app.11111111-2222-4333-8444-555555555555"]);
});

test("callback: a login started on the web goes back to the web logger", async () => {
  const url = await callbackTarget(params("code=c&state=11111111-2222-4333-8444-555555555555"), async () => ({ created_at: ago(0) }), WEB, NOW);
  assert.equal(target(url).base, WEB);
  assert.equal(target(url).q.oura, "finish");
});

test("callback: cancelled, missing pieces, unknown and stale logins never carry a code back", async () => {
  const fresh = async () => ({ created_at: ago(0) });
  for (const [q, find, want] of [
    ["error=access_denied&state=app.x", fresh, "cancelled"],
    ["state=app.x", fresh, "cancelled"],
    ["code=c", fresh, "cancelled"],
    [`code=c&state=${"x".repeat(65)}`, fresh, "cancelled"],
    ["code=c&state=app.x", async () => null, "expired"],
    ["code=c&state=app.x", async () => ({ created_at: ago(LOGIN_WINDOW_MS + 1) }), "expired"],
  ]) {
    const url = await callbackTarget(params(q), find, WEB, NOW);
    const parsed = new URLSearchParams(url.split("?")[1]);
    assert.equal(parsed.get("oura"), want, q);
    assert.equal(parsed.get("code"), null, q);
  }
});

function fakes(row) {
  const calls = { take: [], exchange: [], save: [] };
  let stored = row;
  return {
    calls,
    deps: {
      takeState: async (s) => { calls.take.push(s); const r = stored; stored = null; return r; },
      exchange: async (c) => { calls.exchange.push(c); return { access_token: "made-up-access", refresh_token: "made-up-refresh", expires_in: 3600 }; },
      save: async (userId, login) => { calls.save.push({ userId, login }); return "connected"; },
    },
  };
}

test("finish: the account that started the login gets it, once", async () => {
  const { calls, deps } = fakes({ user_id: "user-a", created_at: ago(60_000) });
  assert.equal(await finishLogin({ userId: "user-a", code: "c", state: "app.s" }, deps, NOW), "connected");
  assert.deepEqual(calls.exchange, ["c"]);
  assert.equal(calls.save.length, 1);
  assert.equal(calls.save[0].userId, "user-a");
  assert.equal(calls.save[0].login.expires_at, new Date(NOW + 3600_000).toISOString());
  // The state is used up: the same code and state a second time saves nothing.
  assert.equal(await finishLogin({ userId: "user-a", code: "c", state: "app.s" }, deps, NOW), "expired");
  assert.equal(calls.save.length, 1);
});

test("finish: a login started by another account is refused before the code is swapped, and the state is burned", async () => {
  const { calls, deps } = fakes({ user_id: "user-a", created_at: ago(0) });
  assert.equal(await finishLogin({ userId: "user-b", code: "c", state: "s" }, deps, NOW), "other-account");
  assert.deepEqual(calls.exchange, []);
  assert.deepEqual(calls.save, []);
  assert.equal(await finishLogin({ userId: "user-a", code: "c", state: "s" }, deps, NOW), "expired");
  assert.deepEqual(calls.save, []);
});

test("finish: stale, unknown or malformed logins save nothing", async () => {
  for (const [input, row, want] of [
    [{ userId: "u", code: "c", state: "s" }, { user_id: "u", created_at: ago(LOGIN_WINDOW_MS + 1) }, "expired"],
    [{ userId: "u", code: "c", state: "s" }, null, "expired"],
    [{ userId: "u", code: "", state: "s" }, { user_id: "u", created_at: ago(0) }, "cancelled"],
    [{ userId: "u", code: "c", state: 42 }, { user_id: "u", created_at: ago(0) }, "cancelled"],
    [{ userId: "", code: "c", state: "s" }, { user_id: "", created_at: ago(0) }, "cancelled"],
    [{ userId: "u", code: "x".repeat(513), state: "s" }, { user_id: "u", created_at: ago(0) }, "cancelled"],
  ]) {
    const { calls, deps } = fakes(row);
    assert.equal(await finishLogin(input, deps, NOW), want);
    assert.deepEqual(calls.exchange, []);
    assert.deepEqual(calls.save, []);
  }
});

test("finish: Oura refusing the code, or answering without a token, saves nothing", async () => {
  for (const answer of [null, {}, { access_token: "" }, { access_token: 5 }]) {
    const { calls, deps } = fakes({ user_id: "u", created_at: ago(0) });
    deps.exchange = async () => answer;
    assert.equal(await finishLogin({ userId: "u", code: "c", state: "s" }, deps, NOW), "error");
    assert.deepEqual(calls.save, []);
  }
});

test("the callback swaps no code and saves no login; only finish does", () => {
  const callback = readFileSync(new URL("../supabase/functions/oura-callback/index.ts", import.meta.url), "utf8");
  assert.doesNotMatch(callback, /oauth\/token|saveLogin|CLIENT_SECRET|\.delete\(/);
  const connect = readFileSync(new URL("../supabase/functions/oura-connect/index.ts", import.meta.url), "utf8");
  assert.match(connect, /finishLogin\(\{ userId: user\.id,/);
  // The state is taken (deleted and read in one step), so two finishes can't both use it.
  assert.match(connect, /\.delete\(\)\.eq\("state", state\)\.select\("user_id, created_at"\)/);
});
