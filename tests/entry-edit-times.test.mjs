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

const realPush = app.cloudPush;
function signIn(id) { app.session = { user: { id }, access_token: `${id}-token` }; }

test("a push's reply brings another phone's newer meal edit, and a reply that only reorders keys saves nothing", async () => {
  reset("account-a", (st) => { st.food.days["2026-12-09"] = [{ ...meal(50, 3), id: "meal-0" }]; st.food.days[DAY] = [meal(100, 5)]; });
  signIn("account-a");
  let saves = 0;
  const realSave = app.save;
  app.save = (o) => { saves += 1; return realSave(o); };
  const reply = JSON.parse(JSON.stringify({ food: { ...app.state.food, days: { ...app.state.food.days, [DAY]: [meal(200, 9)] } }, cardio: app.state.cardio }));
  app.sb = { rpc: async () => ({ data: reply, error: null }) };
  await realPush();
  assert.equal(kcalOf(app.state), 200);
  assert.equal(app.state.food.days[DAY][0].mod, 9, "the pulled edit keeps its own time");
  assert.equal(saves, 1);
  const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().reverse().map((k) => [k, sorted(v[k])])) : v;
  app.sb = { rpc: async () => ({ data: sorted(JSON.parse(JSON.stringify({ food: app.state.food, cardio: app.state.cardio }))), error: null }) };
  await realPush();
  assert.equal(saves, 1, "same entries in another key order");
  app.save = realSave;
});

test("an edit made while the push was out stays over the reply", async () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; });
  signIn("account-a");
  const reply = JSON.parse(JSON.stringify({ food: app.state.food, cardio: app.state.cardio }));
  app.sb = { rpc: async () => { app.state.food.days[DAY][0].base.kcal = 300; app.foodTouch(); return { data: reply, error: null }; } };
  await realPush();
  assert.equal(kcalOf(app.state), 300);
});

test("a reply that lands after another account signed in is not merged into that account", async () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; });
  signIn("account-a");
  const reply = { food: { days: { [DAY]: [{ ...meal(999, Date.now()), id: "a-only" }] }, saved: [], deleted: [], updatedAt: 1 }, cardio: null };
  app.sb = { rpc: async () => { signIn("account-b"); app.authEpoch = (app.authEpoch || 0) + 1; return { data: reply, error: null }; } };
  await realPush();
  assert.equal(app.state.food.days[DAY].some((e) => e.id === "a-only"), false);
});
test("an older app's edit to a meal that already has an edit time still counts", () => {
  reset("account-a", (st) => { st.food.days[DAY] = [{ ...meal(300, 1000), updatedAt: new Date(5000).toISOString() }]; });
  const remote = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  remote.food.days[DAY] = [meal(200, 3000)];
  app.mergeRemote(remote);
  assert.equal(kcalOf(app.state), 300);
});

test("a restored backup's meals stand through a pull until its backup lands, then sync as usual", async () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; });
  signIn("account-a");
  app.state.restoreId = "r-1"; app.state.restoreSent = null;   // as the restore handler leaves it when signed in
  const cloud = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  cloud.food.deleted = ["meal-1"]; cloud.food.days[DAY] = [];
  app.mergeRemote(cloud);
  assert.equal(kcalOf(app.state), 100, "a pull before the backup doesn't drop the restored meal");
  let sent = null;
  app.sb = { rpc: async (_, { p_data }) => { sent = p_data; return { data: { food: p_data.food, cardio: p_data.cardio }, error: null }; } };
  await realPush();
  assert.equal(sent.restoreId, "r-1");
  assert.equal(app.restorePending(), false);
  assert.equal(JSON.parse(store[app.KEY]).restoreSent, "r-1", "kept across a reload");
  assert.equal("restoreId" in app.userDataBlob(), false, "later pushes don't carry the restore");
  app.mergeRemote(cloud);
  assert.deepEqual(app.state.food.days[DAY] || [], [], "afterwards a deletion from another phone applies again");
});

