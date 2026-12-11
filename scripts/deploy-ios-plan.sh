#!/usr/bin/env bash
# Decides what .github/workflows/deploy-ios.yml does, and writes what is waiting for the next TestFlight build to the
# run's summary. Run from native/. Writes action=build|update|none to $GITHUB_OUTPUT:
# - build:  start a production build on EAS (only on a "Build now" run: workflow_dispatch with mode=build);
# - update: publish an over-the-air update (only on a merge, and only when a finished build has this native code);
# - none:   do nothing. On a merge this means native code changed since the last build, so the merge waits for the
#           next "Build now". An update built from it would need native code that no installed app has.
#
# A manual run with mode=update publishes an update the same way a merge would (to resend one that failed).
# Inputs (environment): EVENT (push | workflow_dispatch), MODE (check | build | update), FORCE (true | false),
# GITHUB_REPOSITORY, GH_TOKEN. For tests: EAS_BIN and GH_BIN replace the eas and gh commands, POLL_SECONDS the wait.
set -euo pipefail

EVENT=${EVENT:-push}
MODE=${MODE:-check}
FORCE=${FORCE:-false}
POLL_SECONDS=${POLL_SECONDS:-60}
OUT=${GITHUB_OUTPUT:-/dev/null}
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}

eas() {
  if [ -n "${EAS_BIN:-}" ]; then "$EAS_BIN" "$@"; else npx --yes "$EAS_CLI" "$@"; fi
}
gh_cli() {
  if [ -n "${GH_BIN:-}" ]; then "$GH_BIN" "$@"; else gh "$@"; fi
}
say() { printf '%s\n' "$*" >> "$SUMMARY"; }

fingerprint() {
  eas fingerprint:generate --platform ios --build-profile production --json --non-interactive | jq -r '.hash // empty'
}
builds_for() {
  eas build:list --platform ios --build-profile production --fingerprint-hash "$1" --limit 50 --json --non-interactive
}

hash=$(fingerprint)
if [ -z "$hash" ]; then echo "::error::No fingerprint"; exit 1; fi

failed=""
# A merge, or a manual update run, publishes when it can.
publishing=false
if [ "$EVENT" = "push" ] || [ "$MODE" = "update" ]; then publishing=true; fi
lookup() {
  builds=$(builds_for "$hash")
  finished=$(jq '[.[] | select(.status == "FINISHED")] | length' <<<"$builds")
  pending=$(jq -r '[.[] | select(.status == "NEW" or .status == "IN_QUEUE" or .status == "IN_PROGRESS")][0].id // empty' <<<"$builds")
}
lookup

# A "Build now" run registers its build on EAS a few minutes after it starts. A merge that lands in that gap finds no
# build for its native code yet and would wait for the next "Build now" by mistake, so it waits for that run to finish
# (at most 30 minutes) and then looks again. A Build now run that is still waiting for Will's approval (status
# "waiting", the expo-release environment) has not started its build yet, so time spent on it doesn't count toward
# those 30 minutes; the merge keeps waiting up to 200 minutes in all, inside the job's 240-minute limit.
# A manual run skips this: it would count itself.
held_too_long=false
if [ "$EVENT" = "push" ] && [ "$finished" -eq 0 ] && [ -z "$pending" ]; then
  waited=false
  active=0
  for _ in $(seq 1 200); do
    # Only runs on main can build; a check run also counts, which only delays this merge a little.
    if ! starting=$(gh_cli api "repos/${GITHUB_REPOSITORY}/actions/workflows/deploy-ios.yml/runs?event=workflow_dispatch&branch=main&per_page=20" \
      --jq '[.workflow_runs[] | select(.status != "completed") | .status] | "\(length) \([.[] | select(. == "waiting")] | length)"'); then
      echo "::warning title=Couldn't check for Build now::If a Build now run was starting, this merge ships with the build after it."
      break
    fi
    read -r running held <<<"$starting"
    [[ "$running" =~ ^[0-9]+$ ]] && [[ "${held:-}" =~ ^[0-9]+$ ]] && [ "$running" -gt 0 ] || break
    if [ "$held" -lt "$running" ]; then
      active=$((active + 1))
      [ "$active" -le 30 ] || break
      echo "Waiting for a Build now run to finish starting its build."
    else
      echo "Waiting for a Build now run that is waiting for Will's approval."
    fi
    waited=true
    sleep "$POLL_SECONDS"
  done
  # The loop ran out while the run was still held: say so, since this merge then waits for the next Build now.
  if [ "$waited" = "true" ] && [ "${held:-0}" -gt 0 ] && [ "${running:-0}" -gt 0 ] && [ "$held" -ge "$running" ]; then held_too_long=true; fi
  if [ "$waited" = "true" ]; then lookup; fi
