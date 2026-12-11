import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../logger/js/runtime.js";

const store = {};
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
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

const A = () => ({ user: { id: "account-a" }, access_token: "a-1" });
const B = () => ({ user: { id: "account-b" }, access_token: "b-1" });

/* A query that waits until the test lets it answer, so the account can change while it's out. */
function heldQuery(reply, asked) {
  let release;
  const answer = new Promise((resolve) => { release = () => resolve(reply); });
  const q = {
    select: () => q,
    eq: (col, val) => { if (asked) asked.push(val); return q; },
    gte: () => q,
    maybeSingle: () => answer,
    then: (ok, bad) => answer.then(ok, bad),
  };
  return { q, release: () => release() };
}

function quiet() {
  app.ui = {};
  app.toast = () => {};
  app.render = () => {};
  app.today = () => "2026-12-11";
  app.addDays = (day) => day;
}

function armPull(reply) {
  const asked = [];
  const held = heldQuery(reply, asked);
  let merged = 0;
  let saved = 0;
  app.mergeRemote = () => { merged += 1; };
  app.save = () => { saved += 1; };
  app.sb = { from: () => held.q };
  return { held, asked, counts: () => ({ merged, saved }) };
}

test("a pull that answers after another account signs in changes nothing", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.session = A();
  const pull = armPull({ data: { data: { dailyRoutines: { logs: [] } } }, error: null });
  const pending = app.cloudPull();
  app.claimLocalFor("account-b");
  app.session = B();
  pull.held.release();
  await pending;
  assert.deepEqual(pull.asked, ["account-a"]);
  assert.deepEqual(pull.counts(), { merged: 0, saved: 0 });
  assert.equal(app.cloudPullOk, false);
});

test("a pull that answers after a sign-out changes nothing", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.session = A();
  const pull = armPull({ data: { data: { dailyRoutines: { logs: [] } } }, error: null });
  const pending = app.cloudPull();
  app.session = null;
  pull.held.release();
  await pending;
  assert.deepEqual(pull.counts(), { merged: 0, saved: 0 });
  assert.equal(app.cloudPullOk, false);
});

test("a pull from before a sign-out and back in on the same account is dropped", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.session = A();
  app.claimLocalFor("account-a");
  const pull = armPull({ data: { data: { dailyRoutines: { logs: [] } } }, error: null });
  const pending = app.cloudPull();
  app.claimLocalFor("account-a");
  app.session = A();
  pull.held.release();
  await pending;
  assert.deepEqual(pull.counts(), { merged: 0, saved: 0 });
});

test("a token refresh on the same account still lets the pull land", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.session = A();
  const pull = armPull({ data: { data: { dailyRoutines: { logs: [] } } }, error: null });
  const pending = app.cloudPull();
  app.session = { user: { id: "account-a" }, access_token: "a-2" };
  pull.held.release();
  await pending;
  assert.deepEqual(pull.counts(), { merged: 1, saved: 1 });
  assert.equal(app.cloudPullOk, true);
});

test("an auth event moves the count only when the account changes", async () => {
  quiet();
  let listener;
  app.state = app.migrate({ sessions: [] });
  app.loadPhotos = async () => {};
  app.sb = {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: (fn) => { listener = fn; },
    },
  };
  app.session = null;
  await app.initCloud();
  const start = app.authEpoch;
  listener("SIGNED_IN", A());
  assert.equal(app.authEpoch, start + 1);
  listener("TOKEN_REFRESHED", { user: { id: "account-a" }, access_token: "a-2" });
  assert.equal(app.authEpoch, start + 1);
  listener("SIGNED_IN", B());
  assert.equal(app.authEpoch, start + 2);
  listener("SIGNED_OUT", null);
  assert.equal(app.authEpoch, start + 3);
});

test("an Oura read that answers after another account signs in keeps that account's days", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.oura = { connected: false, lastSync: null, days: { "2026-12-01": { score: 1 } } };
  const kept = structuredClone(app.state.oura);
  app.session = A();
  app.ouraBusy = false;
  const asked = [];
  const held = heldQuery({ data: { last_sync: new Date().toISOString(), last_error: null } }, asked);
  let saved = 0;
  app.save = () => { saved += 1; };
  app.sb = { from: () => held.q, functions: { invoke: async () => ({ error: null }) } };
  const pending = app.ouraRefresh(false);
  app.claimLocalFor("account-b");
  app.session = B();
  held.release();
  await pending;
  assert.deepEqual(asked, ["account-a"]);
  assert.deepEqual(app.state.oura, kept);
  assert.equal(saved, 0);
  assert.equal(app.ouraBusy, false);
  assert.equal(app.ui.ouraSyncing, false);
});

test("an Oura read on the same account still lands after a token refresh", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.oura = { connected: true, lastSync: null, days: {} };
  app.session = A();
  app.ouraBusy = false;
  const conn = heldQuery({ data: { last_sync: new Date().toISOString(), last_error: null } });
  const days = heldQuery({ data: [{ day: "2026-12-10", data: { score: 2 } }] });
  let calls = 0;
  app.save = () => {};
  app.sb = { from: () => (calls++ === 0 ? conn.q : days.q), functions: { invoke: async () => ({ error: null }) } };
  const pending = app.ouraRefresh(false);
  app.session = { user: { id: "account-a" }, access_token: "a-2" };
  conn.release();
  await new Promise((r) => setTimeout(r, 0));
  days.release();
  await pending;
  assert.deepEqual(app.state.oura.days, { "2026-12-10": { score: 2 } });
  assert.equal(app.ouraBusy, false);
});

test("pending deletes are never sent once another account signs in", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.purges = [
    { from: "2026-11-01", to: "2026-11-02", synced: false },
    { from: "2026-11-05", to: "2026-11-06", synced: false },
  ];
  const purges = app.state.purges;
  app.session = A();
  const sent = [];
  let release;
  app.save = () => {};
  app.sb = {
    functions: {
      invoke: (name, opts) => {
        sent.push(opts.body);
        return new Promise((resolve) => { release = () => resolve({ error: null }); });
      },
    },
  };
  const pending = app.flushPurges();
  app.claimLocalFor("account-b");
  app.session = B();
  release();
  await pending;
  assert.equal(sent.length, 1);
  assert.equal(purges[0].synced, false);
  assert.equal(purges[1].synced, false);
});

test("pending deletes all go out when the account stays the same", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.purges = [
    { from: "2026-11-01", to: "2026-11-02", synced: false },
    { from: "2026-11-05", to: "2026-11-06", synced: false },
  ];
  app.session = A();
  let sent = 0;
  let saved = 0;
  app.save = () => { saved += 1; };
  app.sb = { functions: { invoke: async () => { sent += 1; app.session = { user: { id: "account-a" }, access_token: `a-${sent + 1}` }; return { error: null }; } } };
  await app.flushPurges();
  assert.equal(sent, 2);
  assert.deepEqual(app.state.purges.map((p) => p.synced), [true, true]);
  assert.equal(saved, 1);
});