test("a reply or a pull from before a restore never undoes the restored meals", async () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; });
  signIn("account-a");
  const before = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  before.food.deleted = ["meal-1"]; before.food.days[DAY] = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  app.sb = { rpc: async () => { await gate; return { data: { food: before.food, cardio: before.cardio }, error: null }; } };
  const old = realPush();   // went out before the restore
  app.state.restoreId = "r-9"; app.state.restoreSent = null;   // the restore
  app.sb = { rpc: async (_, { p_data }) => ({ data: { food: p_data.food, cardio: p_data.cardio, restoreId: "r-9" }, error: null }) };
  await realPush();   // the restore's own push lands first
  assert.equal(app.restorePending(), false);
  release(); await old;
  assert.equal(kcalOf(app.state), 100, "the earlier push's reply doesn't delete the restored meal");
  let answer;
  const pulled = new Promise((r) => { answer = r; });
  app.sb = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => pulled }) }) }) };
  const pull = app.cloudPull();
  app.state.restoreId = "r-10"; app.state.restoreSent = "r-10";
  answer({ data: { data: before }, error: null }); await pull;
  assert.equal(kcalOf(app.state), 100, "a pull that started before a restore doesn't apply");
});

test("a pull that began while a restore waited to go up never undoes the restored meals", async () => {
  reset("account-a", (st) => { st.food.days[DAY] = [meal(100, 5)]; });
  signIn("account-a");
  app.state.restoreId = "r-11"; app.state.restoreSent = null;   // the restore, not backed up yet
  const before = { ...app.migrate({ sessions: [] }), ownerId: "account-a" };
  before.food.deleted = ["meal-1"]; before.food.days[DAY] = [];
  let answer;
  const pulled = new Promise((r) => { answer = r; });
  app.sb = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => pulled }) }) }) };
  const pull = app.cloudPull();   // reads the cloud copy from before the restore
  app.sb = { rpc: async (_, { p_data }) => ({ data: { food: p_data.food, cardio: p_data.cardio, restoreId: "r-11" }, error: null }) };
  await realPush();   // the restore's push lands first
  assert.equal(app.restorePending(), false);
  answer({ data: { data: before }, error: null }); await pull;
  assert.equal(kcalOf(app.state), 100, "the pull's older copy doesn't delete the restored meal");
});

test("another phone's restore wins over a deletion this phone kept from before it, once", async () => {
  reset("account-a", (st) => { st.food.deleted = ["meal-1"]; st.food.days[DAY] = []; st.cardio.deleted = ["run-1", "run-old"]; });
  signIn("account-a");   // phone B deleted the meal and the run long ago
  const restored = { ...app.migrate({ sessions: [] }), ownerId: "account-a", restoreId: "r-a" };   // phone A restored a backup that has both
  restored.food.days[DAY] = [meal(100, 5)]; restored.cardio.sessions = [run(30, 5)];
  let answer;
  app.sb = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => answer }) }) }) };
  answer = Promise.resolve({ data: { data: JSON.parse(JSON.stringify(restored)) }, error: null });
  await app.cloudPull();
  assert.equal(kcalOf(app.state), 100, "the restored meal stays on this phone");
  assert.deepEqual(app.state.cardio.sessions.map((s) => s.id), ["run-1"]);
  assert.deepEqual(app.state.food.deleted, [], "and this phone won't send its old deletion back up");
  assert.deepEqual(app.state.cardio.deleted, ["run-old"], "a deletion of something the restore doesn't hold stays");
  assert.equal(app.restorePending(), false);
  assert.equal("restoreId" in app.userDataBlob(), false, "another phone's restore isn't sent back as this one's");
  app.state.food.days[DAY] = []; app.state.food.deleted = ["meal-1"]; app.save();   // deleted again here, after the restore
  answer = Promise.resolve({ data: { data: JSON.parse(JSON.stringify(restored)) }, error: null });
  await app.cloudPull();
  assert.deepEqual(app.state.food.days[DAY] || [], [], "a deletion made after the restore holds");
  reset("account-a", (st) => { st.food.deleted = ["meal-1"]; st.food.days[DAY] = []; });
  signIn("account-a");
  app.sb = { rpc: async () => ({ data: JSON.parse(JSON.stringify(restored)), error: null }) };
  await realPush();
  assert.equal(kcalOf(app.state), 100, "a push's reply with another phone's restore counts the same");
  assert.deepEqual(app.state.food.deleted, []);
});

