import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import test from "node:test";
import assert from "node:assert/strict";
import { app } from "../logger/js/runtime.js";

/* merge_user_data merges meals and cardio entry by entry, the same way the web app's
   mergeFood and mergeCardio do, with the caller as "this phone". */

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
await import("../logger/js/pages/food.js");
await import("../logger/js/pages/cardio.js");

const ROOT = new URL("..", import.meta.url);
const MIGRATION = "supabase/migrations/20261211120000_merge_food_cardio_entries.sql";
const SEEN_REV = "supabase/migrations/20261211130000_merge_user_data_seen_rev.sql";
const BEFORE = [
  "supabase/migrations/20261004180000_merge_user_data.sql",
  "supabase/migrations/20261004210000_merge_home_v2.sql",
  "supabase/migrations/20261005000000_home_v2_brief_rank.sql",
  "supabase/migrations/20261119234500_merge_daily_routines.sql",
  "supabase/migrations/20261121110000_daily_routines_source_step.sql",
  "supabase/migrations/20261121140000_daily_routines_order_at.sql",
  "supabase/migrations/20261121183000_daily_routines_undo_keeps_dose.sql",
  "supabase/migrations/20261122041000_daily_routines_keep_setup.sql",
];
const UID = "11111111-1111-4111-8111-111111111111";
const ctx = {};

function pgBin(name) {
  return [process.env.PG_BIN && join(process.env.PG_BIN, name), "/usr/lib/postgresql/16/bin/" + name, "/usr/lib/postgresql/17/bin/" + name]
    .filter(Boolean).find((p) => existsSync(p)) || null;
}
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}
const run = (bin, args, opts = {}) => { const r = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, ...opts }); if (r.error) throw r.error; return r; };
const filePath = (rel) => new URL(rel, ROOT).pathname;
function query(text) {
  const path = join(ctx.dir, "batch.sql");
  writeFileSync(path, text);
  const r = run(ctx.psql, [...ctx.base, "-q", "-t", "-A", "-f", path], { env: { ...process.env, PGUSER: ctx.user } });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout || "psql failed");
  return r.stdout;
}
const lit = (v) => `$j$${JSON.stringify(v)}$j$::jsonb`;
/* One merge_user_data call as the signed-in user, against `stored` already in the row. */
function push(stored, incoming) {
  const out = query(`
    delete from public.user_data;
    insert into public.user_data (user_id, data) values ('${UID}', ${lit(stored)});
    select set_config('request.jwt.claim.sub', '${UID}', false);
    select public.merge_user_data(${lit(incoming)})::text;
  `).trim().split("\n");
  return JSON.parse(out[out.length - 1]);
}

test.before(async () => {
  const sql = readFileSync(filePath(MIGRATION), "utf8");
  assert.match(sql, /create or replace function public\.merge_user_data\(p_data jsonb\)/);
  assert.match(sql, /security definer/);
  assert.match(sql, /grant execute on function public\.merge_user_data\(jsonb\) to authenticated/);
  assert.doesNotMatch(sql, /\bdrop\s+(table|function)\b/i);
  const initdb = pgBin("initdb"), pgCtl = pgBin("pg_ctl"), psql = pgBin("psql");
  assert.ok(initdb && pgCtl && psql, "PostgreSQL binaries are required");
  ctx.dir = mkdtempSync(join(tmpdir(), "insight-food-cardio-merge-"));
  ctx.user = process.env.USER || "ubuntu";
  ctx.psql = psql; ctx.pgCtl = pgCtl;
  const port = await freePort();
  ctx.base = ["-h", ctx.dir, "-p", String(port), "-d", "postgres", "-v", "ON_ERROR_STOP=1"];
  const init = run(initdb, ["-D", ctx.dir, "--auth=trust", "--username", ctx.user, "--no-sync"]);
  assert.equal(init.status, 0, init.stderr);
  const start = run(pgCtl, ["-D", ctx.dir, "-l", join(ctx.dir, "server.log"), "-w", "start", "-o", `-p ${port} -k ${ctx.dir}`]);
  assert.equal(start.status, 0, start.stderr);
  ctx.started = true;
  query(`
    create schema if not exists auth;
    create or replace function auth.uid() returns uuid
    language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    do $roles$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
    end
    $roles$;
    create table public.user_data (user_id uuid primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
  `);
  for (const rel of [...BEFORE, MIGRATION, MIGRATION, SEEN_REV, SEEN_REV]) {
    const applied = run(psql, [...ctx.base, "-f", filePath(rel)], { env: { ...process.env, PGUSER: ctx.user } });
    assert.equal(applied.status, 0, `${rel}\n${applied.stderr}`);
  }
});

