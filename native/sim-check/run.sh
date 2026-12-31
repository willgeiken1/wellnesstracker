#!/bin/bash
# Today's version, made-up data, then the new version over it. Not part of the app.
#   run.sh <old.app> <new.app> <folder for pictures>
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; old="$1"; new="$2"; out="$3"; id=com.insightwellness.app
work="$(mktemp -d)"; mkdir -p "$out"
runtime="$(xcrun simctl list runtimes available -j | jq -r '[.runtimes[] | select(.platform == "iOS")] | last | .identifier')"
device="$(xcrun simctl create "Insight screens" "iPhone 17 Pro" "$runtime")"
echo "Simulator $device on $runtime"
trap 'xcrun simctl shutdown "$device" || true' EXIT
xcrun simctl boot "$device"; xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl ui "$device" appearance dark
xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 || true
# No first-use notes from Apple's keyboard.
for k in DidShowContinuousPathIntroduction DidShowGestureKeyboardIntroduction; do xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences $k -bool true; done
ruby "$here/project.rb" "$work"
xcodebuild build-for-testing -project "$work/ScreenTests.xcodeproj" -scheme ScreenTests -destination "id=$device" -derivedDataPath "$work/build" 2>&1 | grep -E "error:|\*\* "
run() { # run <look> <test>
  TEST_RUNNER_SHOTS="$out" TEST_RUNNER_DB="$(db)" TEST_RUNNER_LOOK="$1" xcodebuild test-without-building -project "$work/ScreenTests.xcodeproj" -scheme ScreenTests -destination "id=$device" \
    -derivedDataPath "$work/build" "-only-testing:ScreenTests/ScreenTests/$2" > "$work/log" 2>&1
  grep -E "error:|NOTE|Test Case|\*\* " "$work/log" || tail -n 30 "$work/log"
  xcrun simctl terminate "$device" "$id" 2>/dev/null; sleep 1
}
db() { echo "$(xcrun simctl get_app_container "$device" "$id" data)/Documents/SQLite/insight.db"; }
keep() { sqlite3 "$(db)" 'PRAGMA wal_checkpoint(TRUNCATE);' >/dev/null; cp "$(db)" "$1"; }
back() { rm -f "$(db)-wal" "$(db)-shm"; cp "$1" "$(db)"; }

xcrun simctl install "$device" "$old"
for try in 1 2 3; do run old test1Sample; [ "$(sqlite3 "$(db)" "SELECT count(*) FROM daily_logs WHERE owner_id='demo'")" -gt 100 ] && break; echo "NOTE no sample routines yet, once more"; done
# The sample routines, written by today's version, become the guest's: the sample space itself is emptied when it is left.
keep "$work/sample.db"
for t in $(sqlite3 "$(db)" "SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name='owner_id' WHERE m.type='table'"); do
  sqlite3 "$(db)" "UPDATE OR REPLACE $t SET owner_id='guest' WHERE owner_id='demo';"
done
sqlite3 "$(db)" "SELECT 'NOTE seed keys '||owner_id||' '||group_concat(key) FROM workout_local GROUP BY owner_id;"
run old test2Guest
if [ "${ONLY:-}" = typing ]; then run old test9Typing; fi
keep "$work/before.db"
for t in daily_blocks daily_items daily_placements daily_logs daily_types daily_pauses; do echo "NOTE before $t $(sqlite3 "$work/before.db" "SELECT count(*) FROM $t WHERE owner_id='guest'")"; done

xcrun simctl install "$device" "$new"
run after test3AfterUpdate
keep "$work/after.db"
python3 "$here/compare.py" "$work/before.db" "$work/after.db"

look() { # look <name> <theme> <clock>
  back "$work/after.db"
  sqlite3 "$(db)" "DELETE FROM settings WHERE owner_id='guest'; INSERT INTO settings(owner_id,id,updated_at,device_id,theme_override) VALUES('guest','00000000-0000-4000-8000-00000000000a',1,'sim','$2');
    INSERT OR IGNORE INTO workout_local(owner_id,key,value) VALUES('guest','settings-prefs','{}');
    UPDATE workout_local SET value=json_set(value,'\$.units.clock','$3') WHERE owner_id='guest' AND key='settings-prefs' AND json_extract(value,'\$.units') IS NOT NULL;
    UPDATE workout_local SET value=json_set(value,'\$.units',json_object('clock','$3')) WHERE owner_id='guest' AND key='settings-prefs' AND json_extract(value,'\$.units') IS NULL;"
  xcrun simctl ui "$device" appearance "$2"
  for t in ${4:-test4Types test5Library test6Edit test7Settings}; do run "$1" "$t"; done
}

if [[ "${ONLY:-all}" == *log* || "${ONLY:-all}" == all ]]; then
  back "$work/after.db"
  rm -f ~/Library/Logs/DiagnosticReports/*.ips
  # Which process Insight is, twice a second: a restart shows as a new number.
  ( last=x; while :; do now="$(xcrun simctl spawn "$device" launchctl list 2>/dev/null | awk '/UIKitApplication:com.insightwellness.app/ {print $1}')"; [ "$now" = "$last" ] || { echo "NOTE pid $(date +%T) ${now:-none}"; last="$now"; }; sleep 0.5; done ) & watcher=$!
  run live test8LogSet
  kill $watcher
  for f in ~/Library/Logs/DiagnosticReports/*.ips; do [ -f "$f" ] || continue; echo "FILE crash $(basename "$f")"; head -c 6000 "$f"; echo; done
  xcrun simctl spawn "$device" log show --last 6m --style compact --predicate '(process CONTAINS "Insight" OR process == "LiveActivity") AND messageType >= error OR eventMessage CONTAINS "WorkoutSetIntent" OR eventMessage CONTAINS "WorkoutRestIntent"' 2>/dev/null | grep -vE "Prepared|fetch metadata|RemoteExecution|CGBitmap|CGDisplay" | cut -c1-260 | tail -n 90 | sed 's/^/FILE log /'
fi
o="${ONLY:-all}"
case "$o" in typing) run new test9Typing ;; esac
case "$o" in all|*screens*|darkonly) look dark dark 12 ;; esac
case "$o" in all|*screens*|h24) look dark24 dark 24 "test6Edit test7Settings" ;; esac
case "$o" in all|*screens*|light) look light light 12 ;; esac
