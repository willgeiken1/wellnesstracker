import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../logger/js/runtime.js";

const store = {};
let full = false;
let tight = false;   // room for a kept copy only once the main copy is gone
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => {
    if (full === true || full === k) throw new Error("QuotaExceededError");
    if (tight && k.includes(":account:") && Object.prototype.hasOwnProperty.call(store, app.KEY)) throw new Error("QuotaExceededError");
    store[k] = String(v);
  },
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
const realSignOut = app.signOut;
const realPush = app.cloudPush;
const realPull = app.cloudPull;

const toasts = [];
function reset(ownerId) {
  for (const k of Object.keys(store)) delete store[k];
  app.session = null;
  full = false;
  tight = false;
  toasts.length = 0;
  app.ui = {};
  app.toast = (m) => toasts.push(m);
  app.render = () => {};
  app.applyTheme = () => {};
  app.meas = () => (app.state.measurements ||= {});   // settings.js isn't loaded here
  app.state = app.migrate({ sessions: [] });
  app.state.ownerId = ownerId;
}
const session = (id) => ({ id: `s-${id}`, date: "2026-12-10", exercises: [], entries: [] });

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

test("every switch keeps the leaving account's copy, and replaces an older kept copy of it", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.state.updatedAt = 1000;
  store[app.accountKey("account-a")] = JSON.stringify({ ownerId: "account-a", updatedAt: 5, sessions: [session("old")] });
  app.claimLocalFor("account-b");
  assert.equal(JSON.parse(store[app.accountKey("account-a")]).sessions[0].id, "s-a");
  assert.equal(app.state.ownerId, "account-b");
});

test("a kept copy already there joins the leaving page's data instead of being replaced", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.state.updatedAt = 10;
  store[app.accountKey("account-a")] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-a", updatedAt: 50, sessions: [session("newer")] });
  app.claimLocalFor("account-b");
  assert.deepEqual(JSON.parse(store[app.accountKey("account-a")]).sessions.map((x) => x.id).sort(), ["s-a", "s-newer"]);
});

test("with room for only one copy, the main copy makes way for the kept one", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify(app.state);
  tight = true;
  assert.equal(app.claimLocalFor("account-b"), true);
  assert.equal(JSON.parse(store[app.accountKey("account-a")]).sessions[0].id, "s-a");
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-b");
});

test("with no room, the main copy never makes way while it holds the arriving account's data", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  tight = true;
  assert.equal(app.claimLocalFor("account-b"), false);
  assert.equal(JSON.parse(store[app.KEY]).sessions[0].id, "s-b");
  assert.equal(app.state.ownerId, "account-a");
});

test("signing in to the account another tab already put in the main copy keeps that tab's saves", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  assert.equal(app.claimLocalFor("account-b"), true);
  assert.deepEqual(app.state.sessions.map((x) => x.id), ["s-b"]);
  assert.equal(JSON.parse(store[app.KEY]).sessions[0].id, "s-b");
  assert.equal(JSON.parse(store[app.accountKey("account-a")]).sessions[0].id, "s-a");
});

test("the account's kept copy joins its main copy when both are on the device", () => {
  reset("account-a");
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  store[app.accountKey("account-b")] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b-kept")] });
  app.claimLocalFor("account-b");
  assert.deepEqual(app.state.sessions.map((x) => x.id).sort(), ["s-b", "s-b-kept"]);
  assert.equal(store[app.accountKey("account-b")], undefined);
});