test.after(() => {
  if (ctx.started) run(ctx.pgCtl, ["-D", ctx.dir, "-w", "-m", "immediate", "stop"]);
  if (ctx.dir) rmSync(ctx.dir, { recursive: true, force: true });
});

const DAY = "2026-12-10";
const meal = (id, kcal, extra = {}) => ({ id, meal: "lunch", name: id, base: { kcal, p: 0, c: 0, f: 0 }, servings: 1, ...extra });
const food = (days, extra = {}) => ({ days, saved: [], deleted: [], targets: { kcal: 2000 }, updatedAt: 10, ...extra });
const cardio = (sessions, extra = {}) => ({ sessions, saved: [], deleted: [], goalMin: 150, live: null, updatedAt: 10, ...extra });
const byId = (list) => Object.fromEntries((list || []).map((e) => [e.id, e]));

test("an older phone's push keeps another phone's newer meal edit and the meal it added", { timeout: 120_000 }, () => {
  const stored = { food: food({ [DAY]: [meal("x", 200, { mod: 9 }), meal("y", 50, { mod: 8 })] }) };
  const incoming = { food: food({ [DAY]: [meal("x", 100, { mod: 5 }), meal("z", 70, { mod: 6 })] }) };
  const out = push(stored, incoming).food.days[DAY];
  assert.deepEqual(out.map((e) => e.id), ["x", "z", "y"], "the caller's order first, then the stored extras");
  assert.equal(byId(out).x.base.kcal, 200);
});

test("the caller's newer edit wins, a tie keeps the caller's, and entries without a time behave as before", { timeout: 120_000 }, () => {
  for (const [s, i, want] of [[5, 9, 100], [9, 5, 200], [7, 7, 100], [undefined, undefined, 100]]) {
    const stored = { food: food({ [DAY]: [meal("x", 200, s ? { mod: s } : {})] }) };
    const incoming = { food: food({ [DAY]: [meal("x", 100, i ? { mod: i } : {})] }) };
    assert.equal(push(stored, incoming).food.days[DAY][0].base.kcal, want, `stored ${s}, caller ${i}`);
  }
});

test("older entries use the times they already carry", { timeout: 120_000 }, () => {
  const stored = {
    food: food({ [DAY]: [meal("x", 200, { updatedAt: "2026-12-02T10:00:00.000Z" })] }),
    cardio: cardio([{ id: "r", segments: [{ min: 40 }], loggedAt: 500 }]),
  };
  const incoming = {
    food: food({ [DAY]: [meal("x", 100, { updatedAt: "2026-12-01T10:00:00.000Z" })] }),
    cardio: cardio([{ id: "r", segments: [{ min: 20 }], loggedAt: 1000 }]),
  };
  const out = push(stored, incoming);
  assert.equal(out.food.days[DAY][0].base.kcal, 200);
  assert.equal(out.cardio.sessions[0].segments[0].min, 20);
});

test("a delete on either side removes the entry everywhere and both delete lists are kept", { timeout: 120_000 }, () => {
  const stored = { food: food({ [DAY]: [meal("y", 50)] }, { deleted: ["x"] }), cardio: cardio([{ id: "r1", mod: 1 }], { deleted: ["r2"] }) };
  const incoming = { food: food({ [DAY]: [meal("x", 100, { mod: Date.now() })] }, { deleted: ["y"] }), cardio: cardio([{ id: "r2", mod: Date.now() }], { deleted: ["r1"] }) };
  const out = push(stored, incoming);
  assert.deepEqual(out.food.days[DAY], []);
  assert.deepEqual([...out.food.deleted].sort(), ["x", "y"]);
  assert.deepEqual(out.cardio.sessions, []);
  assert.deepEqual([...out.cardio.deleted].sort(), ["r1", "r2"]);
});

