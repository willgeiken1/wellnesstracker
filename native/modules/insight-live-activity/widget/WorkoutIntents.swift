import AppIntents
import Foundation
#if canImport(InsightLiveActivity)
// Internal, as Expo's generated ExpoModulesProvider imports it: Swift refuses two different implicit levels.
internal import InsightLiveActivity
#endif

// The Live Activity's buttons, and the Home Screen Workout widget's. This file is in both the app and the widget extension: the widget draws the buttons,
// and the system runs each one in the app (LiveActivityIntent), where WorkoutActivityStore changes the activity and
// keeps the change for the app to save. The widget's copy never runs; it only has to know the intents exist.

enum WorkoutIntentRunner {
  static func run(_ command: WorkoutActivityCommand, seen: InsightWidgetSeen? = nil) async {
    #if canImport(InsightLiveActivity)
    await WorkoutActivityStore.shared.handle(command, seen: seen)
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

/// The Home Screen Workout widget's buttons. A widget can be a moment behind the workout, so each press carries the set it
/// was drawn for, and one for a set that is no longer up changes nothing: a double tap never logs the next set too.
struct WorkoutWidgetIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Workout widget"
  static let isDiscoverable = false
  /// "log", "rest", "skip", "weight" or "reps"
  @Parameter(title: "Button") var button: String
  /// Seconds of rest, or -1 and 1 for the steppers.
  @Parameter(title: "Amount") var amount: Int
  @Parameter(title: "Workout") var session: String
  @Parameter(title: "Exercise") var entry: String
  @Parameter(title: "Set") var index: Int
  init() {}
  init(_ command: WorkoutActivityCommand, _ seen: InsightWidgetSeen) {
    switch command {
    case .log: button = "log"; amount = 0
    case .addRest(let seconds): button = "rest"; amount = Int(seconds)
    case .skip: button = "skip"; amount = 0
    case .weight(let by): button = "weight"; amount = by
    case .reps(let by): button = "reps"; amount = by
    }
    session = seen.sessionId
    entry = seen.entryId
    index = seen.index
  }
  func perform() async throws -> some IntentResult {
    let command: WorkoutActivityCommand
    switch button {
    case "log": command = .log
    case "rest": command = .addRest(Double(amount))
    case "skip": command = .skip
    case "weight": command = .weight(amount)
    case "reps": command = .reps(amount)
    default: return .result()
    }
    await WorkoutIntentRunner.run(command, seen: InsightWidgetSeen(sessionId: session, entryId: entry, index: index))
    return .result()
  }
}
