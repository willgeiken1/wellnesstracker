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
await import("../logger/js/pages/progress.js");
await import("../logger/js/pages/food.js");
await import("../logger/js/pages/cardio.js");
await import("../logger/js/shared/weekly.js");
const realPush = app.cloudPush;
const realMerge = app.mergeRemote;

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
  app.applyTheme = () => {};   // the theme module isn't loaded here
  app.mergeRemote = realMerge;
  for (const k of Object.keys(store)) delete store[k];   // each test starts with no other tab's copies on the device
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
  const askedB = [];
  const none = { select: () => none, eq: (c, v) => { askedB.push(v); return none; }, maybeSingle: async () => ({ data: null }) };
  app.sb = { from: () => none, functions: { invoke: async () => ({ error: null }) } };
  held.release();
  await pending;
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked, ["account-a"]);
  assert.deepEqual(askedB, ["account-b"]);
  assert.deepEqual(app.state.oura.days, kept.days);
  assert.equal(saved, 1);   // only account B's own read saves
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
  const first = release;
  app.claimLocalFor("account-b");
  app.session = B();
  app.sb.functions.invoke = (name, opts) => { sent.push(opts.body); return Promise.resolve({ error: null }); };
  first();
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

test("a delete goes out with its own account's token", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.purges = [{ from: "2026-11-01", to: "2026-11-02", synced: false }];
  app.session = A();
  const headers = [];
  app.save = () => {};
  app.sb = { functions: { invoke: async (name, opts) => { headers.push(opts.headers); return { error: null }; } } };
  await app.flushPurges();
  assert.deepEqual(headers, [{ Authorization: "Bearer a-1" }]);
});

test("a delete that failed is not retried once another account signs in", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.purges = [
    { from: "2026-11-01", to: "2026-11-02", synced: false },
    { from: "2026-11-05", to: "2026-11-06", synced: false },
  ];
  app.session = A();
  let sent = 0;
  app.save = () => {};
  app.sb = {
    functions: {
      invoke: async () => {
        sent += 1;
        app.claimLocalFor("account-b");
        app.session = B();
        throw new Error("offline");
      },
    },
  };
  await app.flushPurges();
  assert.equal(sent, 1);
});

function armOura(steps) {
  let calls = 0;
  const reads = [];
  app.sb = {
    from: () => {
      const q = heldQuery(steps[calls++]());
      reads.push(q);
      return q.q;
    },
    functions: { invoke: steps.invoke },
  };
  return reads;
}

test("an Oura sync that finishes after another account signs in reads nothing more", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.oura = { connected: true, lastSync: null, days: { "2026-12-01": { score: 1 } } };
  app.session = A();
  app.ouraBusy = false;
  let toasts = 0;
  let reads = 0;
  let renders = 0;
  app.toast = () => { toasts += 1; };
  app.render = () => { renders += 1; };
  app.save = () => {};
  const syncHeaders = [];
  app.sb = {
    from: () => {
      reads += 1;
      const q = { select: () => q, eq: () => q, gte: () => q, maybeSingle: async () => ({ data: reads === 1 ? { last_sync: null, last_error: null } : null }), then: (ok) => Promise.resolve({ data: [{ day: "2026-12-10", data: { score: 9 } }] }).then(ok) };
      return q;
    },
    functions: {
      invoke: async (name, opts) => {
        syncHeaders.push(opts.headers);
        app.claimLocalFor("account-b");
        app.session = null;
        return { error: new Error("late") };
      },
    },
  };
  await app.ouraRefresh(true);
  assert.deepEqual(syncHeaders, [{ Authorization: "Bearer a-1" }]);
  assert.equal(reads, 1);
  assert.equal(toasts, 0);
  assert.deepEqual(app.state.oura.days, { "2026-12-01": { score: 1 } });
  assert.equal(app.ouraBusy, false);
  assert.equal(app.ui.ouraSyncing, false);
  assert.ok(renders >= 2);
});

