// Exercise the file picker callback against real local save and account routing, with synthetic data only.
import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../logger/js/runtime.js";

let restore, fullKey;
const store = new Map();
globalThis.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem(key, value) {
    if (key === fullKey) throw new Error("QuotaExceededError");
    store.set(key, String(value));
  },
  removeItem: key => store.delete(key),
};
globalThis.window = globalThis;
globalThis.document = {
  addEventListener() {},
  documentElement: { dataset: {} },
  querySelector: selector => ({
    addEventListener(event, listener) {
      if (selector === "#importFile" && event === "change") restore = listener;
    },
  }),
};
await import("../logger/js/data/state.js");
await import("../logger/js/shared/cloud.js");
await import("../logger/js/shell/actions.js");

function copy(ownerId, id) {
  return { version: 2, ownerId, sessions: [{ id, date: "2026-12-01", exercises: [], entries: [] }] };
}
function setup() {
  store.clear();
  fullKey = null;
  const events = [];
  app.replaceState(app.migrate(copy("A", "original")));
  app.session = { user: { id: "A" } };
  app.ui = { drafts: { pending: true }, open: "original" };
  app.ask = async () => true;
  app.toast = message => events.push(message);
  app.schedulePush = () => events.push("push");
  app.applyTheme = () => events.push("theme");
  app.render = () => events.push("render");
  store.set(app.KEY, JSON.stringify(copy("B", "active")));
  store.set(app.ownerKey(), "B");
  store.set(app.accountKey("A"), JSON.stringify(app.state));
  return events;
}
function pick(read = async () => JSON.stringify(copy(null, "restored"))) {
  return restore({ target: { files: [{ text: read }] } });
}

