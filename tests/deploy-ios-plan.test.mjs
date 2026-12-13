// scripts/deploy-ios-plan.sh decides what the Deploy iOS workflow does. Native builds wait for "Build now".
// Runs the real script against a throwaway git repo with stand-ins for eas and gh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/deploy-ios-plan.sh');
const workflow = readFileSync(path.join(root, '.github/workflows/deploy-ios.yml'), 'utf8');

const EAS = `#!/bin/bash
echo "$*" >> "$STATE/eas-calls"
# Flags checked against eas-cli 27.11.0.
for a in "$@"; do
  case "$a" in
    fingerprint:generate|build:list|build:view|--platform|ios|--build-profile|production|--json|--non-interactive|--limit|50|1|--fingerprint-hash|--status|finished|"$FP_HASH"|b1|b2) ;;
    *) echo "unexpected eas argument: $a" >&2; exit 2 ;;
  esac
done
case "$1" in
  fingerprint:generate) echo "{\\"hash\\":\\"$FP_HASH\\"}" ;;
  build:list)
    if [[ " $* " == *" --status finished "* ]]; then echo "$LAST_JSON"; exit 0; fi
    n=$(cat "$STATE/lists" 2>/dev/null || echo 0); echo $((n + 1)) > "$STATE/lists"
    if [ "$n" -eq 0 ]; then echo "$BUILDS_JSON"; else echo "\${BUILDS_JSON_LATER:-$BUILDS_JSON}"; fi ;;
  build:view) echo "{\\"status\\":\\"$VIEW_STATUS\\"}" ;;
  *) exit 1 ;;
esac
`;
// Answers the "Build now runs still going" question with the next entry in $STARTING (comma separated), then 0.
// An entry is the number of runs still going, or "running:held" where held of them wait for Will's approval.
const GH = `#!/bin/bash
[ "$1 $2" = "api repos/o/r/actions/workflows/deploy-ios.yml/runs?event=workflow_dispatch&branch=main&per_page=20" ] || exit 2
[ "$3" = "--jq" ] && [ "$4" = '[.workflow_runs[] | select(.status != "completed") | .status] | "\\(length) \\([.[] | select(. == "waiting")] | length)"' ] || exit 2
[ -z "$GH_FAIL" ] || exit 1
n=$(cat "$STATE/gh" 2>/dev/null || echo 0); echo $((n + 1)) > "$STATE/gh"
IFS=, read -ra seq <<<"\${STARTING:-0}"
v="\${seq[$n]:-0}"
if [[ "$v" == *:* ]]; then echo "\${v%%:*} \${v#*:}"; else echo "$v 0"; fi
`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'deploy-ios-plan-'));
  const repo = path.join(dir, 'repo');
  const bin = path.join(dir, 'bin');
  mkdirSync(path.join(repo, 'native/src'), { recursive: true });
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'eas'), EAS, { mode: 0o755 });
  writeFileSync(path.join(bin, 'gh'), GH, { mode: 0o755 });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 't@example.com');
  git(repo, 'config', 'user.name', 't');
  writeFileSync(path.join(repo, 'native/app.json'), '{}');
  writeFileSync(path.join(repo, 'native/src/a.ts'), '1');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'Last build (#1)');
  const built = git(repo, 'rev-parse', 'HEAD');
  writeFileSync(path.join(repo, 'native/src/a.ts'), '2');
  git(repo, 'commit', '-qam', 'Code-only fix (#2)');
  writeFileSync(path.join(repo, 'native/app.json'), '{"x":1}');
  git(repo, 'commit', '-qam', 'Live Activity widget (#3)');
  return { dir, repo, bin, built };
}