test("Oura days that arrive after another account signs in are dropped, and that account reads its own", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.oura = { connected: true, lastSync: null, days: {} };
  app.session = A();
  app.ouraBusy = false;
  app.save = () => {};
  const asked = [];
  let step = 0;
  const daysHeld = heldQuery({ data: [{ day: "2026-12-10", data: { score: 2 } }] });
  app.sb = {
    from: () => {
      step += 1;
      if (step === 1) {
        const q = { select: () => q, eq: (c, v) => { asked.push(v); return q; }, maybeSingle: async () => ({ data: { last_sync: new Date().toISOString(), last_error: null } }) };
        return q;
      }
      if (step === 2) {
        const q = { select: () => q, eq: (c, v) => { asked.push(v); return q; }, gte: () => q, then: (ok, bad) => daysHeld.q.then(ok, bad) };
        return q;
      }
      const q = { select: () => q, eq: (c, v) => { asked.push(v); return q; }, gte: () => q, maybeSingle: async () => ({ data: null }), then: (ok) => Promise.resolve({ data: [] }).then(ok) };
      return q;
    },
    functions: { invoke: async () => ({ error: null }) },
  };
  const pending = app.ouraRefresh(false);
  await new Promise((r) => setTimeout(r, 0));
  app.claimLocalFor("account-b");
  app.state.oura = { connected: false, lastSync: null, days: {} };
  app.session = B();
  daysHeld.release();
  await pending;
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(app.state.oura.days, {});
  assert.deepEqual(asked.slice(0, 2), ["account-a", "account-a"]);
  assert.equal(asked[2], "account-b");
});

function armRange(onPush) {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.purges = [];
  app.purgeBusy = false;
  app.fmtDate = (day) => day;
  app.ask = async () => true;
  app.save = () => {};
  app.dropPhotosInRange = async () => {};
  app.cloudPush = async () => { onPush(); };
  const sent = [];
  app.sb = { functions: { invoke: async (name, opts) => { sent.push(opts.headers); return { error: null }; } } };
  return sent;
}

test("a range delete is not sent when the account changes during its backup push", async () => {
  const sent = armRange(() => { app.claimLocalFor("account-b"); app.session = B(); });
  app.session = A();
  app.state.ownerId = "account-a";
  const purges = app.state.purges;
  await app.purgeRange("2026-11-01", "2026-11-02");
  assert.equal(sent.length, 0);
  assert.equal(purges.length, 1);
  assert.equal(purges[0].synced, false);
});

test("a range delete uses the token its own sign-in has now, refreshed or not", async () => {
  const sent = armRange(() => { app.session = { user: { id: "account-a" }, access_token: "a-refreshed" }; });
  app.session = A();
  await app.purgeRange("2026-11-01", "2026-11-02");
  assert.deepEqual(sent, [{ Authorization: "Bearer a-refreshed" }]);
  assert.equal(app.state.purges[0].synced, true);
});

test("an Oura sync that finishes after another account signs in ends with B reading only its own data", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.oura = { connected: true, lastSync: null, days: {} };
  app.session = A();
  app.ouraBusy = false;
  app.save = () => {};
  const asked = [];
  const table = (name) => {
    const q = { uid: null };
    const chain = {
      select: () => chain,
      eq: (col, val) => { q.uid = val; return chain; },
      gte: () => chain,
      maybeSingle: async () => { asked.push(`${name}:${q.uid}`); return { data: { last_sync: null, last_error: null } }; },
      then: (ok, bad) => { asked.push(`${name}:${q.uid}`); return Promise.resolve({ data: [{ day: "2026-12-10", data: { score: 7 } }] }).then(ok, bad); },
    };
    return chain;
  };
  let syncs = 0;
  app.sb = {
    from: table,
    functions: {
      invoke: async () => {
        syncs += 1;
        if (syncs === 1) {
          app.claimLocalFor("account-b");
          app.state.oura = { connected: false, lastSync: null, days: {} };
          app.session = B();
        }
        return { error: null };
      },
    },
  };
  await app.ouraRefresh(true);
  for (let n = 0; n < 5; n++) await new Promise((r) => setTimeout(r, 0));
  assert.ok(!asked.includes("oura_days:account-a"), "A's days are never read after the switch");
  assert.equal(asked[0], "oura_connections:account-a");
  assert.ok(asked.includes("oura_connections:account-b"), "B reads its own connection");
  assert.ok(asked.filter((x) => x.startsWith("oura_days:")).every((x) => x === "oura_days:account-b"), "only B's own days are read");
});

