// scripts/ci-scope.sh decides which CI jobs a change needs. A wrong "skip" would let a change merge without the checks
// that cover it, so every unsure case must run everything. Runs the real script on file lists each test gives it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/ci-scope.sh');

function scope(mode, files, env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ci-scope-'));
  try {
    const out = path.join(dir, 'out');
    writeFileSync(out, '');
    const extra = {};
    if (files !== null) {
      const list = path.join(dir, 'files');
      writeFileSync(list, files.join('\n'));
      extra.CHANGED_FILES_FILE = list;
    }
    const r = spawnSync('bash', [script, mode], {
      cwd: root,
      env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, EVENT: 'pull_request', ...extra, ...env },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(
      readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => l.split('=')),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('web: an iPhone-only change skips the browser jobs', () => {
  assert.deepEqual(scope('web', ['native/src/screens/Home.tsx', 'native/tests/home.test.tsx']), { web: 'false' });
});

test('web: Supabase, Node tests, scripts, docs and other workflows skip the browser jobs', () => {
  const files = [
    'supabase/functions/delete-account/index.ts',
    'supabase/migrations/20261216000000_x.sql',
    'tests/weekly.test.mjs',
    'scripts/deploy-ios-plan.sh',
    'docs/notes.md',
    'AGENTS.md',
    '.github/workflows/deploy-ios.yml',
    '.github/workflows/native.yml',
  ];
  assert.deepEqual(scope('web', files), { web: 'false' });
});

test('web: anything the browser jobs load runs them', () => {
  for (const f of ['logger/js/app.js', 'logger/README.md', 'package.json', 'package-lock.json',
    'playwright.config.mjs', '.github/workflows/test.yml']) {
    assert.deepEqual(scope('web', ['native/src/a.ts', f]), { web: 'true' }, f);
  }
});

test('web: an unknown path runs them', () => {
  assert.deepEqual(scope('web', ['native/src/a.ts', '_config.yml']), { web: 'true' });
  assert.deepEqual(scope('web', ['oura.py']), { web: 'true' });
});

test('web: an empty file list runs them', () => {
  assert.deepEqual(scope('web', []), { web: 'true' });
});

test('web: pushes and manual runs run them without looking at files', () => {
  assert.deepEqual(scope('web', ['native/src/a.ts'], { EVENT: 'push' }), { web: 'true' });
  assert.deepEqual(scope('web', null, { EVENT: 'push' }), { web: 'true' });
  assert.deepEqual(scope('web', null, { EVENT: 'workflow_dispatch' }), { web: 'true' });
});

test('native: app screens alone need neither macOS job', () => {
  assert.deepEqual(scope('native', ['native/src/screens/Home.tsx', 'native/assets/icon.png']),
    { plist: 'false', live: 'false' });
});

test('native: a config plugin runs PlistBuddy only', () => {
  assert.deepEqual(scope('native', ['native/plugins/withNoPushEntitlement.js']), { plist: 'true', live: 'false' });
});

test('native: the Live Activity module, app.json or app.config.js run the Live Activity job only', () => {
  for (const f of ['native/modules/insight-live-activity/widget/WorkoutLooks.swift', 'native/app.json',
    'native/app.config.js']) {
    assert.deepEqual(scope('native', [f]), { plist: 'false', live: 'true' }, f);
  }
});

test('native: packages, the Live Activity plugin, the workflow and this script run both', () => {
  for (const f of ['native/package-lock.json', 'native/package.json', 'native/plugins/withWorkoutLiveActivity.js',
    '.github/workflows/native.yml', 'scripts/ci-scope.sh']) {
    assert.deepEqual(scope('native', [f]), { plist: 'true', live: 'true' }, f);
  }
});

test('native: an empty list, a manual run or a push it cannot read runs both', () => {
  assert.deepEqual(scope('native', []), { plist: 'true', live: 'true' });
  assert.deepEqual(scope('native', null, { EVENT: 'workflow_dispatch' }), { plist: 'true', live: 'true' });
  // No BEFORE: the push can't be checked against HEAD^1.
  assert.deepEqual(scope('native', null, { EVENT: 'push', BEFORE: '' }), { plist: 'true', live: 'true' });
  assert.deepEqual(scope('native', null, { EVENT: 'push', BEFORE: '0000000000000000000000000000000000000000' }),
    { plist: 'true', live: 'true' });
});

test('an unknown mode fails', () => {
  const r = spawnSync('bash', [script, 'other'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(r.status, 2);
});

test('web: moving a served file out of logger/ still runs the browser jobs (both sides of a rename count)', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'ci-scope-repo-'));
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  try {
    git('init', '-q');
    git('config', 'user.name', 'test');
    git('config', 'user.email', 'test@example.com');
    git('config', 'diff.renames', 'true');
    spawnSync('mkdir', ['-p', path.join(repo, 'logger'), path.join(repo, 'docs')]);
    writeFileSync(path.join(repo, 'logger/example.js'), 'export const a = 1;\n'.repeat(20));
    git('add', '-A');
    git('commit', '-qm', 'base');
    git('mv', 'logger/example.js', 'docs/example.js');
    git('commit', '-qm', 'move');
    const out = path.join(repo, '.out');
    writeFileSync(out, '');
    const r = spawnSync('bash', [script, 'web'], {
      cwd: repo,
      env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, EVENT: 'pull_request' },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(out, 'utf8'), /^web=true$/m);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
