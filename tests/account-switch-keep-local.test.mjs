import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../logger/js/runtime.js";

const store = {};
let full = false;
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { if (full === true || full === k) throw new Error("QuotaExceededError"); store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  key: (i) => Object.keys(store)[i] ?? null,
  get length() { return Object.keys(store).length; },
};
globalThis.window = globalThis;
globalThis.document = {
  addEventListener() {},
  removeEventListener() {},
  documentElement: { dataset: {}, classList: { add() {}, remove() {} }, style: { setProperty() {} } },
  body: {},
  head: {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  createElement: () => ({}),
};

await import("../logger/js/data/state.js");
await import("../logger/js/shared/cloud.js");
await import("../logger/js/pages/privacy.js");
await import("../logger/js/pages/food.js");
await import("../logger/js/pages/cardio.js");
await import("../logger/js/shared/weekly.js");

const toasts = [];
function reset(ownerId) {
  for (const k of Object.keys(store)) delete store[k];
  app.session = null;
  full = false;
  toasts.length = 0;
  app.ui = {};
  app.toast = (m) => toasts.push(m);
  app.render = () => {};
  app.applyTheme = () => {};
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = ownerId;
}
const session = (id) => ({ id: `s-${id}`, date: "2026-12-10", exercises: [] });

test("an account's changes not yet backed up come back when it signs in again here", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  assert.equal(app.state.ownerId, "account-b");
  assert.equal(app.state.sessions.length, 0);
  app.state.sessions.push(session("b"));
  app.claimLocalFor("account-a");
  assert.equal(app.state.ownerId, "account-a");
  assert.deepEqual(app.state.sessions.map((s) => s.id), ["s-a"]);
  app.claimLocalFor("account-b");
  assert.deepEqual(app.state.sessions.map((s) => s.id), ["s-b"]);
});

test("the arriving account's copy becomes the main copy at once, and its kept copy is cleared", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  assert.ok(store[app.accountKey("account-a")]);
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-b");
  app.claimLocalFor("account-a");
  assert.equal(store[app.accountKey("account-a")], undefined);
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-a");
  assert.ok(store[app.accountKey("account-b")]);
});

test("the same account signing in again keeps its data and keeps nothing aside", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((s) => s.id), ["s-a"]);
  assert.deepEqual(Object.keys(store).filter((k) => k.includes(":account:")), []);
});

test("a guest's data is claimed by the first sign-in, not set aside", () => {
  reset(null);
  app.state.sessions.push(session("guest"));
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((s) => s.id), ["s-guest"]);
  assert.deepEqual(Object.keys(store).filter((k) => k.includes(":account:")), []);
});

test("a kept copy for another account, or one that can't be read, is never taken", () => {
  reset("account-a");
  store[app.accountKey("account-b")] = JSON.stringify({ ...app.migrate({ sessions: [session("x")] }), ownerId: "account-c" });
  app.claimLocalFor("account-b");
  assert.equal(app.state.sessions.length, 0);
  reset("account-a");
  store[app.accountKey("account-b")] = "{not json";
  app.claimLocalFor("account-b");
  assert.equal(app.state.ownerId, "account-b");
  assert.equal(app.state.sessions.length, 0);
});

test("a device too full to keep the leaving account's unsaved changes refuses the switch and changes nothing", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  full = true;
  assert.equal(app.claimLocalFor("account-b"), false);
  assert.equal(app.state.ownerId, "account-a");
  assert.deepEqual(app.state.sessions.map((s) => s.id), ["s-a"]);
});

test("the refused switch signs the new account back out and says why", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  full = true;
  let signedOut = 0;
  app.signOut = async () => { signedOut += 1; app.session = null; };
  app.$ = () => null;
  app.sb = { auth: { signInWithPassword: async () => ({ data: { session: { user: { id: "account-b" }, access_token: "b" } } }) } };
  app.$ = (sel) => (sel === "#authEmail" ? { value: "b@example.com" } : sel === "#authPw" ? { value: "secret1" } : null);
  let pulled = 0;
  app.cloudPull = async () => { pulled += 1; };
  await app.signIn("signin");
  assert.equal(signedOut, 1);
  assert.equal(pulled, 0);
  assert.equal(app.state.ownerId, "account-a");
  assert.match(toasts.at(-1), /out of space/);
});

test("a fully backed-up account keeps nothing aside, and a stale copy of it is cleared", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.state.updatedAt = 1000;
  app.state.lastCloud = 2000;
  store[app.accountKey("account-a")] = "old";
  app.claimLocalFor("account-b");
  assert.equal(store[app.accountKey("account-a")], undefined);
  assert.equal(app.state.ownerId, "account-b");
});

test("a pending delete still counts as not backed up", () => {
  reset("account-a");
  app.state.updatedAt = 1000;
  app.state.lastCloud = 2000;
  app.state.purges = [{ from: "2026-11-01", to: "2026-11-02", synced: false }];
  app.claimLocalFor("account-b");
  assert.ok(store[app.accountKey("account-a")]);
});

test("a kept copy leaves out Oura days, which come back from the cloud", () => {
  reset("account-a");
  app.state.oura = { connected: true, lastSync: 5, days: { "2026-12-01": { score: 80 } } };
  app.claimLocalFor("account-b");
  const kept = JSON.parse(store[app.accountKey("account-a")]);
  assert.deepEqual(kept.oura.days, {});
  assert.equal(kept.oura.connected, true);
});

test("a kept copy comes back even after the device was erased in between", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  app.session = { user: { id: "account-b" } };
  app.clearPhotoStore = async () => {};
  app.ui = {};
  await app.eraseThisPhone();
  app.session = null;
  assert.ok(!app.state.ownerId);
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((s) => s.id), ["s-a"]);
  assert.equal(store[app.accountKey("account-a")], undefined);
});

test("a guest's own work joins the kept copy of the account that signs in", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  app.state = app.migrate({ sessions: [] });   // then signed out and the device erased: a guest starts fresh
  app.state.sessions.push(session("guest"));
  app.state.updatedAt = Date.now();
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((s) => s.id).sort(), ["s-a", "s-guest"]);
  assert.equal(app.state.ownerId, "account-a");
});

test("deleting the signed-in account clears only its own kept copy", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  store[app.accountKey("account-b")] = "stale";
  app.session = { user: { id: "account-b" } };
  app.clearPhotoStore = async () => {};
  app.ui = {};
  await app.eraseThisPhone();
  assert.equal(store[app.accountKey("account-b")], undefined);
  assert.ok(store[app.accountKey("account-a")]);
  app.session = null;
});

test("erasing the device while signed out takes every account's kept copy", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  store[app.accountKey("account-c")] = "x";
  app.session = null;
  app.clearPhotoStore = async () => {};
  app.ui = {};
  await app.eraseThisPhone();
  assert.deepEqual(Object.keys(store).filter((k) => k.includes(":account:")), []);
});

test("when the main copy can't be written, the arriving account's kept copy is not removed", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  full = app.KEY;
  app.claimLocalFor("account-a");
  assert.ok(store[app.accountKey("account-a")]);
  assert.deepEqual(app.state.sessions.map((s) => s.id), ["s-a"]);
});