test("a guest page signing in to the account already in the main copy adds to it, not over it", () => {
  reset(null);
  app.state.sessions.push(session("guest"));
  app.state.updatedAt = Date.now();
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  app.claimLocalFor("account-b");
  assert.deepEqual(app.state.sessions.map((x) => x.id).sort(), ["s-b", "s-guest"]);
  assert.deepEqual(JSON.parse(store[app.KEY]).sessions.map((x) => x.id).sort(), ["s-b", "s-guest"]);
});
test("a pending delete still counts as not backed up", () => {
  reset("account-a");
  app.state.updatedAt = 1000;
  app.state.cloudUpTo = 1000;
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
  assert.equal(store[app.ownerKey()], undefined);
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

function pushStub(during) {
  app.sb = { rpc: async () => { if (during) during(); return { data: {}, error: null }; } };
  app.session = { user: { id: app.state.ownerId }, access_token: "t" };
}

test("a backup still out when the account switches keeps the leaving copy and leaves the new account in the main copy", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.state.updatedAt = 1000;
  pushStub(() => { app.claimLocalFor("account-b"); });
  await realPush();
  assert.equal(JSON.parse(store[app.accountKey("account-a")]).sessions[0].id, "s-a");
  assert.equal(app.state.ownerId, "account-b");
  assert.equal(app.state.sessions.length, 0);
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-b");
});
test("an account that signed out normally gets its data back after another account used the device", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.state.updatedAt = 1000;
  pushStub();
  app.sb.auth = { signOut: async () => ({}) };
  app.renderOnboard = () => {};
  app.clearAIConsent = () => {};
  app.render = () => {};
  await realSignOut();
  app.claimLocalFor("account-b");
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((x) => x.id), ["s-a"]);
});
test("a guest's defaults and deletes never overwrite the account's own copy", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.state.restSeconds = 200;
  app.state.plan = { mon: "Upper" };
  app.state.layout = { homeV2: { v: 2, items: [], hidden: [], updatedAt: 5, tag: "mine" } };
  app.state.showProgression = false;
  app.state.appLock = { method: "passcode", updatedAt: 5 };
  app.state.updatedAt = 5;
  app.state.settingsAt = 5;
  app.claimLocalFor("account-b");
  app.state = app.migrate({ sessions: [] });
  app.state.sessions.push(session("guest"));
  app.state.purges = [{ from: "2026-12-01", to: "2026-12-31", synced: false }];
  app.state.deleted = [{ id: "s-a", at: Date.now() }];
  app.state.layout = { homeV2: { v: 2, items: [], hidden: [], updatedAt: Date.now(), tag: "guest" } };
  app.state.showProgression = true;
  app.state.appLock = { method: "none", updatedAt: Date.now() };
  app.state.updatedAt = Date.now();
  app.state.settingsAt = Date.now();
  app.state.restSeconds = 30;
  app.claimLocalFor("account-a");
  assert.equal(app.state.restSeconds, 200);
  assert.deepEqual(app.state.plan, { mon: "Upper" });
  assert.equal(app.state.layout.homeV2.tag, "mine");
  assert.equal(app.state.showProgression, false);
  assert.equal(app.state.appLock.method, "passcode");
  assert.deepEqual(app.state.purges, []);
  assert.deepEqual(app.state.sessions.map((x) => x.id).sort(), ["s-a", "s-guest"]);
});
test("a page left on another account saves to that account's kept copy, signed in or not", () => {
  for (const signedIn of [true, false]) {
    reset("account-a");
    store[app.KEY] = JSON.stringify({ ownerId: "account-b", sessions: [] });
    store[app.ownerKey()] = "account-b";
    app.session = signedIn ? { user: { id: "account-b" } } : null;
    app.schedulePush = () => {};
    app.state.sessions.push(session("a"));
    app.save();
    assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-b");
    assert.equal(JSON.parse(store[app.accountKey("account-a")]).sessions[0].id, "s-a");
  }
  app.session = null;
});

test("when that page's account signs in again, its saves come back and the other account's data is kept aside", () => {
  reset("account-a");
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  app.schedulePush = () => {};
  app.state.sessions.push(session("a"));
  app.save();
  app.claimLocalFor("account-a");
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-a");
  assert.equal(store[app.ownerKey()], "account-a");
  assert.deepEqual(app.state.sessions.map((x) => x.id), ["s-a"]);
  assert.equal(JSON.parse(store[app.accountKey("account-b")]).sessions[0].id, "s-b");
  assert.equal(store[app.accountKey("account-a")], undefined);
});

test("a switch in one tab never writes over the account another tab put in the main copy", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  app.claimLocalFor("account-c");
  assert.equal(JSON.parse(store[app.accountKey("account-b")]).sessions[0].id, "s-b");
  assert.equal(JSON.parse(store[app.accountKey("account-a")]).sessions[0].id, "s-a");
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-c");
  assert.equal(store[app.ownerKey()], "account-c");
});
test("what another tab of the leaving account saved is kept along with this page's own", () => {
  reset("account-a");
  app.state.sessions.push(session("mine"));
  app.state.updatedAt = 10;
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-a", updatedAt: 20, sessions: [session("other-tab")] });
  app.claimLocalFor("account-b");
  assert.deepEqual(JSON.parse(store[app.accountKey("account-a")]).sessions.map((x) => x.id).sort(), ["s-mine", "s-other-tab"]);
});