function run(env) {
  const ctx = setup();
  const out = path.join(ctx.dir, 'out');
  const summary = path.join(ctx.dir, 'summary');
  writeFileSync(out, '');
  writeFileSync(summary, '');
  const last = [{ id: 'build-7', gitCommitHash: ctx.built, appBuildVersion: '7', completedAt: '2026-12-04T02:18:00Z', status: 'FINISHED' }];
  try {
    const result = spawnSync('bash', [script], {
      cwd: path.join(ctx.repo, 'native'),
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        EAS_BIN: path.join(ctx.bin, 'eas'),
        GH_BIN: path.join(ctx.bin, 'gh'),
        STATE: ctx.dir,
        GITHUB_OUTPUT: out,
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_REPOSITORY: 'o/r',
        POLL_SECONDS: '0',
        FP_HASH: 'fp-new',
        LAST_JSON: JSON.stringify(last),
        BUILDS_JSON: '[]',
        VIEW_STATUS: 'FINISHED',
        ...env,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    const action = /action=(\w+)/.exec(readFileSync(out, 'utf8'))?.[1];
    return { action, summary: readFileSync(summary, 'utf8'), calls: readFileSync(path.join(ctx.dir, 'eas-calls'), 'utf8'), stdout: result.stdout };
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
}

const finishedBuild = JSON.stringify([{ id: 'b1', status: 'FINISHED' }]);
const runningBuild = JSON.stringify([{ id: 'b2', status: 'IN_PROGRESS' }]);

test('a merge whose native code already has a build publishes an update', () => {
  const r = run({ EVENT: 'push', BUILDS_JSON: finishedBuild });
  assert.equal(r.action, 'update');
  assert.match(r.summary, /Published as an update/);
});

test('a merge with new native code builds nothing, publishes nothing, and lists what waits', () => {
  const r = run({ EVENT: 'push' });
  assert.equal(r.action, 'none');
  assert.match(r.summary, /Waiting for the next build/);
  assert.match(r.summary, /Merged since that build \(2\)/);
  assert.match(r.summary, /- ⚙️ Live Activity widget \(#3\)/);
  assert.match(r.summary, /- Code-only fix \(#2\)/);
  assert.doesNotMatch(r.summary, /Last build \(#1\)/);
  assert.match(r.stdout, /::notice title=Waiting for Build now::/);
});

test('a merge waits for a running build with its native code, then publishes an update', () => {
  assert.equal(run({ EVENT: 'push', BUILDS_JSON: runningBuild, VIEW_STATUS: 'FINISHED' }).action, 'update');
});

test('a merge whose build failed waits for the next Build now instead of building again', () => {
  const r = run({ EVENT: 'push', BUILDS_JSON: runningBuild, VIEW_STATUS: 'ERRORED' });
  assert.equal(r.action, 'none');
  assert.match(r.summary, /`b2 \(ERRORED\)`, didn't finish/);
  assert.doesNotMatch(r.summary, /Native code changed/);
});

test('a merge that cannot check for a starting Build now says so', () => {
  const r = run({ EVENT: 'push', GH_FAIL: '1' });
  assert.equal(r.action, 'none');
  assert.match(r.stdout, /::warning title=Couldn't check for Build now::/);
});

test('a manual update run publishes like a merge, and never builds', () => {
  assert.equal(run({ EVENT: 'workflow_dispatch', MODE: 'update', BUILDS_JSON: finishedBuild }).action, 'update');
  assert.equal(run({ EVENT: 'workflow_dispatch', MODE: 'update', BUILDS_JSON: runningBuild, VIEW_STATUS: 'FINISHED' }).action, 'update');
  // It does not count itself as a starting Build now and wait.
  const r = run({ EVENT: 'workflow_dispatch', MODE: 'update', STARTING: '1,1,1' });
  assert.equal(r.action, 'none');
  assert.doesNotMatch(r.stdout, /Waiting for a Build now run/);
});

test('a merge landing while Build now is starting waits for it, then ships with that build', () => {
  const r = run({ EVENT: 'push', STARTING: '1,1,0', BUILDS_JSON: '[]', BUILDS_JSON_LATER: runningBuild, VIEW_STATUS: 'FINISHED' });
  assert.equal(r.action, 'update');
});

test('a merge with nothing starting does not wait or look twice', () => {
  const r = run({ EVENT: 'push', STARTING: '0' });
  assert.equal(r.action, 'none');
  assert.equal(r.calls.match(/--fingerprint-hash/g).length, 1);
});

test('Build now builds when native changes are waiting', () => {
  const r = run({ EVENT: 'workflow_dispatch', MODE: 'build' });
  assert.equal(r.action, 'build');
  assert.match(r.summary, /Building now/);
  assert.match(r.summary, /build 7/);
  assert.match(r.summary, /Merged since that build \(2\)/);
});

test('Build now spends no build when nothing native is waiting or one is already running', () => {
  assert.equal(run({ EVENT: 'workflow_dispatch', MODE: 'build', BUILDS_JSON: finishedBuild }).action, 'none');
  assert.equal(run({ EVENT: 'workflow_dispatch', MODE: 'build', BUILDS_JSON: runningBuild }).action, 'none');
});

test('Build now with force builds anyway', () => {
  assert.equal(run({ EVENT: 'workflow_dispatch', MODE: 'build', FORCE: 'true', BUILDS_JSON: finishedBuild }).action, 'build');
});

test('check mode only reports', () => {
  const r = run({ EVENT: 'workflow_dispatch', MODE: 'check' });
  assert.equal(r.action, 'none');
  assert.match(r.summary, /Merged since that build \(2\)/);
  // An empty mode (a merge has no inputs) never builds.
  assert.equal(run({ EVENT: 'workflow_dispatch', MODE: '' }).action, 'none');
});

test('the workflow builds only on a Build now run and keeps those runs out of the merge queue', () => {
  assert.match(workflow, /run: bash \.\.\/scripts\/deploy-ios-plan\.sh/);
  assert.match(workflow, /if: needs\.plan\.outputs\.action == 'build'\n/);
  assert.match(workflow, /if: needs\.plan\.outputs\.action == 'update'\n/);
  assert.match(workflow, /options: \[check, build, update\]\n\s+default: check/);
  // A merge or a check run never shares a group with a waiting Build now, so neither can cancel it.
  assert.match(workflow, /group: \$\{\{ \(github\.event_name != 'workflow_dispatch' \|\| inputs\.mode == 'update'\) && github\.ref == 'refs\/heads\/main' && 'deploy-ios-production' \|\| format\('deploy-ios-\{0\}-\{1\}', inputs\.mode, github\.ref\) \}\}/);
  assert.match(workflow, /- 'scripts\/deploy-ios-plan\.sh'/);
  assert.match(workflow, /- 'scripts\/check-release-env\.sh'/);
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(workflow, /actions: read/);
});

test('only the ship job, in the main-only expo-release environment, holds the Expo token that can publish', () => {
  const [planJob, shipJob] = workflow.split('\n  ship:\n');
  assert.ok(shipJob, 'Deploy iOS has a ship job');
  // Ship runs in the expo-release environment, and only after plan chose build or update.
  assert.match(shipJob, /\n    environment: expo-release\n/);
  assert.match(shipJob, /\n    needs: plan\n    if: needs\.plan\.outputs\.action == 'build' \|\| needs\.plan\.outputs\.action == 'update'\n/);
  assert.match(shipJob, /EAS_CLI" build --platform ios/);
  assert.match(shipJob, /EAS_CLI" update --channel production/);
  // The publishing token has a name no repository secret has, so ship can't fall back to an unprotected copy,
  // and ship refuses an expo-release that other branches can reach. Will removed the Approve tap on Dec 13 2026,
  // so ship must not require a reviewer.
  assert.equal((shipJob.match(/secrets\.EXPO_PUBLISH_TOKEN \}\}/g) || []).length, 2);
  assert.doesNotMatch(shipJob, /secrets\.EXPO_TOKEN|EXPO_VIEW_TOKEN/);
  // Only Will releases, and expo-release must allow exactly main (tests/check-release-env.test.mjs).
  assert.match(shipJob, /run: bash scripts\/check-release-env\.sh/);
  assert.doesNotMatch(shipJob, /required_reviewers|waits for Will/);
  // Plan decides in expo-plan with the planning token, never builds or publishes, and never sees the publishing token.
  assert.match(planJob, /\n    environment: expo-plan\n/);
  assert.doesNotMatch(planJob, /environment: expo-release|secrets\.EXPO_PUBLISH_TOKEN/);
  assert.doesNotMatch(planJob, /EAS_CLI" (build|update) /);
  assert.match(planJob, /EXPO_TOKEN: \$\{\{ secrets\.EXPO_VIEW_TOKEN \|\| secrets\.EXPO_TOKEN \}\}/);
  assert.match(planJob, /outputs:\n      action: \$\{\{ steps\.plan\.outputs\.action \}\}/);
  // The app's checks run before Will is asked.
  assert.match(planJob, /npm test -- --ci/);
  // A missing token fails the run instead of skipping it green, so deploys never stop in silence.
  assert.match(planJob, /::error title=No Expo token::/);
  // Ship's token check is in scripts/check-release-env.sh, which fails in red without the token.
  assert.match(readFileSync(path.join(root, 'scripts/check-release-env.sh'), 'utf8'), /refuse "No Expo token"/);
  assert.doesNotMatch(workflow, /present=false/);
});

test('Build Android also runs in expo-release, with the same token and checks', () => {
  const android = readFileSync(path.join(root, '.github/workflows/deploy-android.yml'), 'utf8');
  assert.match(android, /\n    environment: expo-release\n/);
  assert.match(android, /EXPO_TOKEN: \$\{\{ secrets\.EXPO_PUBLISH_TOKEN \}\}/);
  assert.doesNotMatch(android, /secrets\.EXPO_TOKEN/);
  assert.match(android, /run: bash scripts\/check-release-env\.sh/);
  assert.doesNotMatch(android, /required_reviewers/);
  assert.match(android, /actions: read/);
  assert.doesNotMatch(android, /steps\.gate/);
});

test('a Build now run held for approval keeps a merge waiting past 30 minutes, then the merge ships with that build', () => {
  const held = Array(40).fill('1:1').join(',');
  const r = run({ EVENT: 'push', STARTING: held + ',1,0', BUILDS_JSON: '[]', BUILDS_JSON_LATER: runningBuild, VIEW_STATUS: 'FINISHED' });
  assert.equal(r.action, 'update');
  assert.equal((r.stdout.match(/waiting for Will's approval/g) || []).length, 40);
  assert.doesNotMatch(r.summary, /still waiting for approval/);
});

test('a Build now run that is starting its build still gets only 30 minutes', () => {
  const r = run({ EVENT: 'push', STARTING: Array(40).fill('1').join(',') });
  assert.equal(r.action, 'none');
  assert.equal((r.stdout.match(/finish starting its build/g) || []).length, 30);
});

test('a Build now run held past 200 minutes leaves the merge waiting and says how to send it', () => {
  const r = run({ EVENT: 'push', STARTING: Array(205).fill('1:1').join(',') });
  assert.equal(r.action, 'none');
  assert.equal((r.stdout.match(/waiting for Will's approval/g) || []).length, 200);
  assert.match(r.summary, /still waiting for approval after 200 minutes/);
  assert.match(r.stdout, /::warning title=Build now still waiting for approval::/);
});
