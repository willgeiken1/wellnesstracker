import ActivityKit
import SwiftUI
import WidgetKit

// The widget extension: one Live Activity, the workout under way. Tapping anywhere but a button opens the logger.

@main
struct InsightLiveActivityBundle: WidgetBundle {
  var body: some Widget {
    WorkoutLiveActivity()
  }
}

/// insight://workout/start resumes the workout that is under way.
let workoutLink = URL(string: "insight://workout/start")

struct WorkoutLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
      let p = WorkoutPalette(context.state.colors)
      WorkoutLockView(attributes: context.attributes, state: context.state, stale: context.isStale)
        .activityBackgroundTint(p.card.opacity(0.94))
        .activitySystemActionForegroundColor(p.text)
        .widgetURL(workoutLink)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          WorkoutExpandedLeading(state: context.state, stale: context.isStale)
            .padding(.leading, 6)
        }
        DynamicIslandExpandedRegion(.trailing) {
          WorkoutExpandedTrailing(state: context.state)
            .padding(.trailing, 6)
        }
        DynamicIslandExpandedRegion(.bottom) {
          WorkoutExpandedBottom(attributes: context.attributes, state: context.state, stale: context.isStale)
            .padding(.horizontal, 6)
        }
      } compactLeading: {
        WorkoutCompactLeading(attributes: context.attributes, state: context.state, stale: context.isStale)
          .padding(.leading, 2)
      } compactTrailing: {
        WorkoutCompactTrailing(attributes: context.attributes, state: context.state, stale: context.isStale)
          .padding(.trailing, 2)
      } minimal: {
        WorkoutMinimal(attributes: context.attributes, state: context.state, stale: context.isStale)
      }
      .widgetURL(workoutLink)
      .keylineTint(WorkoutPalette(context.state.colors).training)
    }
  }
}
