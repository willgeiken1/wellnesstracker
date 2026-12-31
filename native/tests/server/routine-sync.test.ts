import type { PGlite } from '@electric-sql/pglite';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serverDatabase, asUser } from './pglite';
import { localDatabase } from './sqlite';
import { Repository } from '../../src/data/repository';
import { syncedRoutineTables } from '../../src/data/rows';
import { routineWireColumns } from '../../src/data/routine-catalog';
import { SyncEngine } from '../../src/data/sync/engine';
import { SupabaseTransport } from '../../src/data/sync/supabase';
import { readyRoutinesForSync, deleteRoutineCheckIns } from '../../src/features/routines/data/sqlite-store';
import { createLocalRoutinesStore, ROUTINES_KEY } from '../../src/features/routines/store';
import { OWNER_A, OWNER_B } from '../../fixtures/sync';

/* Routine sync end to end: the app's store, repository, engine and transport on real SQLite, against the server's own SQL.
   Two phones, made-up data. The flag is on here only; it is off in the app (sync/flags.ts). */
const FLAGS = { syncedV1Columns: false, dailyRoutines: true };
const NAME = 'Zzyq Example Compound';
const sql = (name: string) => readFileSync(join(__dirname, '../../server/row-sync', name), 'utf8');
const MIN = 60_000, DAY = 86_400_000;
let clock = 0, server: PGlite;
const wait = (ms = 1000) => { clock += ms; };
beforeEach(async () => {
  clock = Date.now() - DAY;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  server = await serverDatabase();
  await server.exec(sql('0003_daily_routines.sql'));
});
afterEach(async () => { jest.restoreAllMocks(); await server.close(); });

type Reply = { data: unknown; error: { code: string; message: string } | null; status: number };
/** The parts of the Supabase client the app's transport uses, answered by the server's SQL as that person. */
function client(owner: string, calls: string[]) {
  const answer = async (name: string, query: string, params: unknown[]): Promise<Reply> => {
    calls.push(name);
    try { return { data: (await asUser(server, owner, tx => tx.query<{ out: unknown }>(query, params))).rows.map(r => r.out), error: null, status: 200 }; }
    catch (e) { const { code, message } = e as { code?: string; message: string }; return { data: null, error: { code: code ?? '', message }, status: 400 }; }
  };
  const first = (r: Reply): Reply => ({ ...r, data: Array.isArray(r.data) ? r.data[0] : r.data });
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: owner } } }, error: null }) },
    rpc: async (name: string, args: Record<string, unknown>) => first(args.rows
      ? await answer(name, `SELECT public.${name}($1::jsonb${args.p_epoch === undefined ? '' : ',$2'}) AS out`, args.p_epoch === undefined ? [JSON.stringify(args.rows)] : [JSON.stringify(args.rows), args.p_epoch])
      : await answer(name, `SELECT public.${name}($1,$2) AS out`, [args.p_on, args.p_notice])),
    from: (table: string) => {
      let fields = '', after: string | undefined;
      const query = { select(s: string) { fields = s; return query; }, eq() { return query; }, gt(_: string, v: string) { after = v; return query; }, order() { return query; },
        limit: (n: number) => answer(table, after === undefined
          ? `SELECT to_jsonb(x) AS out FROM (SELECT ${fields} FROM public.${table} WHERE owner_id=$1 LIMIT $2) x`
          : `SELECT to_jsonb(x) AS out FROM (SELECT ${fields.replace('server_seq::text', 'server_seq::text AS server_seq')} FROM public.${table} t WHERE owner_id=$1 AND t.server_seq>$3::bigint ORDER BY t.server_seq LIMIT $2) x`,
        after === undefined ? [owner, n] : [owner, n, after]) };
      return query;
    },
  } as unknown as SupabaseClient;
}
let ids = 0;
async function phone(n: number, owner = OWNER_A) {
  const local = await localDatabase(), device = `2000000${n}-0000-4000-8000-00000000000${n}`;
  const repo = new Repository(local.db, owner, device, () => `4000000${n}-0000-4000-8000-${String(++ids).padStart(12, '0')}`, FLAGS);
  const calls: string[] = [], store = createLocalRoutinesStore(repo);
  const engine = new SyncEngine(repo, new SupabaseTransport(client(owner, calls), owner, FLAGS), undefined, () => readyRoutinesForSync(repo, ROUTINES_KEY));
  return { repo, store, engine, calls,
    async sync() { await engine.sync(); wait(); return engine.status; },
    async choose(on: boolean) { await engine.chooseRoutines(on); wait(); if (on) await engine.sync(); return engine.status; },
    shows() { const s = store.read(); return { routines: s.routines.map(r => r.name).sort(), items: Object.fromEntries(s.items.map(i => [i.name, i.left ?? null])), log: s.log }; } };
}
type Phone = Awaited<ReturnType<typeof phone>>;
const addItem = (p: Phone, name = NAME, hand = '30') => p.store.addItem({ name, type: 'Supplement', kind: 'dose', amt: 5, unit: 'mg', routines: ['morning'], time: null, hand, mixed: '', note: null });
async function settle(...phones: Phone[]) { for (let i = 0; i < 2; i++) for (const p of [...phones, phones[0]]) expect(await p.sync()).toBe('idle'); }
const stored = async (table: string, owner = OWNER_A) => (await server.query<Record<string, unknown>>(`SELECT * FROM public.${table} WHERE owner_id='${owner}'`)).rows;
const total = async (owner = OWNER_A) => { let n = 0; for (const t of syncedRoutineTables) n += (await stored(t, owner)).length; return n; };
/** Two phones on an account that keeps routines, with one item, 30 on hand. */
async function pair() {
  const a = await phone(1), { item, undo } = addItem(a); await a.sync(); await a.choose(true);
  const b = await phone(2); await b.sync(); await settle(a, b);
  expect(b.shows()).toEqual(a.shows());
  return { a, b, item, undo };
}

