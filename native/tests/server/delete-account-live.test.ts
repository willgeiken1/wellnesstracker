import type { PGlite } from '@electric-sql/pglite';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { asUser, migratedDatabase } from './pglite';
import { supabaseHttp } from './supabase-http';
import { syncedRoutineTables } from '../../src/data/rows';
import { OWNER_A, OWNER_B } from '../../fixtures/sync';

/* The account deletion function as it is deployed, with the real client library, on a copy of the hosted schema: every
   migration, then row sync 0001 and 0002, with and without the Routines tables. A merge deploys the function on its own, so it
   has to work before those tables exist. Made-up accounts only. */
const functions = join(__dirname, '../../../supabase/functions');
const sql = (name: string) => readFileSync(join(__dirname, '../../server/row-sync', name), 'utf8');
type Handler = (request: Request) => Promise<Response>;
function load(file: string, imports: Record<string, unknown>, Deno: unknown): Record<string, unknown> {
  const { outputText } = ts.transpileModule(readFileSync(join(functions, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports: Record<string, unknown> = {};
  new Function('exports', 'require', 'Deno', outputText)(exports, (name: string) => { if (!(name in imports)) throw new Error(`Unexpected import ${name}`); return imports[name]; }, Deno);
  return exports;
}
function deployed(db: PGlite, seen: string[], rowSync = 'true'): Handler {
  let handler: Handler | undefined;
  const env: Record<string, string> = { SUPABASE_URL: 'http://project.test', SUPABASE_SERVICE_ROLE_KEY: 'synthetic', ROW_SYNC_ENABLED: rowSync };
  const Deno = { env: { get: (name: string) => env[name] }, serve: (fn: Handler) => { handler = fn; } };
  const fetch = supabaseHttp({ rows: (text, role) => db.transaction(async tx => { await tx.exec(`SET LOCAL ROLE ${role}`); return (await tx.query<Record<string, unknown>>(text)).rows; }) }, OWNER_A, seen);
  const client = (url: string, key: string, options: object) => createClient(url, key, { ...options, global: { fetch } });
  const wipe = load('_shared/storage-wipe.js', {}, Deno), http = load('_shared/http.ts', { 'npm:@supabase/supabase-js@2': { createClient: client }, './storage-wipe.js': wipe }, Deno);
  load('delete-account/index.ts', { '../_shared/http.ts': http, '../_shared/row-sync.ts': load('_shared/row-sync.ts', {}, Deno), '../_shared/apple-revoke.js': { revokeAppleSignIn: async () => 'not_apple' } }, Deno);
  return handler!;
}
const request = () => new Request('http://project.test/functions/v1/delete-account', { method: 'POST', headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE', expectedUserId: OWNER_A }) });
const wire = (owner: string, table: string, n: number, data: object) => JSON.stringify([{ table, owner_id: owner, id: `30000000-0000-4000-8000-00000000000${n}`, updated_at: 1000, deleted_at: null, device_id: '20000000-0000-4000-8000-000000000001', data }]);

let db: PGlite;
async function project(routines: boolean) {
  db = await migratedDatabase();
  await db.exec(sql('apply-0001-0002.sql')); if (routines) await db.exec(sql('0003_daily_routines.sql'));
  await db.exec(`INSERT INTO auth.users VALUES ('${OWNER_A}'),('${OWNER_B}') ON CONFLICT DO NOTHING;`);
  for (const owner of [OWNER_A, OWNER_B]) {
    await db.exec(`INSERT INTO public.user_data(user_id, data) VALUES ('${owner}', '{"made":"up"}')`);
    await asUser(db, owner, async tx => {
      await tx.query('SELECT public.sync_push($1::jsonb)', [wire(owner, 'sessions', 1, { name: 'made up' })]);
      if (!routines) return;
      await tx.query('SELECT public.save_choose(true,1)');
      for (const [n, table, data] of [[2, 'daily_items', { name: 'Zzyqol' }], [3, 'daily_logs', { day: '2026-11-19', status: 'done', item_id: 'x' }]] as const) await tx.query('SELECT public.sync_push_routines($1::jsonb,(SELECT epoch FROM public.save_choice))', [wire(owner, table, n, data)]);
    });
  }
}
const left = async (owner: string, tables: readonly string[]) => { let n = 0; for (const [table, column] of [['user_data', 'user_id'], ['sessions', 'owner_id'], ...tables.map(t => [t, 'owner_id'])]) n += (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table} WHERE ${column}='${owner}'`)).rows[0].n; return n; };
const account = async (owner: string) => (await db.query(`SELECT 1 FROM auth.users WHERE id='${owner}'`)).rows.length;
afterEach(async () => { await db?.close(); });

test('without the Routines tables, as the hosted project is until 0003 is applied: the account and all of it goes, and it says so', async () => {
  await project(false); expect(await left(OWNER_A, [])).toBe(2);
  const seen: string[] = [], response = await deployed(db, seen)(request());
  expect([response.status, await response.json()]).toEqual([200, { ok: true, rowSync: 'complete', cleanupErrors: 0, appleRevoke: 'not_apple' }]);
  expect([await account(OWNER_A), await left(OWNER_A, [])]).toEqual([0, 0]);
  expect([await account(OWNER_B), await left(OWNER_B, [])]).toEqual([1, 2]);
  for (const table of syncedRoutineTables) expect(seen.some(line => line.endsWith(`/rest/v1/${table}`))).toBe(true);
});
test('with the Routines tables: the routines and the answer go too, and nobody else loses any', async () => {
  await project(true); const all = ['save_choice', ...syncedRoutineTables]; expect(await left(OWNER_A, all)).toBe(5);
  const response = await deployed(db, [])(request());
  expect([response.status, await response.json()]).toEqual([200, { ok: true, rowSync: 'complete', cleanupErrors: 0, appleRevoke: 'not_apple' }]);
  expect([await account(OWNER_A), await left(OWNER_A, all)]).toEqual([0, 0]);
  expect([await account(OWNER_B), await left(OWNER_B, all)]).toEqual([1, 5]);
});
const refused = [500, { error: 'Account deletion verification failed.' }];
const answer = async () => { const response = await deployed(db, [])(request()); return [response.status, await response.json()]; };
test('a routine left behind is noticed: it does not say all of it is gone', async () => {
  await project(true); await db.exec('ALTER TABLE public.daily_items DROP CONSTRAINT daily_items_owner_id_fkey');
  expect(await answer()).toEqual(refused);
});
test('no access to a Routines table is an error, never nothing left', async () => {
  await project(true); await db.exec('REVOKE ALL ON public.daily_items FROM service_role');
  expect(await answer()).toEqual(refused);
});
// The checks from before Routines, on the 23 synced tables, hold in both cases too.
test.each([['without', false], ['with', true]])('%s the Routines tables: a workout left behind, or no access to workouts, is an error', async (_, routines) => {
  await project(routines); await db.exec('ALTER TABLE public.sessions DROP CONSTRAINT sessions_owner_id_fkey');
  expect(await answer()).toEqual(refused); await db.close();
  await project(routines); await db.exec('REVOKE ALL ON public.sessions FROM service_role');
  expect(await answer()).toEqual(refused);
});
test('with row sync off on the server it says nothing about those tables', async () => {
  await project(false); const response = await deployed(db, [], 'false')(request());
  expect(await response.json()).toEqual({ ok: true, rowSync: 'disabled', cleanupErrors: 0, appleRevoke: 'not_apple' });
});