test("saved foods, cardio sessions and saved cardio merge by edit time; targets and goal follow the newer side", { timeout: 120_000 }, () => {
  const stored = {
    food: food({}, { saved: [{ id: "f", name: "Cloud", mod: 9 }, { id: "g", name: "Only stored" }], targets: { kcal: 2500 }, updatedAt: 99 }),
    cardio: cardio([{ id: "r", segments: [{ min: 40 }], mod: 3 }], { saved: [{ id: "s", name: "Cloud", mod: 9 }], goalMin: 200, updatedAt: 99 }),
  };
  const incoming = {
    food: food({}, { saved: [{ id: "f", name: "Phone", mod: 5 }], targets: { kcal: 1800 }, updatedAt: 50 }),
    cardio: cardio([{ id: "r", segments: [{ min: 20 }], mod: 8 }], { saved: [{ id: "s", name: "Phone", mod: 5 }], goalMin: 120, updatedAt: 50 }),
  };
  const out = push(stored, incoming);
  assert.equal(byId(out.food.saved).f.name, "Cloud");
  assert.ok(byId(out.food.saved).g);
  assert.equal(out.food.targets.kcal, 2500);
  assert.equal(out.food.updatedAt, 99);
  assert.equal(out.cardio.sessions[0].segments[0].min, 20);
  assert.equal(byId(out.cardio.saved).s.name, "Cloud");
  assert.equal(out.cardio.goalMin, 200);
  const caller = push({ ...stored, food: { ...stored.food, updatedAt: 1 } }, incoming);
  assert.equal(caller.food.targets.kcal, 1800, "the caller's targets when its food is newer");
});

test("a push without meals or cardio keeps the stored ones, and the rest of the blob is untouched", { timeout: 120_000 }, () => {
  const stored = { food: food({ [DAY]: [meal("x", 200)] }), cardio: cardio([{ id: "r" }]), theme: "dark" };
  const out = push(stored, { food: null, theme: "light", machineNotes: {} });
  assert.equal(out.food.days[DAY][0].id, "x");
  assert.equal(out.cardio.sessions[0].id, "r");
  assert.equal(out.theme, "light");
  const none = push({}, { food: food({ [DAY]: [meal("x", 1)] }), cardio: null });
  assert.equal(none.food.days[DAY][0].id, "x");
  assert.equal(none.cardio, null);
});

test("entries without an id keep the caller's copy only", { timeout: 120_000 }, () => {
  const stored = { food: food({ [DAY]: [{ name: "stored no id" }] }) };
  const incoming = { food: food({ [DAY]: [{ name: "caller no id" }, meal("x", 1)] }) };
  assert.deepEqual(push(stored, incoming).food.days[DAY].map((e) => e.name), ["caller no id", "x"]);
});

/* The web app's merge with this phone = the caller and the cloud = what was stored. */
function clientMerge(stored, incoming) {
  app.state = app.migrate({ sessions: [] });
  app.state.food = JSON.parse(JSON.stringify(incoming.food));
  app.state.cardio = JSON.parse(JSON.stringify(incoming.cardio));
  app.mergeFood(JSON.parse(JSON.stringify(stored.food)));
  app.mergeCardio(JSON.parse(JSON.stringify(stored.cardio)));
  return { food: app.state.food, cardio: app.state.cardio };
}
function project(side) {
  const days = {};
  for (const [d, list] of Object.entries(side.food.days || {})) if (list.length) days[d] = byId(list);
  return {
    days, saved: byId(side.food.saved), sessions: byId(side.cardio.sessions), csaved: byId(side.cardio.saved),
    deleted: [...side.food.deleted].sort(), cdeleted: [...side.cardio.deleted].sort(),
    targets: side.food.targets, goalMin: side.cardio.goalMin,
  };
}