fi
# On a merge: a build with this native code still queued or running is waited for, so the merge ships as an update
# once that build is out. If it fails or is canceled, the merge waits for the next "Build now" instead of building.
if [ "$publishing" = "true" ] && [ "$finished" -eq 0 ] && [ -n "$pending" ]; then
  echo "Waiting for build $pending with this native code."
  while :; do
    status=$(eas build:view "$pending" --json | jq -r '.status')
    case "$status" in
      FINISHED) finished=1; pending=""; break ;;
      NEW|IN_QUEUE|IN_PROGRESS) sleep "$POLL_SECONDS" ;;
      *) failed="$pending ($status)"; pending=""; break ;;
    esac
  done
fi

reason=""
if [ "$publishing" = "true" ]; then
  if [ "$finished" -gt 0 ]; then action=update; else action=none; fi
elif [ "$MODE" = "build" ]; then
  if [ "$FORCE" = "true" ]; then action=build; reason="forced"
  elif [ "$finished" -gt 0 ]; then action=none; reason="already built"
  elif [ -n "$pending" ]; then action=none; reason="already building"
  else action=build
  fi
else
  action=none
fi
echo "action=$action" >> "$OUT"

# ---- Summary: what happened, and what the next build will carry ----
waiting=false
[ "$finished" -eq 0 ] && [ -z "$pending" ] && waiting=true

if [ "$publishing" = "true" ]; then
  if [ "$action" = "update" ]; then
    say "### Published as an update"
    say "A TestFlight build already has this native code, so this goes out as an over-the-air update."
  else
    say "### Waiting for the next build"
    if [ -n "$failed" ]; then
      say "The build with this native code, \`$failed\`, didn't finish, so this waits for the next **Build now** (no build used, no update published)."
    else
      say "Native code changed since the last TestFlight build, so this waits for **Build now** (no build used, no update published). Merges after it wait too, since they carry the same new native code."
    fi
    if [ "$held_too_long" = "true" ]; then
      say "A Build now run was still waiting for approval after 200 minutes. Once it is approved and built, run Deploy iOS in mode \`update\` to send this merge, which that build doesn't include."
      echo "::warning title=Build now still waiting for approval::This merge isn't in that build. After approving it, run mode update."
    fi
    echo "::notice title=Waiting for Build now::No TestFlight build has this native code; nothing was built or published."
  fi
else
  case "$action:$reason" in
    build:forced) say "### Building now (forced)"; say "Starting a TestFlight build even though one with this native code exists." ;;
    build:*) say "### Building now"; say "Starting a TestFlight build with everything merged so far." ;;
    none:already\ built) say "### Nothing to build"; say "A TestFlight build already has this native code, so no build was used. Code-only merges reach the phone as updates." ;;
    none:already\ building) say "### Already building"; say "A build with this native code is already queued or running (\`$pending\`), so no second build was started." ;;
    *) say "### Check" ;;
  esac
fi
say ""
say "Native fingerprint: \`$hash\` ($finished finished build(s) with it)."

last=$(eas build:list --platform ios --build-profile production --status finished --limit 1 --json --non-interactive 2>/dev/null || echo '[]')
last_id=$(jq -r '.[0].id // empty' <<<"$last")
last_commit=$(jq -r '.[0].gitCommitHash // empty' <<<"$last")
last_number=$(jq -r '.[0].appBuildVersion // empty' <<<"$last")
last_date=$(jq -r '.[0].completedAt // .[0].createdAt // empty' <<<"$last")

if [ -z "$last_id" ]; then
  say "No finished TestFlight build found."
elif [ "$waiting" = "true" ] || [ "$EVENT" = "workflow_dispatch" ]; then
  say "Last TestFlight build: ${last_number:+build $last_number, }\`$last_id\`, finished ${last_date:-at an unknown time}, from \`${last_commit:0:7}\`."
  if [ -n "$last_commit" ] && git cat-file -e "${last_commit}^{commit}" 2>/dev/null; then
    # Paths that usually change the native code. A guide only: the fingerprint above is what decides.
    native_re='^native/(package\.json|package-lock\.json|app\.json|app\.config\.(js|ts)|eas\.json|plugins/|ios/|android/|modules/|targets/|patches/)'
    commits=$(git log --first-parent --format='%H' "${last_commit}..HEAD")
    count=$(printf '%s' "$commits" | grep -c . || true)
    say ""
    if [ "$count" -eq 0 ]; then
      say "Nothing merged since that build."
    else
      say "Merged since that build ($count), in the next build if built now. ⚙️ = touches native files:"
      say ""
      while read -r c; do
        [ -n "$c" ] || continue
        subject=$(git log -1 --format='%s' "$c")
        files=$(git diff-tree --no-commit-id --name-only -r -m --first-parent "$c")
        if grep -Eq "$native_re" <<<"$files"; then
          say "- ⚙️ ${subject} (\`${c:0:7}\`)"
        else
          say "- ${subject} (\`${c:0:7}\`)"
        fi
      done <<<"$commits"
    fi
  elif [ -n "$last_commit" ]; then
    say "That build's commit isn't in main's history, so the list of merges since it can't be shown."
  fi
fi