test("a page left on an account joins that account's kept copy when it saves, not over it", () => {
  reset("account-a");
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [] });
  store[app.ownerKey()] = "account-b";
  store[app.accountKey("account-a")] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-a", sessions: [session("other-tab")] });
  app.schedulePush = () => {};
  app.state.sessions.push(session("mine"));
  app.save();
  assert.deepEqual(JSON.parse(store[app.accountKey("account-a")]).sessions.map((x) => x.id).sort(), ["s-mine", "s-other-tab"]);
});

test("a backup reply never writes this page's account over the one another tab put in the main copy", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.ownerKey()] = "account-a";
  pushStub(() => {
    store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
    store[app.ownerKey()] = "account-b";
  });
  await realPush();
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-b");
  assert.ok(JSON.parse(store[app.accountKey("account-a")]).lastCloud);
  app.session = null;
});

test("a guest page left open after another tab signed in saves aside, and the next sign-in takes it", () => {
  reset(null);
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-a", sessions: [session("a")] });
  store[app.ownerKey()] = "account-a";
  app.schedulePush = () => {};
  app.state.sessions.push(session("guest"));
  app.save();
  assert.equal(JSON.parse(store[app.KEY]).sessions[0].id, "s-a");
  app.state = app.load();
  assert.equal(app.state.ownerId, "account-a");
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((x) => x.id).sort(), ["s-a", "s-guest"]);
  assert.equal(store[app.guestKey()], undefined);
});

test("saves made by a page left on this account come back when it is signed in again", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  store[app.accountKey("account-a")] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-a", sessions: [session("other-tab")] });
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((x) => x.id).sort(), ["s-a", "s-other-tab"]);
});

test("a page whose account is signed in again takes the main copy back even with nothing saved aside", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  app.claimLocalFor("account-a");
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-a");
  assert.equal(JSON.parse(store[app.accountKey("account-b")]).sessions[0].id, "s-b");
});

test("when even the freed room isn't enough, the main copy is put back and the switch is refused", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify(app.state);
  full = app.accountKey("account-a");
  assert.equal(app.claimLocalFor("account-b"), false);
  assert.equal(JSON.parse(store[app.KEY]).sessions[0].id, "s-a");
});

test("a guest's first sign-in marks whose data the main copy holds", () => {
  reset(null);
  app.state.sessions.push(session("guest"));
  app.claimLocalFor("account-a");
  assert.equal(store[app.ownerKey()], "account-a");
});

test("a guest's profile, goals and settings never overwrite the account's, but their weigh-ins join", () => {
  reset("account-a");
  app.state.profile = { name: "Acct", weighIns: [{ date: "2026-12-01", w: 180, at: 1 }], updatedAt: 5 };
  app.state.goals = { steps: 9000, updatedAt: 5 };
  app.state.updatedAt = 5;
  app.claimLocalFor("account-b");
  app.state = app.migrate({ sessions: [] });
  app.state.profile = { name: "Guest", weighIns: [{ date: "2026-12-02", w: 170, at: 2 }], wDel: ["2026-12-01"], wDelAt: { "2026-12-01": Date.now() }, updatedAt: Date.now() };
  app.state.goals = { steps: 1, updatedAt: Date.now() };
  app.state.updatedAt = Date.now();
  app.claimLocalFor("account-a");
  assert.equal(app.state.profile.name, "Acct");
  assert.equal(app.state.goals.steps, 9000);
  assert.deepEqual(app.state.profile.weighIns.map((x) => x.date).sort(), ["2026-12-01", "2026-12-02"]);
});

test("a refused switch at launch signs the new account out, still shows photos, and syncs nothing", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  full = true;
  let signedOut = 0, photos = 0, pulled = 0;
  app.signOut = async () => { signedOut += 1; app.session = null; };
  app.loadPhotos = async () => { photos += 1; };
  app.cloudPull = async () => { pulled += 1; };
  app.sb = { auth: { getSession: async () => ({ data: { session: { user: { id: "account-b" }, access_token: "b" } } }), onAuthStateChange: () => {} } };
  await app.initCloud();
  assert.equal(signedOut, 1);
  assert.equal(photos, 1);
  assert.equal(pulled, 0);
  assert.equal(app.state.ownerId, "account-a");
  assert.match(toasts.at(-1), /out of space/);
});

