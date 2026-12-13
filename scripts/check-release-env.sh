#!/bin/bash
# Runs first in every job that holds EXPO_PUBLISH_TOKEN, the Expo token that can publish and build (Deploy iOS's
# ship job, Build Android). It goes on only when all of these are confirmed, and anything it can't confirm stops
# the run in red, with nothing published or built:
# - the token is there;
# - a run started by hand was started by Will, and any re-run was started by Will;
# - expo-release can be read, and its Deployment branches are exactly main: Selected branches with one rule, the
#   branch main. Protected branches, any other branch or tag, no rule, or settings it can't read all stop the run.
# Env: GITHUB_REPOSITORY, HAS_TOKEN, EVENT, ACTOR, TRIGGERING_ACTOR, RUN_ATTEMPT, NOTHING (the "Nothing was ..." sentence).
# Tests: tests/check-release-env.test.mjs runs this script against a stand-in gh.
set -uo pipefail

# The only account that releases. A run started by anyone else is refused.
RELEASER=willgeiken1
NOTHING=${NOTHING:-Nothing was published or built.}

refuse() {
  echo "::error title=$1::$2 $NOTHING"
  exit 1
}

[ "${HAS_TOKEN:-}" = "true" ] ||
  refuse "No Expo token" "Add EXPO_PUBLISH_TOKEN to the expo-release environment (native/docs/testflight.md)."

event=${EVENT:-}
actor=${ACTOR:-}
triggering=${TRIGGERING_ACTOR:-}
attempt=${RUN_ATTEMPT:-}
[ -n "$event" ] && [ -n "$actor" ] && [ -n "$triggering" ] && [[ "$attempt" =~ ^[1-9][0-9]*$ ]] ||
  refuse "Couldn't tell who started this run" "The run's event, actor or attempt is missing."
if [ "$event" = "workflow_dispatch" ] && { [ "$actor" != "$RELEASER" ] || [ "$triggering" != "$RELEASER" ]; }; then
  refuse "Only Will starts a release by hand" "This run was started by $triggering, not $RELEASER."
fi
# A re-run deploys an older commit again, so it is a release by whoever re-ran it.
if { [ "$attempt" != "1" ] || [ "$triggering" != "$actor" ]; } && [ "$triggering" != "$RELEASER" ]; then
  refuse "Only Will re-runs a release" "This run was re-run by $triggering, not $RELEASER."
fi

repo=${GITHUB_REPOSITORY:-}
[ -n "$repo" ] || refuse "Couldn't read expo-release's settings" "GITHUB_REPOSITORY is missing."

# "false true" is Selected branches: not every protected branch, only the rules listed below.
if ! policy=$(gh api "repos/$repo/environments/expo-release" \
  --jq '.deployment_branch_policy | if . == null then "none" else "\(.protected_branches) \(.custom_branch_policies)" end'); then
  refuse "Couldn't read expo-release's settings" "So it can't be confirmed that only main can use the token."
fi
[ "$policy" = "false true" ] ||
  refuse "expo-release isn't limited to main" "Set its Deployment branches to Selected branches with only main (native/docs/testflight.md)."

if ! rules=$(gh api "repos/$repo/environments/expo-release/deployment-branch-policies?per_page=100" \
  --jq '"\(.total_count) \([.branch_policies[] | "\(.type):\(.name)"] | join(","))"'); then
  refuse "Couldn't read expo-release's settings" "So it can't be confirmed that only main can use the token."
fi
[ "$rules" = "1 branch:main" ] ||
  refuse "expo-release isn't limited to main" "Its Deployment branches must list only the branch main (native/docs/testflight.md)."

echo "expo-release is limited to main, and this run was started by $triggering."
