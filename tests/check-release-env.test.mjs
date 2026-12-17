// scripts/check-release-env.sh runs first in every job that holds the Expo token that can publish and build.
// Runs the real script against a stand-in gh that answers with the expo-release settings each test gives it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/check-release-env.sh');

// ENV_JSON answers the environment read, POLICIES_JSON the deployment branch rules read. ENV_FAIL or POLICIES_FAIL
// makes that read fail. Every call is logged, and any other call fails.
const GH = `#!/bin/bash
echo "$*" >> "$STATE/gh-calls"
if [ "$1 $2" = "api repos/o/r/environments/expo-release" ]; then
  [ -z "$ENV_FAIL" ] || exit 1
  printf '%s' "$ENV_JSON" | jq -r "$4"
elif [ "$1 $2" = "api repos/o/r/environments/expo-release/deployment-branch-policies?per_page=100" ]; then
  [ -z "$POLICIES_FAIL" ] || exit 1
  printf '%s' "$POLICIES_JSON" | jq -r "$4"
else
  exit 2
fi
`;

const selected = JSON.stringify({ deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } });
const policies = (...rules) =>
  JSON.stringify({ total_count: rules.length, branch_policies: rules.map(([type, name], i) => ({ id: i + 1, type, name })) });
const mainOnly = policies(['branch', 'main']);

function run(env) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-release-env-'));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'gh'), GH, { mode: 0o755 });
  try {
    const r = spawnSync('bash', [script], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        STATE: dir,
        GITHUB_REPOSITORY: 'o/r',
        HAS_TOKEN: 'true',
        EVENT: 'push',
        ACTOR: 'willgeiken1',
        TRIGGERING_ACTOR: 'willgeiken1',
        RUN_ATTEMPT: '1',
        NOTHING: 'Nothing was published or built.',
        ENV_JSON: selected,
        POLICIES_JSON: mainOnly,
        ...env,
      },
    });
    let calls = '';
    try {
      calls = readFileSync(path.join(dir, 'gh-calls'), 'utf8');
    } catch {}
    return { status: r.status, out: r.stdout + r.stderr, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const refused = (r, title) => {
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, new RegExp(`::error title=${title}::`));
  assert.match(r.out, /Nothing was published or built\./);
};

test('goes on for a merge when expo-release allows exactly the branch main', () => {
  const r = run({});
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /expo-release is limited to main/);
  assert.match(r.calls, /environments\/expo-release --jq /);
  assert.match(r.calls, /deployment-branch-policies/);
});

test('goes on for a manual run and a re-run that Will started', () => {
  assert.equal(run({ EVENT: 'workflow_dispatch' }).status, 0);
  assert.equal(run({ EVENT: 'push', ACTOR: 'someone-who-merged', TRIGGERING_ACTOR: 'willgeiken1' }).status, 0);
});

test('refuses a manual run started by anyone but Will, before reading anything', () => {
  for (const [actor, triggering] of [
    ['cole', 'cole'],
    ['willgeiken1', 'cole'],
    ['cole', 'willgeiken1'],
  ]) {
    const r = run({ EVENT: 'workflow_dispatch', ACTOR: actor, TRIGGERING_ACTOR: triggering });
    refused(r, 'Only Will starts a release by hand');
    assert.equal(r.calls, '');
  }
});

test("refuses a re-run of a merge's deploy by anyone but Will, even whoever merged it", () => {
  refused(run({ EVENT: 'push', ACTOR: 'willgeiken1', TRIGGERING_ACTOR: 'cole', RUN_ATTEMPT: '2' }), 'Only Will re-runs a release');
  refused(run({ EVENT: 'push', ACTOR: 'cole', TRIGGERING_ACTOR: 'cole', RUN_ATTEMPT: '2' }), 'Only Will re-runs a release');
  assert.equal(run({ EVENT: 'push', ACTOR: 'cole', TRIGGERING_ACTOR: 'willgeiken1', RUN_ATTEMPT: '3' }).status, 0);
  // A merge's own first run goes on whoever merged, since the merge is the approval.
  assert.equal(run({ EVENT: 'push', ACTOR: 'cole', TRIGGERING_ACTOR: 'cole' }).status, 0);
});

test("refuses when it can't tell who started the run", () => {
  refused(run({ TRIGGERING_ACTOR: '' }), "Couldn't tell who started this run");
  refused(run({ EVENT: '' }), "Couldn't tell who started this run");
  refused(run({ RUN_ATTEMPT: '' }), "Couldn't tell who started this run");
  refused(run({ RUN_ATTEMPT: '0' }), "Couldn't tell who started this run");
});