test("when another tab signs in as someone else, this tab's data never gets their Oura days", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = "account-a";
  app.state.oura = { connected: true, lastSync: null, days: {} };
  app.session = A();
  app.ouraBusy = false;
  app.save = () => {};
  const asked = [];
  const table = (name) => {
    const q = { uid: null };
    const chain = {
      select: () => chain,
      eq: (col, val) => { q.uid = val; return chain; },
      gte: () => chain,
      maybeSingle: async () => { asked.push(`${name}:${q.uid}`); return { data: { last_sync: null, last_error: null } }; },
      then: (ok, bad) => { asked.push(`${name}:${q.uid}`); return Promise.resolve({ data: [{ day: "2026-12-10", data: { score: 7 } }] }).then(ok, bad); },
    };
    return chain;
  };
  app.sb = {
    from: table,
    functions: { invoke: async () => { if (app.session.user.id === "account-a") { app.authEpoch += 1; app.session = B(); } return { error: null }; } },
  };
  await app.ouraRefresh(true);
  for (let n = 0; n < 5; n++) await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked, ["oura_connections:account-a"]);
  assert.deepEqual(app.state.oura.days, {});
});

/* Another tab signed in as B: this page still holds A's data under B's sign-in. */
async function otherTab() {
  for (let n = 0; n < 20; n++) await new Promise((r) => setTimeout(r, 0));   // let earlier tests' leftover work finish
  quiet();
  app.cloudPush = realPush;
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = "account-a";
  app.state.purges = [{ from: "2026-11-01", to: "2026-11-02", synced: false }];
  app.state.oura = { connected: true, lastSync: null, days: {} };
  app.session = B();
  app.ouraBusy = false;
  app.save = () => {};
  app.mergeRemote = () => { throw new Error("merged another account's copy"); };
  const calls = [];
  const q = new Proxy({}, { get: (t, k) => (k === "then" ? undefined : () => { calls.push(`from.${String(k)}`); return q; }) });
  app.sb = {
    from: (name) => { calls.push(`from:${name}`); return q; },
    rpc: async (name) => { calls.push(`rpc:${name}`); return { data: null, error: null }; },
    storage: { from: (b) => { calls.push(`storage:${b}`); return { upload: async () => ({}), remove: async () => ({}), download: async () => ({}) }; } },
    functions: { invoke: async (name) => { calls.push(`invoke:${name}`); return { error: null }; } },
  };
  return calls;
}

test("a page left on one account after another tab signs in as someone else syncs nothing", async () => {
  const calls = await otherTab();
  await app.cloudPull();
  await app.cloudPush();
  await app.ouraRefresh(true);
  await app.flushPurges();
  assert.deepEqual(calls, []);
  assert.equal(app.state.purges[0].synced, false);
});

test("that page never sends its photos to the other account, or drops its own", async () => {
  const calls = await otherTab();
  app.PH = { ready: true, urls: {}, list: [
    { id: "p1", owner: "account-a", date: "2026-12-01", pose: "Front", synced: false },
    { id: "p2", owner: "account-a", date: "2026-12-02", pose: "Front", synced: true },
  ] };
  app.idbPut = async () => {};
  app.idbDel = async () => {};
  await app.syncPhotos();
  await app.uploadPhoto(app.PH.list[0]);
  assert.deepEqual(calls, []);
  assert.equal(app.PH.list.length, 2);
  assert.equal(app.PH.list[0].owner, "account-a");
  await app.deletePhoto("p2");
  assert.deepEqual(calls, []);
});

test("that page cannot delete the other account or disconnect its Oura", async () => {
  const calls = await otherTab();
  const toasts = [];
  app.toast = (m) => toasts.push(m);
  app.$ = (sel) => (sel === "#del-confirm" ? { value: "DELETE" } : null);
  app.ask = async () => true;
  await app.deleteAccount();
  await app.disconnectOura();
  assert.deepEqual(calls, []);
  assert.equal(toasts.length, 2);
  assert.match(toasts[0], /different account/);
  assert.equal(app.state.oura.connected, true);
});

test("deleting an account sends that account's own token", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = "account-a";
  app.session = A();
  app.$ = (sel) => (sel === "#del-confirm" ? { value: "DELETE" } : null);
  const sent = [];
  app.sb = {
    functions: { invoke: async (name, opts) => { sent.push([name, opts.headers, opts.body]); return { error: new Error("stop here") }; } },
    auth: { getUser: async () => ({ data: { user: { id: "account-a" } } }) },
  };
  app.fnError = async () => "no";
  await app.deleteAccount();
  // It names the account it shows, so the server refuses the delete for any other sign-in.
  assert.deepEqual(sent, [["delete-account", { Authorization: "Bearer a-1" }, { confirm: "DELETE", expectedUserId: "account-a" }]]);
});

