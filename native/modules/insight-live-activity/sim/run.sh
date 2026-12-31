#!/bin/bash
# The widgets on a real simulator Home Screen (WidgetTests.swift). Not part of the app.
#   run.sh <Insight Wellness.app built for the simulator> <folder for pictures>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
app="${1:?app}"
out="${2:?out dir}"
work="$(mktemp -d)"
mkdir -p "$out"
runtime="$(xcrun simctl list runtimes available -j | jq -r '[.runtimes[] | select(.platform == "iOS")] | last | .identifier')"
device="$(xcrun simctl create "Insight widgets" "iPhone 17 Pro" "$runtime")"
echo "Simulator $device on $runtime"
trap 'xcrun simctl shutdown "$device" || true' EXIT
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl ui "$device" appearance dark
xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 || true
xcrun simctl install "$device" "$app"
codesign -d --entitlements - "$app" 2>&1 | tail -n 20 || true
ruby "$here/project.rb" "$work"
group="$(xcrun simctl get_app_container "$device" com.insightwellness.app groups | awk '/group\.com\.insightwellness\.app/ {print $2}')"
xcodebuild build-for-testing -project "$work/WidgetTests.xcodeproj" -scheme WidgetTests -destination "id=$device" -derivedDataPath "$work/build" 2>&1 | grep -E "error:|\*\* "
run() {
  local ended=0
  TEST_RUNNER_SHOTS="$out" TEST_RUNNER_SHARED="$group" xcodebuild test-without-building -project "$work/WidgetTests.xcodeproj" -scheme WidgetTests -destination "id=$device" \
    -derivedDataPath "$work/build" "-only-testing:WidgetTests/WidgetTests/$1" > "$work/$1.log" 2>&1 || ended=$?
  grep -E "error:|NOTE|Test Case|\*\* " "$work/$1.log" || tail -n 30 "$work/$1.log"
  return "$ended"
}
status=0
for t in test1AddWidgets test2SampleData test3ExactlyOnce; do run "$t" || status=1; done
xcrun simctl ui "$device" appearance light
run test4Light || status=1
# What the app and the widgets share, as it was left (sample data only).
echo "Shared folder: ${group:-none}"
if [ -n "${group:-}" ]; then find "$group/widgets" -type f | head -40; cp -R "$group/widgets" "$out/shared" 2>/dev/null || true; fi
xcrun simctl spawn "$device" log show --last 15m --style compact --predicate 'process == "LiveActivity" OR (process == "chronod" AND eventMessage CONTAINS "insightwellness" AND messageType == error)' 2>/dev/null | tail -n 200 > "$out/log.txt" || true
exit "$status"