test('refuses without the token', () => {
  const r = run({ HAS_TOKEN: 'false' });
  refused(r, 'No Expo token');
  assert.equal(r.calls, '');
});

test('refuses when deployment branches are missing: open to every branch', () => {
  refused(run({ ENV_JSON: JSON.stringify({ deployment_branch_policy: null }) }), "expo-release isn't limited to main");
  refused(run({ ENV_JSON: JSON.stringify({}) }), "expo-release isn't limited to main");
});

test('refuses Protected branches, which lets any protected branch use the token', () => {
  const r = run({
    ENV_JSON: JSON.stringify({ deployment_branch_policy: { protected_branches: true, custom_branch_policies: false } }),
  });
  refused(r, "expo-release isn't limited to main");
  assert.doesNotMatch(r.calls, /deployment-branch-policies/);
});

test('refuses Selected branches that list anything but the branch main', () => {
  for (const rules of [
    [],
    [['branch', 'release']],
    [['branch', 'main*']],
    [['branch', '*']],
    [['tag', 'main']],
    [['branch', 'main'], ['branch', 'dev']],
    [['branch', 'main'], ['tag', 'v*']],
  ]) {
    refused(run({ POLICIES_JSON: policies(...rules) }), "expo-release isn't limited to main");
  }
  // A list longer than one page can't be confirmed either.
  refused(
    run({ POLICIES_JSON: JSON.stringify({ total_count: 101, branch_policies: [{ type: 'branch', name: 'main' }] }) }),
    "expo-release isn't limited to main",
  );
});

test("refuses when expo-release's settings can't be read", () => {
  refused(run({ ENV_FAIL: '1' }), "Couldn't read expo-release's settings");
  refused(run({ POLICIES_FAIL: '1' }), "Couldn't read expo-release's settings");
  refused(run({ ENV_JSON: 'not json' }), "Couldn't read expo-release's settings");
  refused(run({ POLICIES_JSON: 'not json' }), "Couldn't read expo-release's settings");
  refused(run({ GITHUB_REPOSITORY: '' }), "Couldn't read expo-release's settings");
});

test('both jobs that hold the publishing token run this check, with the run and its starter, before using it', () => {
  for (const [file, nothing] of [
    ['deploy-ios.yml', 'Nothing was published or built.'],
    ['deploy-android.yml', 'Nothing was built.'],
  ]) {
    const wf = readFileSync(path.join(root, '.github/workflows', file), 'utf8');
    const job = file === 'deploy-ios.yml' ? wf.split('\n  ship:\n')[1] : wf;
    const check = job.indexOf('run: bash scripts/check-release-env.sh');
    assert.ok(check > 0, `${file} runs the check`);
    assert.ok(check < job.indexOf('secrets.EXPO_PUBLISH_TOKEN }}'), `${file} checks before it uses the token`);
    assert.ok(check < job.indexOf('npm ci'), `${file} checks before package scripts run`);
    assert.match(job, /EVENT: \$\{\{ github\.event_name \}\}/);
    assert.match(job, /ACTOR: \$\{\{ github\.actor \}\}/);
    assert.match(job, /TRIGGERING_ACTOR: \$\{\{ github\.triggering_actor \}\}/);
    assert.match(job, /RUN_ATTEMPT: \$\{\{ github\.run_attempt \}\}/);
    assert.match(job, /HAS_TOKEN: \$\{\{ secrets\.EXPO_PUBLISH_TOKEN != '' \}\}/);
    assert.match(job, new RegExp(`NOTHING: ${nothing.replace('.', '\\.')}`));
    // The old check let a run go on when the settings couldn't be read.
    assert.doesNotMatch(job, /Going on, since this job only runs/);
  }
});

test('no other workflow can reach expo-release, and neither release workflow runs on a trigger others can start', () => {
  const dir = path.join(root, '.github/workflows');
  for (const file of readdirSync(dir)) {
    const wf = readFileSync(path.join(dir, file), 'utf8');
    if (file === 'deploy-ios.yml' || file === 'deploy-android.yml') {
      const on = wf.slice(wf.indexOf('\non:'), wf.indexOf('\nconcurrency:'));
      assert.doesNotMatch(on, /pull_request|workflow_run|issue_comment|repository_dispatch|schedule/, file);
      assert.doesNotMatch(wf, /run-name:|github\.event\.(pull_request|issue|comment)/, file);
    } else {
      assert.doesNotMatch(wf, /expo-release|EXPO_PUBLISH_TOKEN/, `${file} must not use the publishing environment`);
    }
  }
});