test("the server keeps the same entries the web app keeps, across random copies", { timeout: 300_000 }, () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const ids = ["a", "b", "c", "d", "e", "f"];
  const days = ["2026-12-08", "2026-12-09"];
  const side = () => {
    const f = food({}, { targets: { kcal: 1500 + rnd(1000) }, updatedAt: rnd(5) });
    for (const d of days) f.days[d] = [];
    const c = cardio([], { goalMin: 100 + rnd(100), updatedAt: rnd(5) });
    for (const id of ids) {
      if (rnd(3) === 0) continue;
      const stamp = rnd(4) === 0 ? {} : rnd(3) === 0 ? { mod: 1 + rnd(4), updatedAt: new Date(1 + rnd(4)).toISOString() } : { mod: 1 + rnd(4) };
      f.days[days[ids.indexOf(id) % 2]].push(meal(id, rnd(900), stamp));
      if (rnd(2)) f.saved.push({ id: `s${id}`, name: String(rnd(99)), ...stamp });
      if (rnd(2)) c.sessions.push({ id: `c${id}`, segments: [{ min: rnd(60) }], ...stamp });
      if (rnd(3) === 0) c.saved.push({ id: `v${id}`, name: String(rnd(99)), ...stamp });
    }
    if (rnd(4) === 0) f.deleted.push(ids[rnd(ids.length)]);
    if (rnd(4) === 0) c.deleted.push(`c${ids[rnd(ids.length)]}`);
    return { food: f, cardio: c };
  };
  for (let n = 0; n < 40; n += 1) {
    const stored = side(), incoming = side();
    const server = push(stored, incoming);
    assert.deepEqual(project(server), project(clientMerge(stored, incoming)), `case ${n}`);
  }
});

test("a year of meals and cardio merges well under the statement timeout", { timeout: 120_000 }, () => {
  const days = {}, sessions = [];
  for (let d = 0; d < 365; d += 1) {
    const key = `2026-${String(Math.floor(d / 31) + 1).padStart(2, "0")}-${String((d % 31) + 1).padStart(2, "0")}`;
    days[key] = Array.from({ length: 12 }, (_, i) => meal(`${key}-${i}`, i, { mod: d }));
  }
  for (let i = 0; i < 1500; i += 1) sessions.push({ id: `c${i}`, segments: [{ min: 20 }], mod: i });
  const deleted = Array.from({ length: 500 }, (_, i) => `gone-${i}`);
  const big = { food: food(days, { deleted }), cardio: cardio(sessions, { deleted }) };
  const t = Date.now();
  const out = push(big, JSON.parse(JSON.stringify(big)));
  const ms = Date.now() - t;
  assert.equal(Object.values(out.food.days).reduce((n, l) => n + l.length, 0), 365 * 12);
  assert.equal(out.cardio.sessions.length, 1500);
  assert.ok(ms < 5000, `took ${ms} ms`);
});

test("only merge_user_data can be called; the helpers can't", { timeout: 120_000 }, () => {
  const out = query(`
    select has_function_privilege('authenticated', 'public.merge_food_cardio(jsonb, jsonb)', 'execute'),
           has_function_privilege('authenticated', 'public.merge_entries_by_id(jsonb, jsonb, jsonb)', 'execute'),
           has_function_privilege('authenticated', 'public.entry_edit_time(jsonb)', 'execute'),
           has_function_privilege('authenticated', 'public.merge_user_data(jsonb)', 'execute'),
           has_function_privilege('anon', 'public.merge_user_data(jsonb)', 'execute');
  `).trim();
  assert.equal(out, "f|f|f|t|f");
});

test("an older app's edit to a meal that already has an edit time still counts on the server", { timeout: 120_000 }, () => {
  const stored = { food: food({ [DAY]: [meal("x", 200, { mod: 3000 })] }) };
  const incoming = { food: food({ [DAY]: [meal("x", 300, { mod: 1000, updatedAt: new Date(5000).toISOString() })] }) };
  assert.equal(push(stored, incoming).food.days[DAY][0].base.kcal, 300);
});