test('the server has exactly the tables and columns the app sends', async () => {
  for (const [table, names] of Object.entries(routineWireColumns)) {
    const { rows } = await server.query<{ name: string }>(`SELECT column_name AS name FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}'`);
    const extra = table === 'daily_items' ? ['end_day'] : [];   // the day an item was removed, which the app is about to write
    expect(rows.map(r => r.name).sort()).toEqual(['owner_id', 'id', 'updated_at', 'deleted_at', 'device_id', 'server_seq', ...names, ...extra].sort());
  }
});

test('nothing goes up before a yes, and the server refuses it too', async () => {
  const a = await phone(1); addItem(a);
  expect(await a.sync()).toBe('idle');
  expect(a.repo.routineSync()).toEqual({ state: 'ask', existing: false });
  expect(await total()).toBe(0); expect(a.calls).not.toContain('sync_push_routines'); expect(a.repo.phoneOnlyRoutineCount()).toBeGreaterThan(0);
  a.repo.answerRoutines(false); a.store.toggleDone(a.store.read().items[0].id); await a.sync();
  expect(a.repo.routineSync().state).toBe('phone'); expect(await total()).toBe(0);
  await expect(asUser(server, OWNER_A, tx => tx.query("INSERT INTO public.daily_items(id,updated_at,device_id) VALUES('30000000-0000-4000-8000-000000000001',1,'20000000-0000-4000-8000-000000000001')"))).rejects.toMatchObject({ code: 'P2002' });
});