test("unlocking with a password when there's no room to keep another tab's account signs back out", async () => {
  reset(null);
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
  store[app.ownerKey()] = "account-b";
  full = app.accountKey("account-b");
  let signedOut = 0, unlocked = 0;
  app.sb = { auth: {
    signInWithPassword: async () => ({ data: { session: { user: { id: "account-a" }, access_token: "a" } } }),
    signOut: async () => { signedOut += 1; },
  } };
  app.$ = (sel) => (sel === "#lock-email" ? { value: "a@example.com" } : sel === "#lock-pw" ? { value: "secret1" } : null);
  app.renderLock = () => {};
  app.markUnlocked = () => { unlocked += 1; };
  await app.unlockWithPassword();
  assert.equal(signedOut, 1);
  assert.equal(unlocked, 0);
  assert.equal(app.session, null);
  assert.equal(JSON.parse(store[app.KEY]).ownerId, "account-b");
  assert.match(app.ui.lockMsg, /out of space/);
});

test("a backup reply for a page left on an account joins that account's kept copy, not over it", async () => {
  reset("account-a");
  app.state.sessions.push(session("mine"));
  pushStub(() => {
    store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [] });
    store[app.ownerKey()] = "account-b";
    store[app.accountKey("account-a")] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-a", sessions: [session("other-tab")] });
  });
  await realPush();
  assert.deepEqual(JSON.parse(store[app.accountKey("account-a")]).sessions.map((x) => x.id).sort(), ["s-mine", "s-other-tab"]);
  app.session = null;
});

test("a guest's routine changes never override the account's routines, but their own routines and logs join", () => {
  reset("account-a");
  const t = Date.now() - 60_000;
  app.state.dailyRoutines = { updatedAt: t, blocks: [{ id: "morning", name: "Wake up", updatedAt: t }], items: [], placements: [], compounds: [], logs: [], prefs: {} };
  app.state.updatedAt = t;
  app.claimLocalFor("account-b");
  app.state = app.migrate({ sessions: [] });
  const now = Date.now();
  app.state.dailyRoutines = { updatedAt: now, blocks: [{ id: "morning", name: "Guest rename", updatedAt: now, deletedAt: now }, { id: "g-block", name: "Guest's own", updatedAt: now }],
    items: [], placements: [], compounds: [], logs: [{ id: "g-log", day: "2026-12-10", status: "done", updatedAt: now }], prefs: {} };
  app.state.updatedAt = now;
  app.claimLocalFor("account-a");
  const blocks = app.state.dailyRoutines.blocks;
  const morning = blocks.find((b) => b.id === "morning");
  assert.equal(morning.name, "Wake up");
  assert.ok(!morning.deletedAt);
  assert.ok(blocks.some((b) => b.id === "g-block"));
  assert.ok(app.state.dailyRoutines.logs.some((l) => l.id === "g-log"));
});

test("a guest's food targets, cardio goal and check-in deletes never override the account's", () => {
  reset("account-a");
  app.state.food = { days: {}, saved: [], targets: { kcal: 2500 }, deleted: [], updatedAt: 5 };
  app.state.checkins = [{ id: "c1", date: "2026-12-01", mood: 4 }];
  app.state.updatedAt = 5;
  app.claimLocalFor("account-b");
  app.state = app.migrate({ sessions: [] });
  app.state.food = { days: {}, saved: [], targets: { kcal: 1200 }, deleted: [], updatedAt: Date.now() };
  app.state.checkinDeleted = ["c1"];
  app.state.sessions.push(session("guest"));
  app.state.updatedAt = Date.now();
  app.claimLocalFor("account-a");
  assert.equal(app.state.food.targets.kcal, 2500);
  assert.deepEqual(app.state.checkins.map((c) => c.id), ["c1"]);
});

test("a guest copy saved aside joins whichever account signs in next, even a different one", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.guestKey()] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: null, updatedAt: Date.now(), sessions: [session("guest")] });
  app.claimLocalFor("account-b");
  assert.deepEqual(app.state.sessions.map((x) => x.id), ["s-guest"]);
  assert.equal(store[app.guestKey()], undefined);
});

test("a page left on an account sets a guest's saves in the main copy aside before writing over them", () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: null, updatedAt: Date.now(), sessions: [session("guest")] });
  app.claimLocalFor("account-b");
  assert.deepEqual(app.state.sessions.map((x) => x.id), ["s-guest"]);
  assert.equal(JSON.parse(store[app.accountKey("account-a")]).sessions[0].id, "s-a");
});

