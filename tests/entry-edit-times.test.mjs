import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../logger/js/runtime.js";

const store = {};
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  key: (i) => Object.keys(store)[i] ?? null,
  get length() { return Object.keys(store).length; },
};
globalThis.window = globalThis;
globalThis.document = {
  addEventListener() {}, removeEventListener() {},
  documentElement: { dataset: {}, classList: { add() {}, remove() {} }, style: { setProperty() {} } },
  body: {}, head: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, createElement: () => ({}),
};

await import("../logger/js/data/state.js");
await import("../logger/js/shared/cloud.js");
await import("../logger/js/pages/privacy.js");
await import("../logger/js/pages/food.js");
await import("../logger/js/pages/cardio.js");
await import("../logger/js/shared/weekly.js");

const DAY = "2026-12-10";
const meal = (kcal, mod) => ({ id: "meal-1", meal: "breakfast", name: "Oats", base: { kcal, p: 0, c: 0, f: 0 }, servings: 1, ...(mod ? { mod } : {}) });
const run = (kcal, mod) => ({ id: "run-1", machine: "treadmill", date: DAY, segments: [{ min: kcal }], ...(mod ? { mod } : {}) });

function reset(ownerId, build) {
  for (const k of Object.keys(store)) delete store[k];
  app.session = null;
  app.ui = {};
  app.toast = () => {};
  app.render = () => {};
  app.applyTheme = () => {};
  app.schedulePush = () => {};
  app.meas = () => (app.state.measurements ||= {});
  const st = app.migrate({ sessions: [] });
  st.ownerId = ownerId;
  if (build) build(st);
  app.replaceState(st);   // as at load: what's here now counts as already saved
}
const kcalOf = (st) => st.food.days[DAY].find((e) => e.id === "meal-1").base.kcal;

test("editing a meal marks it changed; an unrelated save leaves its edit time alone", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100)]; });
  app.state.theme = "dark"; app.save();
  assert.equal(app.state.food.days[DAY][0].mod, undefined, "an untouched entry gets no edit time");
  app.state.food.days[DAY][0].base.kcal = 150; app.foodTouch();
  const first = app.state.food.days[DAY][0].mod;
  assert.ok(first > 0);
  app.state.theme = "light"; app.save();
  assert.equal(app.state.food.days[DAY][0].mod, first);
});

test("a stale tab saving something unrelated keeps another tab's newer meal edit in the kept copy", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100)]; st.updatedAt = 10; });
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [] });
  store[app.ownerKey()] = "account-b";
  const kept = { ...app.migrate({ sessions: [] }), ownerId: "account-a", updatedAt: 20 };
  kept.food.days[DAY] = [meal(200, Date.now() - 1000)];
  store[app.accountKey("account-a")] = JSON.stringify(kept);
  app.state.theme = "dark"; app.save();
  const saved = JSON.parse(store[app.accountKey("account-a")]);
  assert.equal(kcalOf(saved), 200);
  assert.equal(saved.theme, "dark");
});

test("the stale tab's own later edit to that meal still wins", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100)]; st.updatedAt = 10; });
  store[app.KEY] = JSON.stringify({ ...app.migrate({ sessions: [] }), ownerId: "account-b", sessions: [] });
  store[app.ownerKey()] = "account-b";
  const kept = { ...app.migrate({ sessions: [] }), ownerId: "account-a", updatedAt: 20 };
  kept.food.days[DAY] = [meal(200, Date.now() - 1000)];
  store[app.accountKey("account-a")] = JSON.stringify(kept);
  app.state.food.days[DAY][0].base.kcal = 300; app.foodTouch();
  assert.equal(kcalOf(JSON.parse(store[app.accountKey("account-a")])), 300);
});

test("a cloud pull keeps whichever edit of the same meal is newer, and this phone's on a tie", () => {
  for (const [localMod, remoteMod, want] of [[5, 9, 200], [9, 5, 100], [7, 7, 100], [0, 0, 100]]) {
    reset("account-a", (st) => { st.food.days[DAY] = [meal(100, localMod)]; });
    const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
    remote.food.days[DAY] = [meal(200, remoteMod)];
    app.mergeRemote(remote);
    assert.equal(kcalOf(app.state), want, `local ${localMod}, cloud ${remoteMod}`);
  }
});

