import Foundation
#if canImport(ActivityKit) && os(iOS)
import ActivityKit
#endif

// The workout on the Lock Screen and in the Dynamic Island. This file is compiled into the app (the
// InsightLiveActivity pod) and into the widget extension, so both read the same state. The app writes the state from
// the workout store (src/features/workout/live-activity.ts); the widget's buttons change it in place with `apply`, and
// leave what they did in a queue for the app to save. Times are milliseconds since 1970, as in the app.

/// What a widget button asks for.
public enum WorkoutActivityCommand: Hashable, Sendable {
  /// Weight down (-1) or up (+1) by the exercise's step.
  case weight(Int)
  /// Reps down (-1) or up (+1).
  case reps(Int)
  /// Log the shown set with the shown weight and reps.
  case log
  /// Add seconds to the running rest.
  case addRest(Double)
  /// End the running rest now.
  case skip
}

/// One change a button made, left for the app to save to the workout.
public struct WorkoutActivityEvent: Codable, Hashable, Sendable {
  /// "draft" (weight or reps changed), "log", "rest" (rest end moved) or "skip".
  public var type: String
  public var entryId: String?
  public var index: Int?
  public var weight: Double?
  public var reps: Int?
  /// When the button was pressed.
  public var at: Double
  /// The workout the activity showed, so a press is never saved into another workout or account.
  public var sessionId: String?
  /// For "rest": the new end and length of the rest. For "log": the seconds of rest the widget started (0 for none),
  /// so the app starts the same countdown the person saw.
  public var end: Double?
  public var length: Double?
}

/// One set as the widget shows it.
public struct WorkoutActivitySet: Codable, Hashable, Sendable {
  public var entryId: String
  public var index: Int
  /// The exercise, as the app names it ("Bench press").
  public var name: String
  /// A short name for the Dynamic Island ("Bench").
  public var short: String
  /// The working set's number; 0 for a warm-up.
  public var num: Int
  /// Working sets of this exercise.
  public var of: Int
  public var weight: Double
  public var reps: Int
  /// "lb" or "kg".
  public var unit: String
  /// Seconds of rest that start once this set is logged; 0 when none starts.
  public var rest: Double
  /// Logged one side at a time. The right side takes its own weight and reps when the app has them, else the left's.
  public var uni: Bool?
  public var rightWeight: Double?
  public var rightReps: Int?
  /// One side of a unilateral set that leaves the other side to log: logging it adds no set, so the pair counts once.
  public var half: Bool?
}

/// The person's palette, as hex colours, so the widget matches the app.
public struct WorkoutActivityColors: Codable, Hashable, Sendable {
  public var card: String
  public var field: String
  public var track: String
  public var text: String
  public var muted: String
  public var training: String
  public var onTraining: String
  public var success: String
  public var accent: String
  public var accent2: String
  /// The Dark food and sleep colours, for the Ridgeline's pillar gradient.
  public var food: String?
  public var sleep: String?
  /// The Aurora's airglow: the accent lit (air), and sleep leaning to the accent (air2).
  public var air: String?
  public var air2: String?
  /// The globe's night side, for Night tint.
  public var night: String?
}

/// The person's Live Activity look (Settings, Appearance, Live Activity): the Home map's case ("ridge", "aurora" or
/// "basic") and their pick of its five looks, 0 to 4.
public struct WorkoutActivityLook: Codable, Hashable, Sendable {
  public var kind: String
  public var pick: Int
}

/// The words the widget shows, in the app's language. `{n}`, `{of}` and `{unit}` are filled in by the widget.
public struct WorkoutActivityLabels: Codable, Hashable, Sendable {
  public var setOf: String
  public var warmup: String
  public var next: String
  public var rest: String
  public var restDone: String
  public var go: String
  public var addRest: String
  public var skip: String
  public var workoutDone: String
  public var allLogged: String
  public var allLoggedHint: String
  public var more: String
  public var moreHint: String
  public var time: String
  public var sets: String
  public var setsCount: String
  public var lifted: String
  public var reps: String
  public var done: String
  public var log: String
  public var lessWeight: String
  public var moreWeight: String
  public var fewerReps: String
  public var moreReps: String
}

/// The rest alert the app would schedule, so a rest started from the widget still buzzes when it ends.
public struct WorkoutActivityAlert: Codable, Hashable, Sendable {
  public var id: String
  public var title: String
  public var body: String
}

public struct WorkoutActivityAttributes: Codable, Hashable, Sendable {
  public var sessionId: String
  public var labels: WorkoutActivityLabels

  public init(sessionId: String, labels: WorkoutActivityLabels) {
    self.sessionId = sessionId
    self.labels = labels
  }

  public enum Phase: String, Codable, Hashable, Sendable {
    /// A set to log.
    case lift
    /// A rest is counting down (or has run out, when `restEnd` has passed).
    case rest
    /// Every planned set is logged; the workout is still open.
    case all
    /// The workout is finished.
    case fin
  }

  public struct ContentState: Codable, Hashable, Sendable {
    public var title: String
    public var startedAt: Double
    public var phase: Phase
    /// The set to log next.
    public var set: WorkoutActivitySet?
    /// The sets after it, in order (a few, so the widget can move on without the app).
    public var plan: [WorkoutActivitySet]
    /// More sets are planned after `plan`: when the widget runs through it, the next set is in the app, not "all logged".
    public var more: Bool?
    public var restEnd: Double?
    public var restLength: Double
    /// Working sets logged, and planned.
    public var sets: Int
    public var total: Int
    /// Weight lifted this workout, in `unit`.
    public var volume: Double
    public var unit: String
    public var finishedAt: Double?
    public var colors: WorkoutActivityColors
    public var alert: WorkoutActivityAlert?
    /// The look to draw; a state without one (an older app) draws the default.
    public var look: WorkoutActivityLook?

