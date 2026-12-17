import AppIntents
import Foundation
#if canImport(InsightLiveActivity)
// Internal, as Expo's generated ExpoModulesProvider imports it: Swift refuses two different implicit levels.
internal import InsightLiveActivity
#endif

// The Live Activity's buttons. This file is in both the app and the widget extension: the widget draws the buttons,
// and the system runs each one in the app (LiveActivityIntent), where WorkoutActivityStore changes the activity and
// keeps the change for the app to save. The widget's copy never runs; it only has to know the intents exist.

enum WorkoutIntentRunner {
  static func run(_ command: WorkoutActivityCommand) async {
    #if canImport(InsightLiveActivity)
    await WorkoutActivityStore.shared.handle(command)
    #endif
  }
}

struct LogWorkoutSetIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Log set"
  static let isDiscoverable = false
  init() {}
  func perform() async throws -> some IntentResult {
    await WorkoutIntentRunner.run(.log)
    return .result()
  }
}

struct StepWorkoutSetIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Change weight or reps"
  static let isDiscoverable = false
  /// "weight" or "reps"
  @Parameter(title: "Field") var field: String
  /// -1 or 1
  @Parameter(title: "Direction") var direction: Int
  init() {}
  init(field: String, direction: Int) {
    self.field = field
    self.direction = direction
  }
  func perform() async throws -> some IntentResult {
    await WorkoutIntentRunner.run(field == "reps" ? .reps(direction) : .weight(direction))
    return .result()
  }
}

struct AddWorkoutRestIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Add 15 seconds of rest"
  static let isDiscoverable = false
  init() {}
  func perform() async throws -> some IntentResult {
    await WorkoutIntentRunner.run(.addRest(15))
    return .result()
  }
}

struct SkipWorkoutRestIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Skip rest"
  static let isDiscoverable = false
  init() {}
  func perform() async throws -> some IntentResult {
    await WorkoutIntentRunner.run(.skip)
    return .result()
  }
}
