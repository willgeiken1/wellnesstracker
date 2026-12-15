// The Deploy iOS workflow sends each over-the-air update's source maps to Sentry, so a crash from an update points to
// real file names and lines. Runs the workflow step's own script with a stand-in for npx. Made-up token only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(path.join(root, '.github/workflows/deploy-ios.yml'), 'utf8');
const NAME = "- name: Send the update's source maps to Sentry";
const start = workflow.indexOf(NAME);
const next = workflow.indexOf('\n      - name:', start + 1);
const step = workflow.slice(start, next === -1 ? undefined : next);
const script = step.slice(step.indexOf('run: |') + 'run: |'.length).split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
const app = JSON.parse(readFileSync(path.join(root, 'native/app.json'), 'utf8'));
const sentry = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === './plugins/withSentryUploads')[1];

function run({ token, npxFails = false }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'sourcemaps-'));
  try {
    copyFileSync(path.join(root, 'native/app.json'), path.join(dir, 'app.json'));
    const npx = path.join(dir, 'npx');
    writeFileSync(npx, `#!/bin/bash\necho "$* | $SENTRY_ORG $SENTRY_PROJECT $SENTRY_URL \${SENTRY_AUTH_TOKEN:+token}" >> "${dir}/calls"\n${npxFails ? 'exit 3' : 'exit 0'}\n`);
    chmodSync(npx, 0o755);
    const summary = path.join(dir, 'summary');
    writeFileSync(summary, '');
    const env = { PATH: `${dir}:${process.env.PATH}`, GITHUB_STEP_SUMMARY: summary };
    if (token !== undefined) env.SENTRY_AUTH_TOKEN = token;
    const r = spawnSync('bash', ['-c', script], { cwd: dir, env, encoding: 'utf8' });
    const calls = existsSync(path.join(dir, 'calls')) ? readFileSync(path.join(dir, 'calls'), 'utf8') : '';
    return { status: r.status, stdout: r.stdout, summary: readFileSync(summary, 'utf8'), calls };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the upload runs only after an update is published, and a failed upload leaves the deploy green', () => {
  assert.ok(start > workflow.indexOf('- name: Publish the update (production channel)'));
  // The step is in the ship job, which reads the plan job's decision through needs (steps.* only sees its own job).
  assert.match(step, /if: needs\.plan\.outputs\.action == 'update'/);
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /SENTRY_AUTH_TOKEN: \$\{\{ secrets\.SENTRY_AUTH_TOKEN \}\}/);
});

test('without the token nothing is sent and the summary says why', () => {
  for (const token of [undefined, '']) {
    const r = run({ token });
    assert.equal(r.status, 0);
    assert.equal(r.calls, '');
    assert.match(r.summary, /Source maps not sent: no SENTRY_AUTH_TOKEN secret/);
  }
});

test("with the token, the update's bundle goes to the Sentry project that app.json names", () => {
  const r = run({ token: 'made-up-token' });
  assert.equal(r.status, 0);
  assert.equal(r.calls, `--no-install sentry-expo-upload-sourcemaps dist | ${sentry.organization} ${sentry.project} ${sentry.url} token\n`);
  assert.equal(r.summary, '');
  assert.ok(!r.stdout.includes('made-up-token'));
});

test('a failed upload warns and says so in the summary', () => {
  const r = run({ token: 'made-up-token', npxFails: true });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /::warning::The update is live, but its source maps did not reach Sentry\./);
  assert.match(r.summary, /the upload failed/);
});

test('every steps.<id> a job reads names a step of that same job', () => {
  const body = workflow.slice(workflow.indexOf('\njobs:\n') + '\njobs:\n'.length);
  const jobs = body.split(/\n(?=  [A-Za-z0-9_-]+:\n)/);
  assert.ok(jobs.length >= 2);
  for (const job of jobs) {
    const name = job.trim().split(':')[0];
    const ids = new Set([...job.matchAll(/^\s+id: ([A-Za-z0-9_-]+)$/gm)].map((m) => m[1]));
    for (const [, id] of job.matchAll(/steps\.([A-Za-z0-9_-]+)\./g)) {
      assert.ok(ids.has(id), `job ${name} reads steps.${id}, which is not one of its steps`);
    }
  }
});
