import assert from "node:assert/strict";
import test from "node:test";

// The web logger's half of connecting Oura (logger/js/shared/cloud.js finishOura). Made-up codes and accounts only.
// The page opens with Oura's one-time code in the address, as oura-callback sends it.
const replaced = [];
globalThis.location = { search: "?oura=finish&code=made-up-code&state=made-up-state", pathname: "/logger/" };
globalThis.history = { replaceState: (...args) => replaced.push(args) };
const { app } = await import("../logger/js/runtime.js");
await import("../logger/js/shared/cloud.js");
const { ouraReturnDialog } = await import("../logger/js/shared/oura-gate.js");

app.state = app.state || {};
const asked = [];
app.ask = async (d) => { asked.push(d); return true; };
const flush = () => new Promise((done) => setTimeout(done, 350));
function signIn(id, answer) {
  const calls = [];
  app.session = { user: { id }, access_token: `made-up-token-${id}` };
  app.authEpoch = 0;
  app.state.ownerId = id;
  app.sb = { functions: { invoke: async (name, opts) => { calls.push({ name, opts }); return typeof answer === "function" ? answer() : answer; } } };
  return calls;
}

test("the code is taken off the address at once and kept for when the sign-in is back, with no dialog yet", () => {
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0][2], "/logger/");
  assert.deepEqual(app.pendingOuraFinish, { code: "made-up-code", state: "made-up-state" });
});

test("signed in, the code goes to oura-connect's finish with this sign-in's token, and Connected is shown", async () => {
  app.pendingOuraFinish = { code: "c1", state: "s1" };
  app.pendingOuraConnect = false;
  asked.length = 0;
  const calls = signIn("user-a", { data: { status: "connected" }, error: null });
  await app.finishOura();
  await flush();
  assert.deepEqual(calls.map((c) => [c.name, c.opts.body, c.opts.headers]), [["oura-connect", { action: "finish", code: "c1", state: "s1" }, { Authorization: "Bearer made-up-token-user-a" }]]);
  assert.equal(app.pendingOuraFinish, null);
  assert.equal(app.pendingOuraConnect, true);
  assert.equal(asked[0].title, "Oura connected");
});

test("a link started from another account says so and connects nothing", async () => {
  app.pendingOuraFinish = { code: "c2", state: "s2" };
  app.pendingOuraConnect = false;
  asked.length = 0;
  signIn("user-b", { data: { status: "other-account" }, error: null });
  await app.finishOura();
  await flush();
  assert.equal(app.pendingOuraConnect, false);
  assert.equal(asked[0].title, "Oura wasn't connected");
  assert.match(asked[0].body, /different Insight account/);
});

test("signed out, nothing is sent and the person is asked to connect again", async () => {
  app.pendingOuraFinish = { code: "c3", state: "s3" };
  asked.length = 0;
  const calls = signIn("user-c", { data: { status: "connected" }, error: null });
  app.session = null;
  await app.finishOura();
  await flush();
  assert.deepEqual(calls, []);
  assert.equal(app.pendingOuraFinish, null);
  assert.match(asked[0].body, /tap Connect Oura to try again/);
});

test("a failed request reads as not connected", async () => {
  app.pendingOuraFinish = { code: "c4", state: "s4" };
  app.pendingOuraConnect = false;
  asked.length = 0;
  signIn("user-d", () => { throw new Error("made-up failure"); });
  await app.finishOura();
  await flush();
  assert.equal(app.pendingOuraConnect, false);
  assert.equal(asked[0].title, "Oura wasn't connected");
});

test("every return word has a dialog", () => {
  for (const word of ["connected", "expired", "other-account", "cancelled", "error"]) assert.ok(ouraReturnDialog(word).body.length > 20, word);
});

test("the code goes back before the backup, so a failed backup still answers the person", async () => {
  app.pendingOuraFinish = { code: "c5", state: "s5" };
  app.pendingOuraConnect = false;
  asked.length = 0;
  const calls = signIn("user-e", { data: { status: "connected" }, error: null });
  app.sb.auth = { getSession: async () => ({ data: { session: app.session } }), onAuthStateChange: () => {} };
  const claim = app.claimLocalFor, pull = app.cloudPull;
  app.claimLocalFor = () => true;
  app.cloudPull = async () => { throw new Error("made-up offline"); };
  try {
    await app.initCloud();
    await flush();
  } finally { app.claimLocalFor = claim; app.cloudPull = pull; }
  assert.deepEqual(calls.map((c) => c.opts.body.action), ["finish"]);
  assert.equal(app.pendingOuraFinish, null);
  assert.equal(asked[0].title, "Oura connected");
});
