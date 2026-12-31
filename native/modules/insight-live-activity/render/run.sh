#!/bin/bash
# Design and compile check for the workout Live Activity and the Home Screen widgets, on a Mac (Xcode). Not part of the app.
#   1. Type-checks the widget extension and the app's pod sources for the iOS 17 simulator.
#   2. Checks what the widgets' buttons do to the shared storage: a tap counts once, whatever the app is doing.
#   3. Draws the views at true point size to PNGs in $2 (fonts from $1), failing if a view is over Apple's 160 points.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
fonts="${1:?fonts dir}"
out="${2:?out dir}"
work="$(mktemp -d)"
sim=(xcrun --sdk iphonesimulator swiftc -target arm64-apple-ios17.0-simulator)

# The widget extension, as the plugin assembles it.
"${sim[@]}" -typecheck -module-name LiveActivity -parse-as-library \
  "$here/ios/WorkoutActivityAttributes.swift" "$here/ios/InsightWidgetShared.swift" "$here"/ios/widget/*.swift "$here"/widget/*.swift

# The pod, without the Expo module file (it needs ExpoModulesCore, which the full app build covers).
"${sim[@]}" -emit-module -module-name InsightLiveActivity -parse-as-library -emit-module-path "$work/InsightLiveActivity.swiftmodule" \
  "$here/ios/WorkoutActivityAttributes.swift" "$here/ios/InsightWidgetShared.swift" "$here/ios/WorkoutActivityCore.swift"
# The intents as the app compiles them, with the pod imported.
"${sim[@]}" -typecheck -module-name Insight -parse-as-library -I "$work" "$here/widget/WorkoutIntents.swift"

# The views, drawn on the Mac.
xcrun swiftc -O -module-name Render -target "$(uname -m)-apple-macos14.0" -o "$work/render" \
  "$here/ios/WorkoutActivityAttributes.swift" "$here/widget/WorkoutActivityViews.swift" "$here/widget/WorkoutLooks.swift" \
  "$here/ios/InsightWidgetShared.swift" "$here/ios/widget/InsightWidgetArt.swift" "$here/ios/widget/InsightWidgetViews.swift" \
  "$here/render/widgets.swift" "$here/render/main.swift"
"$work/render" "$fonts" "$out"