test("a header for a sign-in that has ended keeps that sign-in's token, never the new one", () => {
  quiet();
  app.applyTheme = () => {};
  app.state = app.migrate({ sessions: [] });
  app.session = A();
  app.state.ownerId = "account-a";
  const stamp = app.authStamp();
  app.session = { user: { id: "account-a" }, access_token: "a-2" };
  assert.deepEqual(app.authHeaders(stamp), { Authorization: "Bearer a-2" });
  app.claimLocalFor("account-b");
  app.session = B();
  assert.deepEqual(app.authHeaders(stamp), { Authorization: "Bearer a-1" });
  assert.equal(app.authHeaders(null), undefined);
});

test("a guest's data with no owner yet still syncs once signed in", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = null;
  app.session = A();
  assert.equal(app.ownsLocal(), true);
  assert.ok(app.authStamp());
});

test("a guest's data is backed up once they sign in", async () => {
  quiet();
  app.cloudPush = realPush;
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = null;
  app.session = A();
  const rpcs = [];
  app.sb = { rpc: async (name) => { rpcs.push(name); return { data: null, error: null }; } };
  await app.cloudPush();
  assert.deepEqual(rpcs, ["merge_user_data"]);
});

test("Oura connect and disconnect go out with the page's own account token, and refuse another tab's", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = "account-a";
  app.state.oura = { connected: true, lastSync: null, days: {} };
  app.session = A();
  app.ask = async () => true;
  app.save = () => {};
  const sent = [];
  app.sb = { functions: { invoke: async (name, opts) => { sent.push([opts.body.action || "connect", opts.headers]); return { data: null, error: { message: "stop" } }; } } };
  await app.disconnectOura();
  await app.connectOura();
  assert.deepEqual(sent, [["disconnect", { Authorization: "Bearer a-1" }], ["connect", { Authorization: "Bearer a-1" }]]);
  app.session = B();
  const toasts = [];
  app.toast = (m) => toasts.push(m);
  await app.connectOura();
  assert.equal(sent.length, 2);
  assert.match(toasts[0], /different account/);
});

test("a photo sync that sees another account sign in partway keeps this page's photos and takes none of theirs", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = "account-a";
  app.session = A();
  app.PH = { ready: true, urls: {}, list: [
    { id: "p1", owner: "account-a", date: "2026-12-01", pose: "Front", synced: false },
    { id: "p2", owner: "account-a", date: "2026-12-02", pose: "Front", synced: true },
  ] };
  const puts = [];
  const dels = [];
  app.idbPut = async (p) => { puts.push(p.id); };
  app.idbDel = async (id) => { dels.push(id); };
  const rows = [];
  app.sb = {
    storage: { from: () => ({ upload: async () => { app.authEpoch += 1; app.session = B(); return { error: null }; } }) },
    from: (t) => { rows.push(t); const q = { upsert: async () => ({ error: null }), select: () => q, eq: () => q, then: (ok) => Promise.resolve({ data: [{ id: "b9", path: "account-b/b9.jpg" }] }).then(ok) }; return q; },
  };
  await app.syncPhotos();
  assert.deepEqual(rows, []);
  assert.deepEqual(puts, []);
  assert.deepEqual(dels, []);
  assert.equal(app.PH.list.length, 2);
  assert.equal(app.PH.list[0].synced, false);
});

test("a range delete on a page whose data isn't the signed-in account's says to reload", async () => {
  const sent = armRange(() => {});
  app.state.ownerId = "account-a";
  app.session = B();
  const toasts = [];
  app.toast = (m) => toasts.push(m);
  await app.purgeRange("2026-11-01", "2026-11-02");
  assert.equal(sent.length, 0);
  assert.match(toasts[0], /different account/);
  assert.equal(app.state.purges[0].synced, false);
});

test("a meal description from a page whose data isn't the signed-in account's is not sent", async () => {
  quiet();
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = "account-a";
  app.session = B();
  app.ui = { sheet: "food-describe", sd: { meal: "breakfast", text: "2 eggs" } };
  app.renderSheet = () => {};
  app.aiClock = () => ({});
  app.aiConsentGiven = () => true;
  app.describeBusy = false;
  const calls = [];
  app.sb = { functions: { invoke: async (name) => { calls.push(name); return { data: null, error: null }; } } };
  await app.analyzeFoodText();
  assert.deepEqual(calls, []);
  assert.match(String(app.ui.sd.error), /different account/);
});