test("a meal pulled from the cloud keeps its own edit time through the next save", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; });
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.days[DAY] = [meal(200, 9)];
  app.mergeRemote(remote);
  app.save();
  assert.equal(app.state.food.days[DAY][0].mod, 9);
});

test("saved foods, cardio sessions and saved cardio keep the newer edit too", () => {
  reset("account-a", (st) => {
    st.food.saved = [{ id: "fav-1", name: "Old", base: { kcal: 1, p: 0, c: 0, f: 0 }, mod: 5 }];
    st.cardio = { sessions: [run(20, 5)], saved: [{ id: "sv-1", name: "Old", mod: 9 }], deleted: [], goalMin: 150, live: null, updatedAt: 0 };
  });
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.saved = [{ id: "fav-1", name: "New", base: { kcal: 2, p: 0, c: 0, f: 0 }, mod: 9 }];
  remote.cardio = { sessions: [run(40, 9)], saved: [{ id: "sv-1", name: "Cloud", mod: 5 }], deleted: [], goalMin: 150, live: null, updatedAt: 0 };
  app.mergeRemote(remote);
  assert.equal(app.state.food.saved.find((x) => x.id === "fav-1").name, "New");
  assert.equal(app.state.cardio.sessions.find((x) => x.id === "run-1").segments[0].min, 40);
  assert.equal(app.state.cardio.saved.find((x) => x.id === "sv-1").name, "Old");
});

test("editing a cardio session marks it changed", () => {
  reset("account-a", (st) => { st.cardio = { sessions: [run(20)], saved: [], deleted: [], goalMin: 150, live: null, updatedAt: 0 }; });
  app.state.cardio.sessions[0].segments[0].min = 25; app.cardioTouch();
  assert.ok(app.state.cardio.sessions[0].mod > 0);
});

test("a delete still beats any edit", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; st.food.deleted = ["meal-1"]; st.food.days[DAY] = []; });
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.days[DAY] = [meal(200, Date.now())];
  app.mergeRemote(remote);
  assert.deepEqual(app.state.food.days[DAY] || [], []);
});

test("an edit beats the copy it was made from even when that copy's device clock ran ahead", () => {
  const ahead = Date.now() + 10 * 60 * 1000;
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, ahead)]; });
  app.state.food.days[DAY][0].base.kcal = 120; app.foodTouch();
  const fixed = app.state.food.days[DAY][0];
  assert.ok(fixed.mod > ahead);
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.days[DAY] = [meal(100, ahead)];
  app.mergeRemote(remote);
  assert.equal(kcalOf(app.state), 120);
});

test("entries saved before edit times use the times they already carry", () => {
  reset("account-a", (st) => {
    st.food.days[DAY] = [{ ...meal(100), updatedAt: "2026-12-01T10:00:00.000Z" }];
    st.cardio = { sessions: [{ ...run(20), loggedAt: 1000 }], saved: [], deleted: [], goalMin: 150, live: null, updatedAt: 0 };
  });
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.days[DAY] = [{ ...meal(200), updatedAt: "2026-12-02T10:00:00.000Z" }];
  remote.cardio = { sessions: [{ ...run(40), loggedAt: 500 }], saved: [], deleted: [], goalMin: 150, live: null, updatedAt: 0 };
  app.mergeRemote(remote);
  assert.equal(kcalOf(app.state), 200);
  assert.equal(app.state.cardio.sessions[0].segments[0].min, 20);
});

test("a restored backup's entries beat newer cloud edits made before the restore", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; });
  app.save({ replace: true });
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.days[DAY] = [meal(200, Date.now() - 1000)];
  app.mergeRemote(remote);
  assert.equal(kcalOf(app.state), 100);
});

test("an older app's edit to a meal that already has an edit time still counts", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [{ ...meal(300, 1000), updatedAt: new Date(5000).toISOString() }]; });
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.days[DAY] = [meal(200, 3000)];
  app.mergeRemote(remote);
  assert.equal(kcalOf(app.state), 300);
});
