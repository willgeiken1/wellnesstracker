// Deleting an account that signs in with Apple revokes Insight's Sign in with Apple access, and that step never
// blocks the deletion, never touches another Apple account's access and never lets a token, code or key out.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPLE_CLIENT_ID, appleSubject, clientSecret, revokeAppleSignIn } from "../supabase/functions/_shared/apple-revoke.js";

const SUB = "001234.synthetic.0001";
const appleUser = { id: "u1", identities: [{ provider: "email", id: "u1" }, { provider: "apple", id: SUB, identity_data: { sub: SUB } }] };
const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", keys.privateKey));
const PEM = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString("base64").match(/.{1,64}/g).join("\n")}\n-----END PRIVATE KEY-----\n`;
const env = (extra = {}) => (name) => ({ APPLE_TEAM_ID: "TEAMSYNTH1", APPLE_SIGN_IN_KEY_ID: "KEYSYNTH01", APPLE_SIGN_IN_PRIVATE_KEY: PEM, ...extra })[name];
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ISS = "https://appleid.apple.com";
const idToken = (claims) => `${b64url({ alg: "RS256" })}.${b64url({ iss: ISS, ...claims })}.sig`;

/** A fake Apple: records each request, answers the token exchange with `tokens` and the revoke with `revokeStatus`. */
function fakeApple({ tokens = { refresh_token: "r-synthetic", access_token: "a-synthetic", id_token: idToken({ sub: SUB, aud: APPLE_CLIENT_ID }) }, exchangeStatus = 200, revokeStatus = 200, throws = false } = {}) {
  const calls = [];
  const send = async (url, init) => {
    calls.push({ url, init, form: Object.fromEntries(new URLSearchParams(init.body)) });
    if (throws) throw new Error("network down r-synthetic");
    if (url.endsWith("/auth/token")) return new Response(JSON.stringify(tokens), { status: exchangeStatus });
    return new Response("", { status: revokeStatus });
  };
  return { calls, send };
}

test("the client ID is the iPhone app's bundle ID", () => {
  const app = JSON.parse(readFileSync(new URL("../native/app.json", import.meta.url), "utf8"));
  assert.equal(APPLE_CLIENT_ID, app.expo.ios.bundleIdentifier);
});

test("an Apple account is found by its Apple identity only", () => {
  assert.equal(appleSubject(appleUser), SUB);
  assert.equal(appleSubject({ identities: [{ provider: "apple", id: SUB }] }), SUB);
  for (const user of [null, {}, { identities: [] }, { identities: [{ provider: "email", id: "x" }] }, { identities: [{ provider: "apple" }] }]) assert.equal(appleSubject(user), null);
});

test("the client secret is an ES256 token Apple can verify, valid five minutes", async () => {
  const secret = await clientSecret({ teamId: "TEAMSYNTH1", keyId: "KEYSYNTH01", privateKey: PEM, now: 1_700_000_000_000 });
  const [head, claims, signature] = secret.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(head, "base64url")), { alg: "ES256", kid: "KEYSYNTH01" });
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url")), { iss: "TEAMSYNTH1", iat: 1_700_000_000, exp: 1_700_000_300, aud: "https://appleid.apple.com", sub: APPLE_CLIENT_ID });
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, keys.publicKey, Buffer.from(signature, "base64url"), new TextEncoder().encode(`${head}.${claims}`));
  assert.equal(ok, true);
  // A key pasted with literal \n, as some secret forms keep it, signs the same way.
  assert.ok((await clientSecret({ teamId: "T", keyId: "K", privateKey: PEM.replace(/\n/g, "\\n") })).split(".").length === 3);
});

test("a code becomes a refresh token, which is revoked", async () => {
  const apple = fakeApple();
  assert.equal(await revokeAppleSignIn(appleUser, "c.synthetic-code_1", { env: env(), fetch: apple.send }), "revoked");
  assert.deepEqual(apple.calls.map((c) => c.url), ["https://appleid.apple.com/auth/token", "https://appleid.apple.com/auth/revoke"]);
  const [exchange, revoke] = apple.calls.map((c) => c.form);
  assert.equal(exchange.grant_type, "authorization_code");
  assert.equal(exchange.code, "c.synthetic-code_1");
  assert.equal(exchange.client_id, APPLE_CLIENT_ID);
  assert.equal(revoke.token, "r-synthetic");
  assert.equal(revoke.token_type_hint, "refresh_token");
  assert.equal(revoke.client_id, APPLE_CLIENT_ID);
  for (const c of apple.calls) { assert.equal(c.init.method, "POST"); assert.ok(c.init.signal); }
});

test("without a refresh token the access token is revoked", async () => {
  const apple = fakeApple({ tokens: { access_token: "a-synthetic", id_token: idToken({ sub: SUB, aud: APPLE_CLIENT_ID }) } });
  assert.equal(await revokeAppleSignIn(appleUser, "code", { env: env(), fetch: apple.send }), "revoked");
  assert.deepEqual(apple.calls[1].form, { ...apple.calls[1].form, token: "a-synthetic", token_type_hint: "access_token" });
});

test("nothing is sent for an account without Apple, without a usable code, or without the key", async () => {
  const cases = [
    [{ id: "u2", identities: [{ provider: "email", id: "u2" }] }, "code", env(), "not_apple"],
    [appleUser, undefined, env(), "no_code"],
    [appleUser, "", env(), "no_code"],
    [appleUser, 42, env(), "no_code"],
    [appleUser, "has space", env(), "no_code"],
    [appleUser, "a".repeat(513), env(), "no_code"],
    [appleUser, "code", env({ APPLE_TEAM_ID: undefined }), "not_set_up"],
    [appleUser, "code", env({ APPLE_SIGN_IN_KEY_ID: "" }), "not_set_up"],
    [appleUser, "code", env({ APPLE_SIGN_IN_PRIVATE_KEY: undefined }), "not_set_up"],
  ];
  for (const [user, code, vars, expected] of cases) {
    const apple = fakeApple();
    assert.equal(await revokeAppleSignIn(user, code, { env: vars, fetch: apple.send }), expected);
    assert.equal(apple.calls.length, 0);
  }
});

test("another Apple account's code is never revoked", async () => {
  for (const claims of [{ sub: "other.apple.account", aud: APPLE_CLIENT_ID }, { sub: SUB, aud: "com.example.other" }, { iss: "https://example.com", sub: SUB, aud: APPLE_CLIENT_ID }, null]) {
    const apple = fakeApple({ tokens: { refresh_token: "r-synthetic", id_token: claims ? idToken(claims) : "not-a-token" } });
    assert.equal(await revokeAppleSignIn(appleUser, "code", { env: env(), fetch: apple.send }), "failed");
    assert.equal(apple.calls.length, 1, "only the exchange ran");
  }
});

test("Apple's refusals, an outage and a bad key all come back as failed, never thrown", async () => {
  for (const options of [{ exchangeStatus: 400 }, { revokeStatus: 503 }, { throws: true }, { tokens: { id_token: idToken({ sub: SUB, aud: APPLE_CLIENT_ID }) } }]) {
    const apple = fakeApple(options);
    assert.equal(await revokeAppleSignIn(appleUser, "code", { env: env(), fetch: apple.send }), "failed");
  }
  const apple = fakeApple();
  assert.equal(await revokeAppleSignIn(appleUser, "code", { env: env({ APPLE_SIGN_IN_PRIVATE_KEY: "not a key" }), fetch: apple.send }), "failed");
  assert.equal(apple.calls.length, 0);
});

test("nothing is logged, and only the five outcomes come back", async () => {
  const logged = [];
  const saved = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...args) => logged.push(args);
  try {
    for (const options of [{}, { throws: true }, { exchangeStatus: 400 }]) {
      const result = await revokeAppleSignIn(appleUser, "code", { env: env(), fetch: fakeApple(options).send });
      assert.ok(["revoked", "failed"].includes(result));
    }
  } finally { Object.assign(console, saved); }
  assert.deepEqual(logged, []);
});

test("delete-account revokes before it deletes anything and still deletes when the revoke fails", () => {
  const source = readFileSync(new URL("../supabase/functions/delete-account/index.ts", import.meta.url), "utf8");
  const revoke = source.indexOf("revokeAppleSignIn(user, body.appleAuthorizationCode");
  assert.ok(revoke > source.indexOf('body.confirm !== "DELETE"'));
  assert.ok(revoke < source.indexOf("wipeStoragePrefix(user.id)"));
  // The outcome is only ever logged and returned: no line that reads it can stop or change the deletion.
  const uses = source.split("\n").filter((line) => /\bappleRevoke\b/.test(line) && !/const appleRevoke =/.test(line) && !line.trim().startsWith("//"));
  for (const line of uses) assert.ok(/console\.warn\("apple_revoke", appleRevoke\);$|json\(\{ ok: true, rowSync, cleanupErrors, appleRevoke \}\)/.test(line.trim()), `the outcome never decides whether the deletion goes on: ${line.trim()}`);
  assert.match(source, /json\(\{ ok: true, rowSync, cleanupErrors, appleRevoke \}\)/);
});