test("a full device leaves the original state and drafts intact until a retry succeeds", async () => {
  const events = setup();
  const before = new Map(store), original = app.state;
  fullKey = app.accountKey("A");
  await pick();
  assert.equal(events.length, 1);
  assert.match(events[0], /couldn't save/i);
  assert.deepEqual(store, before);
  assert.equal(app.state, original);
  assert.deepEqual(app.ui.drafts, { pending: true });
  assert.equal(app.ui.open, "original");

  events.length = 0;
  fullKey = null;
  await pick();
  assert.equal(JSON.parse(store.get(app.accountKey("A"))).sessions[0].id, "restored");
  assert.equal(store.get(app.KEY), before.get(app.KEY));
  assert.equal(store.get(app.ownerKey()), "B");
  assert.deepEqual(app.ui.drafts, {});
  assert.equal(events.filter(e => e === "push").length, 1);
  assert.equal(events.at(-1), "Backup restored.");
});

for (const point of ["file read", "confirmation"]) {
  test("a switch during " + point + " stops the restore", async () => {
    const events = setup(), before = new Map(store);
    const switchAccount = () => {
      app.replaceState(app.migrate(copy("B", "active")));
      app.session = { user: { id: "B" } };
      app.authEpoch++;
    };
    app.ask = async () => {
      if (point === "confirmation") switchAccount();
      return true;
    };
    await pick(async () => {
      if (point === "file read") switchAccount();
      return JSON.stringify(copy(null, "restored"));
    });
    assert.equal(app.state.sessions[0].id, "active");
    assert.deepEqual(store, before);
    assert.equal(events.length, 1);
    assert.match(events[0], /account changed/i);
  });
}

test("a same-account refresh permits restore and retains the device lock", async () => {
  const events = setup();
  const lock = { enabled: true, updatedAt: 100 };
  app.state.appLock = lock;
  app.ask = async () => { app.session = { user: { id: "A" } }; return true; };
  await pick(async () => JSON.stringify({ ...copy("old", "imported"), appLock: { enabled: false } }));
  const saved = JSON.parse(store.get(app.accountKey("A")));
  assert.equal(saved.ownerId, "A");
  assert.deepEqual(saved.appLock, lock);
  assert.equal(events.at(-1), "Backup restored.");
});

test("signing out and back in during confirmation cancels the pending restore", async () => {
  const events = setup(), original = app.state;
  app.ask = async () => { app.authEpoch += 2; return true; };
  await pick();
  assert.equal(app.state, original);
  assert.equal(events.length, 1);
  assert.match(events[0], /account changed/i);
});

test("guest restore ignores a file owner and leaves the other tab's main copy alone", async () => {
  setup();
  app.session = null;
  app.state.ownerId = null;
  const main = store.get(app.KEY);
  await pick(async () => JSON.stringify(copy("B", "imported")));
  assert.equal(store.get(app.KEY), main);
  const saved = JSON.parse(store.get(app.guestKey()));
  assert.equal(saved.ownerId, null);
  assert.equal(saved.sessions[0].id, "imported");
});

test("cancelling leaves the existing workout untouched", async () => {
  const events = setup(), before = new Map(store);
  app.ask = async () => false;
  await pick();
  assert.deepEqual(store, before);
  assert.equal(app.state.sessions[0].id, "original");
  assert.deepEqual(events, []);
});

test("a missing storage read cannot redirect a restore into another account's main copy", async (t) => {
  const events = setup(), before = new Map(store), original = app.state;
  const read = localStorage.getItem;
  t.mock.method(localStorage, "getItem", key => {
    if (key === app.ownerKey()) throw new Error("Storage unavailable");
    return read(key);
  });
  await pick();
  assert.deepEqual(store, before);
  assert.equal(app.state, original);
  assert.equal(events.length, 1);
  assert.match(events[0], /couldn't save/i);
});

for (const problem of ["absent marker", "conflicting marker", "missing account routing"]) {
  test("restore stops when ownership is ambiguous: " + problem, async (t) => {
    const events = setup(), original = app.state;
    if (problem === "absent marker") store.delete(app.ownerKey());
    if (problem === "conflicting marker") store.set(app.ownerKey(), "A");
    if (problem === "missing account routing") {
      const accountKey = app.accountKey;
      app.accountKey = undefined;
      t.after(() => { app.accountKey = accountKey; });
    }
    const before = new Map(store);
    await pick();
    assert.deepEqual(store, before);
    assert.equal(app.state, original);
    assert.equal(events.length, 1);
    assert.match(events[0], /couldn't save/i);
  });
}

test("an older save implementation is never called for a restore", async (t) => {
  const events = setup(), original = app.state;
  const save = app.save;
  const legacySave = t.mock.fn(() => {});
  app.save = legacySave;
  t.after(() => { app.save = save; });
  await pick();
  assert.equal(legacySave.mock.calls.length, 0);
  assert.equal(app.state, original);
  assert.equal(events.length, 1);
  assert.match(events[0], /reload/i);
});

test("a signed-in tab cannot restore over a guest's main copy", async () => {
  const events = setup(), original = app.state;
  store.delete(app.ownerKey());
  store.set(app.KEY, JSON.stringify(copy(null, "guest")));
  const before = new Map(store);
  await pick();
  assert.deepEqual(store, before);
  assert.equal(app.state, original);
  assert.equal(events.length, 1);
  assert.match(events[0], /couldn't save/i);
});

for (const destination of ["main", "kept", "guest"]) {
  test(`a newer lock in the ${destination} copy cancels a stale restore`, async () => {
    const events = setup(), original = app.state;
    if (destination === "main") store.set(app.ownerKey(), "A");
    if (destination === "guest") {
      app.session = null;
      original.ownerId = null;
    }
    const key = destination === "main" ? app.KEY : destination === "guest" ? app.guestKey() : app.accountKey("A");
    store.set(key, JSON.stringify(original));
    let before;
    app.ask = async () => {
      const next = { ...original, appLock: { enabled: true, updatedAt: 100 } };
      store.set(key, JSON.stringify(next));
      before = new Map(store);
      return true;
    };
    await pick();
    assert.deepEqual(store, before);
    assert.equal(app.state, original);
    assert.deepEqual(app.ui.drafts, { pending: true });
    assert.equal(events.length, 1);
    assert.match(events[0], /couldn't save/i);
  });
}

test("a kept copy with a different owner is never replaced", async () => {
  const events = setup(), original = app.state;
  store.set(app.accountKey("A"), JSON.stringify(copy("C", "other")));
  const before = new Map(store);
  await pick();
  assert.deepEqual(store, before);
  assert.equal(app.state, original);
  assert.equal(events.length, 1);
  assert.match(events[0], /couldn't save/i);
});

test("an unreadable kept copy is not treated as empty", async () => {
  const events = setup(), original = app.state;
  store.set(app.accountKey("A"), "null");
  const before = new Map(store);
  await pick();
  assert.deepEqual(store, before);
  assert.equal(app.state, original);
  assert.equal(events.length, 1);
  assert.match(events[0], /couldn't save/i);
});

test("a different account's lock does not prevent restoring into a matching kept copy", async () => {
  const events = setup();
  const other = JSON.stringify({ ...copy("B", "active"), appLock: { enabled: true, updatedAt: 200 } });
  store.set(app.KEY, other);
  const lock = { enabled: true, method: "platform", updatedAt: 100 };
  app.state.appLock = lock;
  store.set(app.accountKey("A"), JSON.stringify(app.state));
  await pick();
  assert.equal(store.get(app.KEY), other);
  const saved = JSON.parse(store.get(app.accountKey("A")));
  assert.deepEqual(saved.appLock, lock);
  assert.equal(saved.sessions[0].id, "restored");
  assert.equal(events.at(-1), "Backup restored.");
});
