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

const realClearPhotos = app.clearPhotoStore;
const realDisconnect = app.disconnectOura;

/* A tiny stand-in for the photo database: enough for clear and cursor deletes. */
function photoDb(rows) {
  const data = new Map(rows.map((p) => [p.id, p]));
  const db = {
    transaction() {
      const t = { oncomplete: null, onerror: null };
      const done = () => setTimeout(() => t.oncomplete && t.oncomplete(), 0);
      t.objectStore = () => ({
        clear() { data.clear(); done(); },
        openCursor() {
          const q = { onsuccess: null, result: null };
          const ids = [...data.keys()];
          let i = 0;
          const step = () => {
            if (i >= ids.length) { q.result = null; q.onsuccess && q.onsuccess(); done(); return; }
            const id = ids[i++];
            q.result = { value: data.get(id), delete() { data.delete(id); }, continue() { setTimeout(step, 0); } };
            q.onsuccess && q.onsuccess();
          };
          setTimeout(step, 0);
          return q;
        },
      });
      return t;
    },
  };
  return { db, data };
}

test("deleting an account never removes another account's main copy, its photos or its Face ID", async () => {
  reset("account-b");
  app.state.sessions.push(session("b"));
  app.claimLocalFor("account-b");   // account B in the main copy
  store[app.accountKey("account-a")] = JSON.stringify({ ...app.migrate({ sessions: [session("a")] }), ownerId: "account-a" });
  store["insight-lock-cred:account-b"] = "cred-b";
  store["insight-lock-cred-id"] = "account-b";   // account B's Face ID is the one this phone uses
  store["insight-ai-consent:account-b"] = "1";
  const { db, data } = photoDb([{ id: "pa", owner: "account-a" }, { id: "pb", owner: "account-b" }, { id: "pg", owner: null }]);
  app.idb = async () => db;
  app.PH = { list: [...data.values()], urls: {} };
  app.clearPhotoStore = realClearPhotos;
  // A page left on account A deletes account A.
  app.replaceState(app.migrate(JSON.parse(store[app.accountKey("account-a")])));
  app.session = { user: { id: "account-a" } };
  app.ui = {};
  await app.eraseThisPhone();
  const main = JSON.parse(store[app.KEY]);
  assert.equal(main.ownerId, "account-b");
  assert.deepEqual(main.sessions.map((s) => s.id), ["s-b"]);
  assert.equal(store[app.ownerKey()], "account-b");
  assert.equal(store[app.accountKey("account-a")], undefined);
  assert.deepEqual([...data.keys()].sort(), ["pb", "pg"], "only account A's photos go");
  assert.deepEqual(app.PH.list.map((p) => p.id).sort(), ["pb", "pg"]);
  assert.equal(store["insight-ai-consent:account-b"], "1");
  assert.equal(store["insight-lock-cred:account-b"], "cred-b", "account B's Face ID stays");
  assert.equal(app.state.ownerId || null, null, "the page starts empty, not on account B's data");
  assert.deepEqual(app.state.sessions, []);
  app.session = null;
});

test("deleting the account in the main copy clears it; erasing signed out still clears every photo", async () => {
  reset("account-a");
  app.state.sessions.push(session("a"));
  app.claimLocalFor("account-a");
  const { db, data } = photoDb([{ id: "pa", owner: "account-a" }, { id: "pg", owner: null }]);
  app.idb = async () => db;
  app.PH = { list: [...data.values()], urls: {} };
  app.clearPhotoStore = realClearPhotos;
  app.session = { user: { id: "account-a" } };
  app.ui = {};
  await app.eraseThisPhone();
  assert.equal(store[app.KEY], undefined);
  assert.equal(store[app.ownerKey()], undefined);
  assert.deepEqual([...data.keys()], ["pg"]);
  app.session = null;
  await app.eraseThisPhone();
  assert.deepEqual([...data.keys()], [], "a signed-out erase takes every photo");
});

test("two tabs of one account saving the main copy keep each other's work", () => {
  reset("account-a");
  app.schedulePush = () => {};
  app.claimLocalFor("account-a");
  app.save();   // this tab's last write of the main copy
  // Another tab of account A saves a workout this tab never saw.
  const other = JSON.parse(store[app.KEY]);
  other.sessions.push(session("other-tab"));
  other.updatedAt = Date.now() + 1000;
  store[app.KEY] = JSON.stringify(other);
  store[`${app.KEY}:written`] = "another-tab";
  app.state.sessions.push(session("this-tab"));
  app.save();
  assert.deepEqual(JSON.parse(store[app.KEY]).sessions.map((s) => s.id).sort(), ["s-other-tab", "s-this-tab"]);
  assert.deepEqual(app.state.sessions.map((s) => s.id).sort(), ["s-other-tab", "s-this-tab"]);
});

test("a page's own back-to-back saves don't re-read the main copy", () => {
  reset("account-a");
  app.schedulePush = () => {};
  app.claimLocalFor("account-a");
  app.save();
  let reads = 0;
  const get = localStorage.getItem;
  localStorage.getItem = (k) => { if (k === app.KEY) reads += 1; return get(k); };
  app.state.sessions.push(session("x")); app.save();
  app.state.sessions.push(session("y")); app.save();
  localStorage.getItem = get;
  assert.equal(reads, 0);
});

test("an Oura disconnect that returns after another account signed in leaves that account's Oura alone", async () => {
  reset("account-a");
  app.claimLocalFor("account-a");
  app.state.oura = { connected: true, lastSync: 5, days: { "2026-12-10": { score: 80 } } };
  app.session = { user: { id: "account-a" }, access_token: "t" };
  app.ask = async () => true;
  let finish;
  app.sb = { functions: { invoke: () => new Promise((r) => { finish = r; }) } };
  const pending = realDisconnect();
  await new Promise((r) => setTimeout(r, 0));
  app.session = { user: { id: "account-b" }, access_token: "t2" };
  app.authEpoch += 1;
  app.state.ownerId = "account-b";
  app.state.oura = { connected: true, lastSync: 7, days: { "2026-12-11": { score: 90 } } };
  finish({ error: null });
  await pending;
  assert.equal(app.state.oura.connected, true);
  assert.ok(app.state.oura.days["2026-12-11"]);
  app.session = null; app.sb = null;
});