test("a page saves only into a kept copy of its own account", () => {
  reset("account-a");
  store[app.ownerKey()] = "account-b";
  store[app.accountKey("account-a")] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-c", sessions: [session("c")] });
  app.schedulePush = () => {};
  app.state.sessions.push(session("a"));
  app.save();
  assert.deepEqual(app.state.sessions.map((x) => x.id), ["s-a"]);
});

test("erasing the device signed out removes the guest copy; deleting an account leaves it", async () => {
  for (const signedIn of [false, true]) {
    reset("account-a");
    store[app.guestKey()] = JSON.stringify({ ownerId: null, updatedAt: 1, sessions: [] });
    app.session = signedIn ? { user: { id: "account-a" } } : null;
    app.clearPhotoStore = async () => {};
    app.ui = {};
    await app.eraseThisPhone();
    assert.equal(store[app.guestKey()] === undefined, !signedIn);
  }
  app.session = null;
});

test("a guest page signing in takes what another guest tab saved in the main copy", () => {
  reset(null);
  app.state.sessions.push(session("this-tab"));
  app.state.updatedAt = Date.now();
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: null, updatedAt: Date.now(), sessions: [session("other-tab")] });
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.sessions.map((x) => x.id).sort(), ["s-other-tab", "s-this-tab"]);
  assert.deepEqual(JSON.parse(store[app.KEY]).sessions.map((x) => x.id).sort(), ["s-other-tab", "s-this-tab"]);
});

test("a guest's notes and measurements join only where the account has none", () => {
  reset("account-a");
  app.state.machineNotes = { leg: { text: "seat 4", at: 5 } };
  app.state.measurements = { "2026-12-01": { waist: 32, at: 5 } };
  app.state.updatedAt = 5;
  app.claimLocalFor("account-b");
  app.state = app.migrate({ sessions: [] });
  app.state.machineNotes = { leg: { text: "guest", at: Date.now() }, row: { text: "guest row", at: Date.now() } };
  app.state.measurements = { "2026-12-01": { waist: 40, at: Date.now() }, "2026-12-02": { waist: 41, at: Date.now() } };
  app.state.updatedAt = Date.now();
  app.claimLocalFor("account-a");
  assert.equal(app.state.machineNotes.leg.text, "seat 4");
  assert.equal(app.state.machineNotes.row.text, "guest row");
  assert.equal(app.state.measurements["2026-12-01"].waist, 32);
  assert.equal(app.state.measurements["2026-12-02"].waist, 41);
});

test("a guest's food and cardio deletes never reach the account's entries", () => {
  reset("account-a");
  app.state.food = { days: {}, saved: [{ id: "meal-1", name: "Oats" }], targets: {}, deleted: [], updatedAt: 5 };
  app.state.cardio = { sessions: [{ id: "run-1", date: "2026-12-01" }], saved: [], deleted: [], updatedAt: 5 };
  app.state.updatedAt = 5;
  app.claimLocalFor("account-b");
  app.state = app.migrate({ sessions: [] });
  app.state.food = { days: {}, saved: [], targets: {}, deleted: ["meal-1"], updatedAt: Date.now() };
  app.state.cardio = { sessions: [], saved: [], deleted: ["run-1"], updatedAt: Date.now() };
  app.state.sessions.push(session("guest"));
  app.state.updatedAt = Date.now();
  app.claimLocalFor("account-a");
  assert.deepEqual(app.state.food.saved.map((x) => x.id), ["meal-1"]);
  assert.deepEqual(app.state.cardio.sessions.map((x) => x.id), ["run-1"]);
});

