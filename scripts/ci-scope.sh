#!/usr/bin/env bash
# Decides which CI jobs a change needs, so jobs that cannot be affected skip instead of spending runner minutes.
# Unsure always means run: an unknown path, an empty or unreadable file list, a manual run, or a push whose parent
# isn't the commit before it all run everything.
#
#   ci-scope.sh web     writes web=true|false     (.github/workflows/test.yml: Browser harnesses and PR smoke)
#   ci-scope.sh native  writes plist=true|false and live=true|false
#                       (.github/workflows/native.yml: the macOS PlistBuddy and Live Activity jobs)
#
# Inputs (environment): EVENT (pull_request | push | workflow_dispatch), BEFORE (a push's github.event.before).
# The checkout must have depth 2. On a pull request HEAD is the PR merged into main and HEAD^1 is main, so
# HEAD^1..HEAD is everything the PR changes. On a push HEAD^1..HEAD is the push when BEFORE is HEAD^1.
# Writes to $GITHUB_OUTPUT (stdout when unset). For tests: CHANGED_FILES_FILE replaces the git diff.
set -uo pipefail

MODE=${1:-}
EVENT=${EVENT:-}
OUT=${GITHUB_OUTPUT:-/dev/stdout}

emit() { printf '%s\n' "$@" >> "$OUT"; }

run_all() {
  echo "Running every job: $1"
  case "$MODE" in
    web) emit web=true ;;
    native) emit plist=true live=true ;;
  esac
  exit 0
}

case "$MODE" in
  web | native) ;;
  *) echo "usage: ci-scope.sh web|native" >&2; exit 2 ;;
esac

case "$EVENT" in
  pull_request) ;;
  push)
    # The web app is fully tested on every push to main.
    [ "$MODE" = web ] && run_all "push"
    parent=$(git rev-parse --verify --quiet 'HEAD^1') || run_all "no parent commit in the checkout"
    [ -n "${BEFORE:-}" ] && [ "$BEFORE" = "$parent" ] || run_all "the push holds more than one commit"
    ;;
  *) run_all "event ${EVENT:-unknown}" ;;
esac

if [ -n "${CHANGED_FILES_FILE:-}" ]; then
  files=$(cat "$CHANGED_FILES_FILE") || run_all "could not read the file list"
else
  files=$(git diff --no-renames --name-only 'HEAD^1' HEAD) || run_all "git diff failed"
fi

[ -n "$files" ] || run_all "no changed files listed"

echo "Changed files:"
printf '  %s\n' $files

if [ "$MODE" = web ]; then
  web=false
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    case "$f" in
      # What the browser jobs load: the web app, its packages and Playwright setup, and this workflow.
      logger/* | package.json | package-lock.json | playwright*.mjs | .github/workflows/test.yml)
        web=true; reason="$f" ;;
      # Never loaded by the browser jobs: the iPhone app, Supabase, Node tests, scripts, docs, other workflows.
      native/* | supabase/* | tests/* | scripts/* | docs/* | design/* | *.md | \
        .github/workflows/native.yml | .github/workflows/deploy-*.yml | .github/workflows/supabase-deploy.yml | \
        .github/workflows/row-sync-*.yml | .github/workflows/live-checks.yml | .github/workflows/no-ai-credit.yml)
        ;;
      *) web=true; reason="$f (not a known path)" ;;
    esac
    [ "$web" = true ] && break
  done <<< "$files"
  if [ "$web" = true ]; then echo "Web app jobs run: $reason"; else echo "Web app jobs skip: nothing they load changed."; fi
  emit "web=$web"
  exit 0
fi

plist=false
live=false
while IFS= read -r f; do
  [ -n "$f" ] || continue
  case "$f" in
    # Everything the macOS jobs build or run, and the files that decide how.
    native/package.json | native/package-lock.json | .github/workflows/native.yml | scripts/ci-scope.sh)
      plist=true; live=true ;;
    native/plugins/withWorkoutLiveActivity.js)
      plist=true; live=true ;;
    native/plugins/*)
      plist=true ;;
    native/modules/insight-live-activity/* | native/app.json | native/app.config.js)
      live=true ;;
  esac
done <<< "$files"
echo "PlistBuddy tests: $plist. Live Activity views and build: $live."
emit "plist=$plist" "live=$live"