test("a turned-back push adopts another phone's restore before it merges", async () => {
  reset("account-a", (st) => { st.food.deleted = ["meal-1"]; st.food.days[DAY] = []; st.cloudRev = 4; });
  signIn("account-a");
  const restored = { ...app.migrate({ sessions: [] }), ownerId: "account-a", restoreId: "r-a", serverRev: 5 };
  restored.food.days[DAY] = [meal(100, 5)];
  let sent = null;
  app.sb = { rpc: async (_, { p_data }) => { sent = p_data; return { data: { conflict: true, data: JSON.parse(JSON.stringify(restored)) }, error: null }; } };
  await realPush();
  assert.equal(sent.seenRev, 4);
  assert.equal(kcalOf(app.state), 100, "the restored meal stays");
  assert.deepEqual(app.state.food.deleted, [], "so the next push can't delete it again");
  assert.equal(app.state.cloudRev, 5);
});

test("restore times survive a reload and an old copy without them isn't restoring", () => {
  const m = app.migrate({ sessions: [], restoreId: "r-2", restoreSent: "r-1" });
  assert.equal(m.restoreId, "r-2"); assert.equal(m.restoreSent, "r-1");
  assert.equal(app.restorePending(m), true);
  assert.equal(app.restorePending(app.migrate({ sessions: [] })), false);
});