test('entries made long before the yes go up with it and come back on a new phone', async () => {
  const a = await phone(1), { item } = addItem(a, NAME, '900');
  for (let d = 1; d <= 130; d++) { const day = new Date(2026, 0, d, 12), key = `2026-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; a.store.toggleDone(item.id, key); }
  await a.sync(); expect(await a.choose(true)).toBe('idle');
  const b = await phone(2); expect(await b.sync()).toBe('idle');
  expect(b.shows()).toEqual(a.shows()); expect(Object.keys(b.shows().log)).toHaveLength(130); expect(a.repo.phoneOnlyRoutineCount()).toBe(0);
});

test('two phones changing one check-off agree, undo stays undone, and the count on hand is right', async () => {
  const { a, b, item } = await pair(), day = Object.keys((a.store.toggleDone(item.id), a.shows().log))[0];
  wait(10 * MIN); b.store.toggleSkip(item.id); await settle(a, b);
  for (const p of [a, b]) { expect(p.shows().log).toEqual({ [day]: { [item.id]: 's' } }); expect(p.shows().items).toEqual({ [NAME]: 30 }); }
  wait(MIN); a.store.toggleDone(item.id); await settle(a, b); expect(b.shows().items).toEqual({ [NAME]: 29 });
  wait(MIN); b.store.toggleDone(item.id); await settle(a, b);
  for (const p of [a, b]) { expect(p.shows().log).toEqual({}); expect(p.shows().items).toEqual({ [NAME]: 30 }); }
  expect(await stored('daily_logs')).toMatchObject([{ undone: 1, deleted_at: null }]);
});

test('a phone that was away brings back nothing deleted, though it added and deleted others since', async () => {
  const { a, b } = await pair(), gone = addItem(a, 'Gone'), last = addItem(a, 'Last'); await settle(a, b);
  gone.undo(); await a.sync(); wait(10 * MIN);
  b.store.toggleDone(gone.item.id); const extra = addItem(b, 'Extra'); extra.undo(); addItem(b, 'New');
  await settle(a, b);
  for (const p of [a, b]) expect(Object.keys(p.shows().items).sort()).toEqual(['Last', 'New', NAME].sort());
  expect(last.item.name).toBe('Last');
});

test.each(['removal', 'edit'])('an item removed on one phone and changed on the other that did not know stays removed (%s sent first)', async first => {
  const { a, b } = await pair(), gone = addItem(a, 'Gone'); await settle(a, b);
  const { id, data } = b.repo.list('daily_items').find(r => r.data.name === 'Gone')!;
  gone.undo(); wait(10 * MIN); b.repo.save('daily_items', { ...data, name: 'Renamed' }, id);
  await (first === 'removal' ? a : b).sync(); await settle(a, b);
  for (const p of [a, b]) expect(Object.keys(p.shows().items)).toEqual([NAME]);
  expect((await stored('daily_items')).find(r => r.id === id)).toMatchObject({ name: null, deleted_at: expect.anything() });
  // Undoing its own removal doesn't undo the other phone's, which it hadn't heard of.
  b.repo.save('daily_items', data, id); await settle(a, b); a.repo.remove('daily_items', id); wait(MIN);
  b.repo.remove('daily_items', id); wait(MIN); b.repo.save('daily_items', data, id); await a.sync(); await settle(a, b);
  for (const p of [a, b]) expect(Object.keys(p.shows().items)).toEqual([NAME]);
  // Taken back by a phone that knows of the removal, it returns.
  b.repo.save('daily_items', data, id); await settle(a, b);
  for (const p of [a, b]) expect(Object.keys(p.shows().items).sort()).toEqual(['Gone', NAME].sort());
});

test('a person\'s own type stays while an item on either phone still has it', async () => {
  const { a, b } = await pair(), type = '50000000-0000-4000-8000-000000000001', typed = (p: Phone, name: string) => {
    const made = addItem(p, name).item, row = p.repo.list('daily_items').find(r => r.data.app_id === made.id)!;
    p.repo.save('daily_items', { ...row.data, type: `type_${type}` }, row.id); return row.id;
  };
  a.repo.save('daily_types', { name: 'Powders', position: 0 }, type); const first = typed(a, 'One'); await settle(a, b);
  // The last one of it goes on A, while B adds another.
  a.repo.remove('daily_items', first); a.repo.remove('daily_types', type); typed(b, 'Two'); await settle(a, b); await settle(a, b);
  for (const p of [a, b]) expect(p.repo.get('daily_types', type)).toMatchObject({ deleted_at: null, data: { name: 'Powders' } });
});

test('a phone with its own routines joins an account that has some, and neither loses anything', async () => {
  const { a, b } = await pair(), c = await phone(3); addItem(c, 'Mine', '10');
  await c.sync(); expect(c.repo.routineSync()).toEqual({ state: 'ask', existing: true }); expect(c.shows().items).toEqual({ Mine: 10 });
  await c.choose(true); await settle(a, b, c);
  for (const p of [a, b, c]) expect(p.shows().items).toEqual({ Mine: 10, [NAME]: 30 });
});

test('stopping erases the account copy and nothing on a phone', async () => {
  const { a, b, item } = await pair(); a.store.toggleDone(item.id); await settle(a, b); const shown = a.shows();
  await b.choose(false); expect(await total()).toBe(0);
  expect(await a.sync()).toBe('idle'); expect(a.repo.routineSync().state).toBe('phone');
  expect(a.shows()).toEqual(shown); expect(b.shows()).toEqual(shown); expect(a.repo.unsyncedCount()).toBe(0);
});

test('a deleted date range clears check-offs on the server and both phones, a late copy too, and keeps the count', async () => {
  const { a, b, item } = await pair(); a.store.toggleDone(item.id); await settle(a, b);
  const [day] = Object.keys(a.shows().log); wait(MIN);
  expect(deleteRoutineCheckIns(b.repo, ROUTINES_KEY, day, day)).toBe(1); await settle(a, b);
  for (const p of [a, b]) { expect(p.shows().log).toEqual({}); expect(p.shows().items).toEqual({ [NAME]: 29 }); }
  const old = a.repo.save('daily_logs', { item_id: a.repo.list('daily_items')[0].id, day: '2026-03-02', status: 'done', at: Date.UTC(2026, 2, 2, 15), undone: 0, on_hand_used: 1 }); await a.sync();
  b.repo.save('daily_logs', { item_id: a.repo.list('daily_items')[0].id, day: '2026-03-03', status: 'done', at: Date.UTC(2026, 2, 3, 15), undone: 0, on_hand_used: 1 }); wait(MIN);
  await asUser(server, OWNER_A, tx => tx.query("SELECT public.sync_purge_range('60000000-0000-4000-8000-000000000001','2026-03-01','2026-03-05',$1,'America/Chicago')", [clock]));
  await settle(b, a, b);
  expect(a.repo.get('daily_logs', old.id)?.deleted_at).not.toBeNull(); expect(a.repo.list('daily_logs')).toEqual([]); expect(b.repo.list('daily_logs')).toEqual([]);
  expect((await stored('daily_logs')).every(r => r.deleted_at !== null && r.day === null && r.item_id === null)).toBe(true);
  // Each had used one: the account's own and the late one both stay used, and only once.
  for (const p of [a, b]) expect(p.shows().items).toEqual({ [NAME]: 27 });
});

test('turned off and on again elsewhere while an upload is on its way: what the older yes would send is refused, and the phone asks', async () => {
  const { a, b, item } = await pair(); a.store.toggleDone(item.id); const pending = a.repo.pending(true), old = a.repo.routineEpoch();
  expect(pending).not.toHaveLength(0); await b.choose(false); expect(await b.choose(true)).toBe('idle');
  const before = await total(), late = asUser(server, OWNER_A, tx => tx.query('SELECT public.sync_push_routines($1::jsonb,$2)', [JSON.stringify(pending.map(p => p.row)), old]));
  await expect(late).rejects.toMatchObject({ code: 'P2002' }); expect(await total()).toBe(before);
  await a.sync(); expect(a.repo.routineSync()).toEqual({ state: 'ask', existing: true }); expect(await total()).toBe(before);
  expect(Object.values(a.shows().log)).toEqual([{ [item.id]: 'd' }]);
});

test('deleting the account removes every routine row and the answer, and nobody else\'s', async () => {
  await pair(); const other = await phone(4, OWNER_B); addItem(other); await other.sync(); await other.choose(true); const kept = await total(OWNER_B);
  await server.exec(`DELETE FROM auth.users WHERE id='${OWNER_A}'`);
  expect(await total()).toBe(0); expect(await stored('save_choice')).toEqual([]); expect(await total(OWNER_B)).toBe(kept);
});

test('a sign-in that outlives its account can neither save nor say yes again', async () => {
  await pair(); await server.exec(`DELETE FROM auth.users WHERE id='${OWNER_A}'`);
  await expect(asUser(server, OWNER_A, tx => tx.query('SELECT public.save_choose(true,1)'))).rejects.toMatchObject({ code: '23503' });
  expect(await total()).toBe(0); expect(await stored('save_choice')).toEqual([]);
});

test('rolling back stops by itself once somebody keeps routines', async () => {
  await pair(); const kept = await total();
  await expect(server.exec(sql('rollback-0003.sql'))).rejects.toThrow('would erase them');
  await server.exec('ROLLBACK'); expect(await total()).toBe(kept);
});

test('before the server has its tables nobody is asked, and everything else syncs', async () => {
  await server.exec(sql('rollback-0003.sql'));
  const a = await phone(1); addItem(a); a.repo.save('meals', { name: 'Lunch' });
  expect(await a.sync()).toBe('idle'); expect(a.repo.routineSync().state).toBe('hidden'); expect(await stored('meals')).toHaveLength(1);
  expect(a.shows().items).toEqual({ [NAME]: 30 });
});

test('one person never reaches another\'s rows, nobody deletes or writes the answer directly, and a refusal repeats no value', async () => {
  const { a } = await pair(), row = a.repo.list('daily_items')[0];
  const as = (owner: string, query: string, params: unknown[] = []) => asUser(server, owner, tx => tx.query<{ n: number }>(query, params));
  for (const table of [...syncedRoutineTables, 'save_choice']) {
    expect((await as(OWNER_B, `SELECT count(*)::int AS n FROM public.${table}`)).rows[0].n).toBe(0);
    await expect(as(OWNER_A, `DELETE FROM public.${table}`)).rejects.toMatchObject({ code: '42501' });
  }
  await expect(as(OWNER_A, 'UPDATE public.save_choice SET is_on=false')).rejects.toMatchObject({ code: '42501' });
  await as(OWNER_B, 'SELECT public.save_choose(true,1)');
  const wire = (owner: string, data: object) => JSON.stringify([{ table: 'daily_items', owner_id: owner, id: row.id, updated_at: clock, deleted_at: null, device_id: row.device_id, data }]);
  for (const bad of [wire(OWNER_A, { name: NAME }), wire(OWNER_B, { name: NAME, time_min: 5000 }), wire(OWNER_B, { time_min: NAME }), wire(OWNER_B, { [NAME]: 1 })]) {
    const error = await as(OWNER_B, 'SELECT public.sync_push_routines($1::jsonb,(SELECT epoch FROM public.save_choice))', [bad]).then(() => null, (e: { code: string; message: string }) => e);
    expect(error).toMatchObject({ code: '22023', message: 'Invalid routine rows' });
  }
  expect((await stored('daily_items'))[0].name).toBe(NAME);
});