test("a guest's routine settings and edits to routines the account has stay out, and so do edits to the defaults", () => {
  const now = Date.now();
  const guestDR = () => ({ updatedAt: now,
    blocks: [{ id: "block_default_morning", name: "Guest edit", updatedAt: now, deletedAt: now }, { id: "g-block", name: "Guest's own", updatedAt: now }],
    items: [{ id: "acct-item", name: "Guest rename", updatedAt: now }, { id: "g-item", name: "Guest item", updatedAt: now }],
    placements: [{ id: "acct-place", blockId: "g-block", itemId: "acct-item", updatedAt: now, deletedAt: now }],
    compounds: [], logs: [], prefs: { lastBlockId: "g-block", updatedAt: now } });
  for (const accountHasRoutines of [true, false]) {
    reset("account-a");
    const t = now - 60_000;
    app.state.dailyRoutines = accountHasRoutines
      ? { updatedAt: t, blocks: [], items: [{ id: "acct-item", name: "Creatine", updatedAt: t }], placements: [{ id: "acct-place", blockId: "x", itemId: "acct-item", updatedAt: t }], compounds: [], logs: [], prefs: { lastBlockId: "x", updatedAt: t } }
      : null;
    app.state.updatedAt = t;
    app.claimLocalFor("account-b");
    app.state = app.migrate({ sessions: [] });
    app.state.dailyRoutines = guestDR();
    app.state.updatedAt = now;
    app.claimLocalFor("account-a");
    const dr = app.state.dailyRoutines;
    assert.ok(!dr.blocks.some((b) => b.id === "block_default_morning" && b.deletedAt), "a default block keeps the account's version");
    assert.ok(dr.blocks.some((b) => b.id === "g-block"));
    assert.ok(dr.items.some((i) => i.id === "g-item"));
    assert.notEqual(dr.prefs && dr.prefs.lastBlockId, "g-block");
    if (accountHasRoutines) {
      assert.equal(dr.items.find((i) => i.id === "acct-item").name, "Creatine");
      assert.ok(!dr.placements.find((p) => p.id === "acct-place").deletedAt);
    }
  }
});

test("a guest's saves set aside earlier join the next guest copy set aside, not replaced by it", () => {
  reset("account-a");
  store[app.guestKey()] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: null, updatedAt: 1, sessions: [session("earlier")] });
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: null, updatedAt: Date.now(), sessions: [session("later")] });
  app.claimLocalFor("account-b");
  assert.deepEqual(app.state.sessions.map((x) => x.id).sort(), ["s-earlier", "s-later"]);
});

const withMeal = (ownerId, updatedAt, kcal) => {
  const st = { ...app.migrate({ sessions: [] }), ownerId, updatedAt };
  st.food = { ...st.food, days: { "2026-12-10": [{ id: "meal-1", name: "Oats", kcal }] }, updatedAt };
  return st;
};

test("a newer kept copy's edit to an entry wins over the older main copy when the account signs in", () => {
  for (const keptIsNewer of [true, false]) {
    reset("account-a");
    store[app.KEY] = JSON.stringify(withMeal("account-b", keptIsNewer ? 10 : 20, 100));
    store[app.ownerKey()] = "account-b";
    store[app.accountKey("account-b")] = JSON.stringify(withMeal("account-b", keptIsNewer ? 20 : 10, 200));
    assert.equal(app.claimLocalFor("account-b"), true);
    const kcal = app.state.food.days["2026-12-10"].find((e) => e.id === "meal-1").kcal;
    assert.equal(kcal, keptIsNewer ? 200 : 100);
    assert.equal(JSON.parse(store[app.KEY]).food.days["2026-12-10"][0].kcal, kcal);
    assert.equal(store[app.accountKey("account-b")], undefined);
  }
});

test("a newer kept copy's edit to an entry wins over this page's older copy when its account signs in again", () => {
  for (const keptIsNewer of [true, false]) {
    reset("account-a");
    app.state = withMeal("account-a", keptIsNewer ? 10 : 20, 100);
    store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [session("b")] });
    store[app.ownerKey()] = "account-b";
    store[app.accountKey("account-a")] = JSON.stringify(withMeal("account-a", keptIsNewer ? 20 : 10, 200));
    assert.equal(app.claimLocalFor("account-a"), true);
    const kcal = app.state.food.days["2026-12-10"].find((e) => e.id === "meal-1").kcal;
    assert.equal(kcal, keptIsNewer ? 200 : 100);
    assert.equal(app.state.ownerId, "account-a");
    assert.equal(JSON.parse(store[app.accountKey("account-b")]).sessions[0].id, "s-b");
  }
});

test("a backup reply for a stale page keeps the newer kept copy's edit to an entry", async () => {
  reset("account-a");
  app.state = withMeal("account-a", 10, 100);
  pushStub(() => {
    store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [] });
    store[app.ownerKey()] = "account-b";
    store[app.accountKey("account-a")] = JSON.stringify(withMeal("account-a", 20, 200));
  });
  await realPush();
  const kept = JSON.parse(store[app.accountKey("account-a")]);
  assert.equal(kept.food.days["2026-12-10"].find((e) => e.id === "meal-1").kcal, 200);
  assert.ok(kept.lastCloud, "the backup still counts as done");
  app.session = null;
});