    /// A rest is counting down at `now`.
    public func resting(_ now: Double) -> Bool { phase == .rest && (restEnd ?? 0) > now }
    /// The rest has run out and the next set is up.
    public func restOver(_ now: Double) -> Bool { phase == .rest && (restEnd ?? 0) <= now }
    /// When the widget should redraw as "Rest done".
    public var staleAt: Double? { phase == .rest ? restEnd : nil }

    /// Applies a button to the state and returns what the app should save. Returns nothing when the button does
    /// not apply any more (a rest that already ended, a set that is gone).
    public mutating func apply(_ command: WorkoutActivityCommand, now: Double) -> [WorkoutActivityEvent] {
      switch command {
      case .weight(let dir):
        guard var s = set, phase == .lift || restOver(now) else { return [] }
        s.weight = WorkoutActivityMath.stepWeight(s.weight, unit: s.unit, dir: dir)
        set = s
        return [draft(s, now)]
      case .reps(let dir):
        guard var s = set, phase == .lift || restOver(now) else { return [] }
        s.reps = min(100, max(0, s.reps + (dir < 0 ? -1 : 1)))
        set = s
        return [draft(s, now)]
      case .log:
        guard let s = set, phase == .lift || restOver(now), s.reps > 0 else { return [] }
        if s.num > 0 {
          if s.half != true { sets += 1 }
          volume += WorkoutActivityMath.volume(s, to: unit)
        }
        var logged = WorkoutActivityEvent(type: "log", entryId: s.entryId, index: s.index, weight: s.weight, reps: s.reps, at: now)
        // The rest it starts, for the app to match. Past the sets it carries with more waiting, the app's own rest stands.
        logged.length = plan.isEmpty ? (more == true ? nil : 0) : s.rest
        if let next = plan.first {
          plan.removeFirst()
          set = next
          if s.rest > 0 {
            phase = .rest
            restEnd = now + s.rest * 1000
            restLength = s.rest
          } else {
            phase = .lift
            restEnd = nil
          }
        } else {
          set = nil
          phase = .all
          restEnd = nil
        }
        return [logged]
      case .addRest(let seconds):
        guard resting(now), let end = restEnd else { return [] }
        restEnd = end + seconds * 1000
        restLength += seconds
        return [WorkoutActivityEvent(type: "rest", at: now, end: restEnd, length: restLength)]
      case .skip:
        guard phase == .rest else { return [] }
        phase = set == nil ? .all : .lift
        restEnd = nil
        return [WorkoutActivityEvent(type: "skip", at: now)]
      }
    }

    private func draft(_ s: WorkoutActivitySet, _ now: Double) -> WorkoutActivityEvent {
      WorkoutActivityEvent(type: "draft", entryId: s.entryId, index: s.index, weight: s.weight, reps: s.reps, at: now)
    }
  }
}

#if canImport(ActivityKit) && os(iOS)
extension WorkoutActivityAttributes: ActivityAttributes {}
#endif

public enum WorkoutActivityMath {
  /// The logger's steppers (stepWeight in logger/model.ts): 5 lb (2.5 under 100) or 2.5 kg (1.25 under 45).
  public static func stepWeight(_ value: Double, unit: String, dir: Int) -> Double {
    let step = unit == "kg" ? (value >= 45 ? 2.5 : 1.25) : (value >= 100 ? 5 : 2.5)
    return max(0, ((value + Double(dir < 0 ? -1 : 1) * step) / step).rounded() * step)
  }

  /// A logged set's weight times reps in `unit`, both sides for a one-side-at-a-time set, as the logger counts it.
  public static func volume(_ s: WorkoutActivitySet, to unit: String) -> Double {
    let left = convert(s.weight, from: s.unit, to: unit) * Double(s.reps)
    guard s.uni == true else { return left }
    return left + convert(s.rightWeight ?? s.weight, from: s.unit, to: unit) * Double(s.rightReps ?? s.reps)
  }

  public static func convert(_ weight: Double, from: String, to: String) -> Double {
    if from == to { return weight }
    return from == "kg" ? weight / 0.45359237 : weight * 0.45359237
  }

  /// 185, 187.5, 1.25: no trailing zeros.
  public static func number(_ value: Double) -> String {
    if value == value.rounded() { return String(Int(value)) }
    var s = String(format: "%.2f", value)
    while s.hasSuffix("0") { s.removeLast() }
    return s
  }

  /// 11,620
  public static func grouped(_ value: Double) -> String {
    let f = NumberFormatter()
    f.numberStyle = .decimal
    f.maximumFractionDigits = 0
    return f.string(from: NSNumber(value: value.rounded())) ?? String(Int(value.rounded()))
  }

  /// 32:10 or 1:02:05
  public static func clock(_ seconds: Double) -> String {
    let s = max(0, Int(seconds.rounded(.down)))
    let h = s / 3600, m = (s % 3600) / 60, x = s % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, x) : String(format: "%d:%02d", m, x)
  }

  public static func fill(_ template: String, _ values: [String: String]) -> String {
    values.reduce(template) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
  }
}
