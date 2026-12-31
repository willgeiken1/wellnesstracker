import type { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migratedDatabase } from './pglite';
import { syncedRoutineTables } from '../../src/data/rows';

/* The one-time apply of 0003 (.github/workflows/row-sync-0003-apply.yml) on a copy of the hosted schema. */
const directory = join(__dirname, '../../server/row-sync');
const sql = (name: string) => readFileSync(join(directory, name), 'utf8');
const precheck = sql('live/precheck-0003.sql'), verify = sql('live/verify-0003.sql');
let db: PGlite;
beforeAll(async () => { db = await migratedDatabase(); });
afterAll(async () => { await db?.close(); });
const fails = async (script: string, message: RegExp) => { await expect(db.exec(script)).rejects.toThrow(message); await db.exec('ROLLBACK'); };

test('SHA256SUMS-0003 matches the reviewed files, and the workflow checks and runs exactly those', () => {
  const lines = sql('SHA256SUMS-0003').trimEnd().split('\n').map(l => l.split('  '));
  expect(lines.map(([, name]) => name)).toEqual(['0003_daily_routines.sql', 'rollback-0003.sql', 'live/precheck-0003.sql', 'live/verify-0003.sql']);
  for (const [sum, name] of lines) expect([name, createHash('sha256').update(readFileSync(join(directory, name))).digest('hex')]).toEqual([name, sum]);
  const workflow = readFileSync(join(directory, '../../../.github/workflows/row-sync-0003-apply.yml'), 'utf8');
  expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:/m);
  const at = ['sha256sum -c SHA256SUMS-0003', 'live/precheck-0003.sql', 'db dump --linked --data-only', '$ROW_SYNC_DIR/0003_daily_routines.sql', 'live/verify-0003.sql"'].map(s => workflow.lastIndexOf(s));
  expect(at.every(i => i > 0)).toBe(true); expect(at).toEqual([...at].sort((x, y) => x - y));
});
test('the account deletion check, the pre-check and verify all name exactly the synced tables', () => {
  const listed = (script: string, from: RegExp) => script.match(from)![1].match(/["']([a-z_]+)["']/g)!.map(s => s.slice(1, -1)).filter(t => t !== 'save_choice').sort();
  const expected = [...syncedRoutineTables].sort();
  expect(listed(precheck, /ARRAY\[([^\]]+)\]/)).toEqual(expected);
  expect(listed(verify, /ARRAY\[([^\]]+)\]/)).toEqual(expected);
  const shared = readFileSync(join(directory, '../../../supabase/functions/_shared/row-sync.ts'), 'utf8');
  expect(listed(shared, /routineSyncTables = \[([^\]]+)\]/)).toEqual(expected);
  expect(shared.match(/routineSyncTables = \[([^\]]+)\]/)![1]).toContain('"save_choice"');
});
test('the live steps in order: each check refuses the wrong moment, the earlier tables stay as reviewed, and rollback undoes it', async () => {
  await fails(precheck, /0001 and 0002 are not in place/);
  await db.exec(sql('apply-0001-0002.sql'));
  await fails(verify, /Missing routine table|does not exist/);
  await db.exec(precheck); await db.exec(sql('0003_daily_routines.sql'));
  await db.exec(verify); await db.exec(sql('live/verify.sql')); await db.exec(sql('live/compare.sql'));
  await fails(precheck, /already exist/); await fails(sql('0003_daily_routines.sql'), /already applied/);
  await db.exec('BEGIN; GRANT DELETE ON public.daily_items TO authenticated;');
  await expect(db.exec(verify.replace('BEGIN TRANSACTION READ ONLY;', ''))).rejects.toThrow(/wrong DELETE right on daily_items/);
  await db.exec('ROLLBACK');
  await db.exec(sql('rollback-0003.sql'));
  await db.exec(precheck); await db.exec(sql('live/compare.sql'));
});
test('both checks are read-only transactions', () => {
  for (const script of [precheck, verify]) {
    expect(script).toMatch(/^BEGIN TRANSACTION READ ONLY;$/m); expect(script.trimEnd()).toMatch(/ROLLBACK;$/);
    expect(script.replace(/--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''")).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|REVOKE|TRUNCATE)\s/);
  }
});