test("a restored backup replaces meals and cardio once, even over a synced deletion", { timeout: 120_000 }, () => {
  const stored = { food: food({ [DAY]: [meal("y", 50, { mod: 9 })] }, { deleted: ["x"] }), cardio: cardio([], { deleted: ["r"] }), restoreId: "r-old" };
  const restored = { food: food({ [DAY]: [meal("x", 100, { mod: 20 })] }), cardio: cardio([{ id: "r", mod: 20 }]), restoreId: "r-new" };
  const out = push(stored, restored);
  assert.deepEqual(out.food.days[DAY].map((e) => e.id), ["x"]);
  assert.deepEqual(out.food.deleted, []);
  assert.deepEqual(out.cardio.sessions.map((e) => e.id), ["r"]);
  assert.equal(out.restoreId, "r-new");
  const again = push({ ...stored, restoreId: "r-new", restoreIds: ["r-new"] }, restored);
  assert.deepEqual(again.food.days[DAY].map((e) => e.id), ["y"], "a retry of the same restore merges as usual");
  const plain = push({ ...stored, restoreId: "r-new" }, { food: food({ [DAY]: [] }) });
  assert.equal(plain.restoreId, "r-new", "a push without a restore keeps the stored id");
  const odd = push(stored, { ...restored, restoreId: "x".repeat(65) });
  assert.deepEqual(odd.food.deleted, ["x"], "an id that isn't one the app makes doesn't replace anything");
});

test("a late copy of an earlier restore never undoes a later one", { timeout: 120_000 }, () => {
  const r1 = { food: food({ [DAY]: [meal("a", 100, { mod: 10 })] }), cardio: cardio([]), restoreId: "r1" };
  const r2 = { food: food({ [DAY]: [meal("b", 200, { mod: 20 })] }), cardio: cardio([]), restoreId: "r2" };
  const afterR1 = push({ food: food({ [DAY]: [meal("old", 1, { mod: 1 })] }) }, r1);
  assert.deepEqual(afterR1.restoreIds, ["r1"]);
  const afterR2 = push(afterR1, r2);
  assert.deepEqual(afterR2.food.days[DAY].map((e) => e.id), ["b"]);
  assert.deepEqual(afterR2.restoreIds, ["r1", "r2"]);
  const late = push(afterR2, r1);
  assert.deepEqual(late.food.days[DAY].map((e) => e.id).sort(), ["a", "b"], "the late copy merges, it doesn't replace");
  assert.equal(late.restoreId, "r2");
  assert.deepEqual(late.restoreIds, ["r1", "r2"]);
  const forged = push(afterR2, { food: food({ [DAY]: [] }), restoreIds: [] });
  assert.deepEqual(forged.restoreIds, ["r1", "r2"], "a phone can't clear the list");
  const many = { ...afterR2, restoreIds: Array.from({ length: 50 }, (_, k) => `h${k}`) };
  assert.equal(push(many, { ...r1, restoreId: "r3" }).restoreIds.length, 50, "only the last 50 are kept");
});

test("a long-time heavy user's meals and cardio merge fast", { timeout: 120_000 }, () => {
  const days = {};
  for (let d = 0; d < 1500; d += 1) {
    const key = `day-${d}`;
    days[key] = Array.from({ length: 12 }, (_, i) => meal(`${key}-${i}`, i, { mod: d }));
  }
  const deleted = Array.from({ length: 2000 }, (_, i) => `gone-${i}`);
  const sessions = Array.from({ length: 2000 }, (_, i) => ({ id: `c${i}`, segments: [{ min: 20 }], mod: i }));
  const big = { food: food(days, { deleted }), cardio: cardio(sessions, { deleted }) };
  const t = Date.now();
  const out = push(big, JSON.parse(JSON.stringify(big)));
  const ms = Date.now() - t;
  assert.equal(Object.keys(out.food.days).length, 1500);
  assert.ok(ms < 4000, `took ${ms} ms`);
});