test("a save on a page left on an account still writes its own edit over the kept copy's older one", () => {
  reset("account-a");
  app.state = withMeal("account-a", 10, 300);
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [] });
  store[app.ownerKey()] = "account-b";
  store[app.accountKey("account-a")] = JSON.stringify(withMeal("account-a", 20, 200));
  app.schedulePush = () => {};
  app.save();
  assert.equal(JSON.parse(store[app.accountKey("account-a")]).food.days["2026-12-10"][0].kcal, 300);
});

test("a guest page signing in keeps a newer guest tab's edit to an entry in the main copy", () => {
  reset(null);
  app.state = withMeal(null, 10, 100);
  store[app.KEY] = JSON.stringify(withMeal(null, 20, 200));
  app.claimLocalFor("account-a");
  assert.equal(app.state.food.days["2026-12-10"][0].kcal, 200);
  assert.equal(JSON.parse(store[app.KEY]).food.days["2026-12-10"][0].kcal, 200);
});

test("restoring a backup on a page left on an account replaces that account's kept copy instead of joining it", async () => {
  reset("account-a");
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [] });
  store[app.ownerKey()] = "account-b";
  store[app.accountKey("account-a")] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-a", updatedAt: Date.now() + 1000, sessions: [session("before-restore")] });
  app.schedulePush = () => {};
  app.replaceState({ ...app.migrate({ sessions: [] }), ownerId: "account-a", sessions: [session("from-backup")] });
  app.save({ replace: true });
  assert.deepEqual(app.state.sessions.map((x) => x.id), ["s-from-backup"]);
  assert.deepEqual(JSON.parse(store[app.accountKey("account-a")]).sessions.map((x) => x.id), ["s-from-backup"]);
  const { readFileSync } = await import("node:fs");
  const actions = readFileSync(new URL("../logger/js/shell/actions.js", import.meta.url), "utf8");
  const restore = actions.slice(actions.indexOf("Restore this backup?"), actions.indexOf("Backup restored."));
  assert.match(restore, /app\.save\(\{ replace: true \}\)/, "the restore saves with replace");
});

test("a failed backup restore in an older tab can be retried without replacing either other account's data", (t) => {
  reset("account-a");
  t.mock.method(app, "schedulePush", () => {});
  const copy = (ownerId, id) => ({ ...app.migrate({ sessions: [] }), ownerId, sessions: [session(id)] });
  const aKey = app.accountKey("account-a");
  const cKey = app.accountKey("account-c");
  const original = JSON.stringify(copy("account-a", "before"));
  const active = JSON.stringify(copy("account-b", "b"));
  const other = JSON.stringify(copy("account-c", "c"));
  store[aKey] = original;
  store[app.KEY] = active;
  store[app.ownerKey()] = "account-b";
  store[cKey] = other;

  // A restores in the older tab while B owns the main copy and C is signed out.
  app.replaceState(copy("account-a", "restored"));
  full = aKey;
  try {
    app.save({ replace: true });
    assert.match(toasts.at(-1), /couldn't save/i);
    assert.equal(store[aKey], original);
    assert.equal(store[app.KEY], active);
    assert.equal(store[cKey], other);
    assert.equal(store[app.ownerKey()], "account-b");
  } finally { full = false; }

  toasts.length = 0;
  app.save({ replace: true });
  assert.equal(toasts.length, 0);
  assert.deepEqual(JSON.parse(store[aKey]).sessions.map((row) => row.id), ["s-restored"]);
  assert.equal(store[app.KEY], active);
  assert.equal(store[cKey], other);
  assert.equal(store[app.ownerKey()], "account-b");

  // Start from B's persisted copy so the assertions cannot pass using A's in-memory state.
  app.replaceState(app.migrate(JSON.parse(store[app.KEY])));
  for (const [owner, id] of [["account-c", "c"], ["account-a", "restored"], ["account-b", "b"]]) {
    assert.equal(app.claimLocalFor(owner), true);
    assert.equal(app.state.ownerId, owner);
    assert.deepEqual(app.state.sessions.map((row) => row.id), ["s-" + id]);
  }
});
