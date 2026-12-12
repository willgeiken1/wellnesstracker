import AppIntents
import SwiftUI

/// A widget button for one control.
struct WorkoutButton<Label: View>: View {
  let control: WorkoutControl
  @ViewBuilder let label: () -> Label
  var body: some View {
    switch control {
    case .log: Button(intent: LogWorkoutSetIntent()) { label() }.buttonStyle(.plain)
    case .weight(let d): Button(intent: StepWorkoutSetIntent(field: "weight", direction: d)) { label() }.buttonStyle(.plain)
    case .reps(let d): Button(intent: StepWorkoutSetIntent(field: "reps", direction: d)) { label() }.buttonStyle(.plain)
    case .addRest: Button(intent: AddWorkoutRestIntent()) { label() }.buttonStyle(.plain)
    case .skip: Button(intent: SkipWorkoutRestIntent()) { label() }.buttonStyle(.plain)
    }
  }
}
