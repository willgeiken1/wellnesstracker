import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../logger/js/runtime.js";

const store = {};
let full = false;
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { if (full && k !== app.KEY) throw new Error("QuotaExceededError"); store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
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

const toasts = [];
function reset(ownerId) {
  for (const k of Object.keys(store)) delete store[k];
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

test("when the phone is full the switch still happens and says the other account's unsaved changes weren't kept", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  full = true;
  app.claimLocalFor("account-b");
  assert.equal(app.state.ownerId, "account-b");
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /couldn't be kept/);
});

test("erasing the signed-in account on this phone leaves other accounts' kept copies alone", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-b");
  store[app.accountKey("account-b")] = "stale";
  app.clearPhotoStore = async () => {};
  app.ui = {};
  await app.eraseThisPhone();
  assert.equal(store[app.accountKey("account-b")], undefined);
  assert.ok(store[app.accountKey("account-a")]);
});