/* Run several pushes against one stored row; returns each reply. */
function pushes(stored, list) {
  const calls = list.map((p) => `select public.merge_user_data(${lit(p)})::text;`).join("\n");
  return query(`
    delete from public.user_data;
    insert into public.user_data (user_id, data) values ('${UID}', ${lit(stored)});
    select set_config('request.jwt.claim.sub', '${UID}', false);
    ${calls}
    select data::text from public.user_data;
  `).trim().split("\n").slice(1).map((l) => JSON.parse(l));
}

test("a push that hasn't seen the stored copy gets it back and writes nothing", { timeout: 120_000 }, () => {
  const stored = { serverRev: 7, sessions: [{ id: "w1" }], measurements: { [DAY]: { at: 5, weight: 80 } } };
  const [reply, after] = pushes(stored, [{ seenRev: 6, sessions: [], measurements: {} }]);
  assert.equal(reply.conflict, true);
  assert.deepEqual(reply.data, stored);
  assert.deepEqual(after, stored, "the row is untouched");
});

test("a push that has seen the stored copy writes, bumps serverRev and never stores seenRev", { timeout: 120_000 }, () => {
  const [reply, after] = pushes({ serverRev: 7, sessions: [{ id: "w1" }] }, [{ seenRev: 7, sessions: [{ id: "w1" }, { id: "w2" }] }]);
  assert.equal(reply.conflict, undefined);
  assert.equal(reply.serverRev, 8);
  assert.equal("seenRev" in after, false);
  assert.deepEqual(after.sessions.map((s) => s.id), ["w1", "w2"]);
});

test("an older app's push without seenRev writes as before and still bumps serverRev", { timeout: 120_000 }, () => {
  const [first, second] = pushes({ serverRev: 3, theme: "dark" }, [{ theme: "light" }, { seenRev: 3, theme: "blue" }]);
  assert.equal(first.serverRev, 4);
  assert.equal(first.theme, "light");
  assert.equal(second.conflict, true, "a phone that saw only rev 3 now has to merge rev 4 first");
});

test("a first push to an empty row and a row from before serverRev both write", { timeout: 120_000 }, () => {
  assert.equal(pushes({}, [{ seenRev: 0, theme: "x" }])[0].serverRev, 1);
  assert.equal(pushes({ theme: "old" }, [{ seenRev: 0, theme: "x" }])[0].theme, "x");
});

test("a push that saw a newer copy than the stored one is turned back too", { timeout: 120_000 }, () => {
  const [reply] = pushes({ serverRev: 7, theme: "kept" }, [{ seenRev: 9, theme: "x" }]);
  assert.equal(reply.conflict, true);
  assert.equal(reply.data.serverRev, 7);
});

test("a forged conflict key in a push is never stored", { timeout: 120_000 }, () => {
  const [, after] = pushes({ serverRev: 1 }, [{ seenRev: 1, conflict: true, theme: "x" }]);
  assert.equal("conflict" in after, false);
  assert.equal(after.theme, "x");
});

test("a push built before a restore that lands after it is turned back and can't delete the restored meals", { timeout: 120_000 }, () => {
  const stored = { serverRev: 4, food: food({ [DAY]: [] }, { deleted: ["x"] }), cardio: cardio([], { deleted: ["r"] }) };
  const restore = { food: food({ [DAY]: [meal("x", 100, { mod: 20 })] }), cardio: cardio([{ id: "r", mod: 20 }]), restoreId: "r-5" };
  const stale = { seenRev: 4, food: food({ [DAY]: [] }, { deleted: ["x"] }), cardio: cardio([], { deleted: ["r"] }) };
  const [applied, reply, after] = pushes(stored, [restore, stale]);
  assert.equal(applied.serverRev, 5, "the restore's write bumps serverRev");
  assert.equal(reply.conflict, true, "the older push saw rev 4, so it gets the restored copy back");
  assert.deepEqual(after.food.days[DAY].map((e) => e.id), ["x"]);
  assert.deepEqual(after.food.deleted, []);
  assert.deepEqual(after.cardio.sessions.map((e) => e.id), ["r"]);
});