test("the restore handler marks a signed-in restore for the next backup", async () => {
  const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../logger/js/shell/actions.js", import.meta.url), "utf8"));
  assert.match(src, /m\.restoreId = `\$\{app\.uid\(\)\}[^`]*`; m\.restoreSent = app\.session \? null : m\.restoreId;/);
});

test("a push's reply can't bring back a meal or cardio session from a deleted date range", async () => {
  const at = Date.now();
  reset("account-a", (st) => { st.purges = [{ from: DAY, to: DAY, at, deletedAt: at, synced: true }]; });
  signIn("account-a");
  const reply = JSON.parse(JSON.stringify({ food: app.state.food, cardio: app.state.cardio }));
  reply.food.days[DAY] = [{ ...meal(400), id: "old-meal", updatedAt: new Date(at - 60000).toISOString() }];
  reply.cardio.sessions = [{ ...run(30), id: "old-run", loggedAt: at - 60000 }];
  app.sb = { rpc: async () => ({ data: reply, error: null }) };
  await realPush();
  assert.equal((app.state.food.days[DAY] || []).some((e) => e.id === "old-meal"), false);
  assert.equal(app.state.cardio.sessions.some((e) => e.id === "old-run"), false);
});

test("a push that the cloud turns back merges the other phone's save and pushes again with what it saw", async () => {
  reset("account-a", (st) => { st.cloudRev = 4; st.sessions = [{ id: "mine", date: DAY, entries: [], finishedAt: null }]; });
  signIn("account-a");
  const other = { ...app.migrate({ sessions: [] }), ownerId: "account-a", serverRev: 6 };
  other.sessions = [{ id: "theirs", date: DAY, entries: [], finishedAt: `${DAY}T10:00:00` }];
  other.measurements = { [DAY]: { at: 9, weight: 80 } };
  const sent = [];
  let saves = 0;
  const realSave = app.save;
  app.save = (o) => { saves += 1; return realSave(o); };
  app.sb = { rpc: async (_, { p_data }) => { sent.push(p_data); return sent.length === 1 ? { data: { conflict: true, data: other }, error: null } : { data: { ...p_data, serverRev: 7 }, error: null }; } };
  await realPush();
  assert.equal(sent[0].seenRev, 4);
  assert.deepEqual(app.state.sessions.map((s) => s.id).sort(), ["mine", "theirs"]);
  assert.equal(app.state.measurements[DAY].weight, 80);
  assert.equal(app.state.cloudRev, 6);
  assert.equal(saves, 1, "the merged copy is saved, which pushes it again");
  await realPush();
  assert.equal(sent[1].seenRev, 6);
  assert.equal(app.state.cloudRev, 7);
  app.save = realSave;
});

test("a pull records the cloud copy it merged, and a pending restore pushes without it", async () => {
  reset("account-a");
  app.mergeRemote({ ...app.migrate({ sessions: [] }), serverRev: 12 });
  assert.equal(app.state.cloudRev, 12);
  app.mergeRemote({ ...app.migrate({ sessions: [] }), serverRev: 3 });
  assert.equal(app.state.cloudRev, 12, "an older copy doesn't lower it");
  assert.equal(app.userDataBlob().seenRev, 12);
  app.state.restoreId = "r-9"; app.state.restoreSent = null;
  assert.equal("seenRev" in app.userDataBlob(), false);
  assert.equal(app.migrate({ sessions: [], cloudRev: 9 }).cloudRev, 9);
});

test("a push turned back keeps this phone's unsent workout and plan edits over the cloud's", async () => {
  reset("account-a", (st) => { st.cloudRev = 2; st.workouts = [{ id: "push", name: "Push, edited here" }]; st.updatedAt = 100; });
  signIn("account-a");
  const other = { ...app.migrate({ sessions: [] }), ownerId: "account-a", serverRev: 3, updatedAt: 999 };
  other.workouts = [{ id: "push", name: "Push, old" }];
  other.sessions = [{ id: "theirs", date: DAY, entries: [], finishedAt: `${DAY}T10:00:00` }];
  app.sb = { rpc: async () => ({ data: { conflict: true, data: other }, error: null }) };
  await realPush();
  assert.equal(app.state.workouts[0].name, "Push, edited here");
  assert.ok(app.state.sessions.some((s) => s.id === "theirs"), "its logged workouts still merge in");
});

test("after a cloud copy written without a bump, the phone takes the cloud's number exactly", async () => {
  reset("account-a", (st) => { st.cloudRev = 9; });
  signIn("account-a");
  const sent = [];
  app.sb = { rpc: async (_, { p_data }) => { sent.push(p_data.seenRev); return sent.length === 1 ? { data: { conflict: true, data: { serverRev: 4 } }, error: null } : { data: { serverRev: 5 }, error: null }; } };
  await realPush();
  assert.equal(app.state.cloudRev, 4);
  await realPush();
  assert.deepEqual(sent, [9, 4]);
  assert.equal(app.state.cloudRev, 5);
});

test("a pull takes the cloud's number exactly, and a guest's copy or a restored backup carries none of its own", async () => {
  reset("account-a", (st) => { st.cloudRev = 30; });
  signIn("account-a");
  app.sb = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { data: { ...app.migrate({ sessions: [] }), serverRev: 12 } }, error: null }) }) }) }) };
  await app.cloudPull();
  assert.equal(app.state.cloudRev, 12);
  const fs = await import("node:fs");
  const cloudSrc = fs.readFileSync(new URL("../logger/js/shared/cloud.js", import.meta.url), "utf8");
  assert.match(cloudSrc, /function guestPart[\s\S]*?cloudRev: 0,/);
  const actionsSrc = fs.readFileSync(new URL("../logger/js/shell/actions.js", import.meta.url), "utf8");
  assert.match(actionsSrc, /m\.cloudRev = app\.state\.cloudRev \|\| 0;/);
});
