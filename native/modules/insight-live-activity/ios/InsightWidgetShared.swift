import Foundation

// What the Home Screen and Lock Screen widgets draw, and the taps they leave for the app. This file is compiled into the
// app (the InsightLiveActivity pod) and into the widget extension. The app writes the snapshot after every change
// (src/features/phone-widgets/snapshot.ts); the widgets read it, and write only taps. Times are milliseconds since 1970.

public struct InsightWidgetColors: Codable, Hashable, Sendable {
  public var top, bottom, flat, field, track, dim, text, muted, training, food, water, sleep, success, on: String
}

public struct InsightWidgetNutrient: Codable, Hashable, Sendable {
  public var eaten: Double?
  public var goal: Double
}

public struct InsightWidgetFoodDay: Codable, Hashable, Sendable {
  public var day: String
  public var start, end, goal: Double
  public var logged: Bool
  public var eaten: Double?
  public var marks: [Double]
  public var protein, carbs, fat: InsightWidgetNutrient
}

public struct InsightWidgetWeek: Codable, Hashable, Sendable {
  public var letters: [String]
  public var done: [Bool]
  public var today, count, goal: Int
}

public struct InsightWidgetTrainingDay: Codable, Hashable, Sendable {
  public enum Kind: String, Codable, Hashable, Sendable { case plan, rest, done, none }
  public var day: String
  public var start, end: Double
  public var kind: Kind
  public var name: String
  public var routine: String?
  public var sets: [Int]
  public var minutes, volume: Double
  public var next, nextDay: String?
  public var week: InsightWidgetWeek
}

public struct InsightWidgetContainer: Codable, Hashable, Sendable {
  public var id, name: String
  public var oz: Double
  public var icon: String
}

public struct InsightWidgetWaterDay: Codable, Hashable, Sendable {
  public var day: String
  public var start, end, oz: Double
}

public struct InsightWidgetWater: Codable, Hashable, Sendable {
  public var unit: String
  public var goalOz: Double
  public var containers: [InsightWidgetContainer]
  public var days: [InsightWidgetWaterDay]
}

public struct InsightWidgetHill: Codable, Hashable, Sendable {
  public var id: String
  public var sets, done: Int
}

public struct InsightWidgetRun: Codable, Hashable, Sendable {
  public var sessionId: String
  public var hills: [InsightWidgetHill]
}

public struct InsightWidgetSnapshot: Codable, Hashable, Sendable {
  public var v: Int
  public var writtenAt: Double
  /// Nil when signed out.
  public var account: String?
  /// "dark", "light" or "system".
  public var theme: String
  public var dark, light: InsightWidgetColors
  public var words: [String: String]
  public var hideFood: Bool
  public var energyUnit, weightUnit: String
  public var food: [InsightWidgetFoodDay]
  public var training: [InsightWidgetTrainingDay]
  public var water: InsightWidgetWater?
  public var run: InsightWidgetRun?
  /// Taps already in the numbers above.
  public var saved: [String]
}

/// One tap on a Water button. The id is made at the tap, so the app can tell the same tap from a new one.
public struct InsightWidgetPress: Codable, Hashable, Sendable {
  public var id: String
  /// "water" or "undo".
  public var type: String
  public var account: String
  public var at: Double
  public var container, name: String?
  public var oz: Double?
  public var icon: String?
  /// The tap an undo takes back.
  public var target: String?
}

/// The workout under way, as the buttons last left it: the Live Activity's own state, kept where the widgets can read it.
public struct InsightWidgetWorkout: Codable, Hashable, Sendable {
  public var sessionId: String
  public var labels: WorkoutActivityLabels
  public var state: WorkoutActivityAttributes.ContentState
  /// The exercise of each working set logged by a button since the app last wrote this.
  public var logged: [String]
  /// When the app or a button last wrote it.
  public var at: Double

  /// The app counts a workout as left open after this long with no new set (LEFT_OPEN_AFTER_MS in store.ts).
  public static let openFor: Double = 4 * 60 * 60 * 1000
  public var until: Double { at + Self.openFor }

  /// "<exercise>~2|left" names a swapped exercise's side; the hill is the exercise.
  static func exercise(_ entryId: String) -> String {
    String(entryId.split(separator: "|", maxSplits: 1)[0].split(separator: "~", maxSplits: 1)[0])
  }

  /// Applies a button, as the Live Activity does, and returns what the app should save. `seen` is the set the button was
  /// drawn for: a press on a widget that has not caught up with the workout changes nothing.
  public mutating func apply(_ command: WorkoutActivityCommand, seen: InsightWidgetSeen?, now: Double) -> [WorkoutActivityEvent] {
    if let seen, !seen.matches(self) { return [] }
    let set = state.set
    var events = state.apply(command, now: now)
    guard !events.isEmpty else { return [] }
    for i in events.indices { events[i].sessionId = sessionId }
    if command == .log, let set, set.num > 0, set.half != true { logged.append(Self.exercise(set.entryId)) }
    at = now
    return events
  }
}

/// What a workout button was drawn for.
public struct InsightWidgetSeen: Hashable, Sendable {
  public var sessionId: String
  public var entryId: String
  public var index: Int
  public init(sessionId: String, entryId: String, index: Int) {
    self.sessionId = sessionId; self.entryId = entryId; self.index = index
  }
  func matches(_ w: InsightWidgetWorkout) -> Bool {
    guard w.sessionId == sessionId, let set = w.state.set else { return false }
    return set.entryId == entryId && set.index == index
  }
}

/// Everything a widget reads at once.
public struct InsightWidgetWorld: Hashable, Sendable {
  public var snapshot: InsightWidgetSnapshot?
  public var presses: [InsightWidgetPress]
  /// The newest drink tapped on a widget, for its Undo.
  public var last: InsightWidgetPress?
  public var workout: InsightWidgetWorkout?

  public init(snapshot: InsightWidgetSnapshot?, presses: [InsightWidgetPress] = [], last: InsightWidgetPress? = nil, workout: InsightWidgetWorkout? = nil) {
    self.snapshot = snapshot; self.presses = presses; self.last = last; self.workout = workout
  }

  /// How long Undo stays after a drink.
  public static let undoFor: Double = 60_000

  public var account: String? { snapshot?.account }

  public func foodDay(_ now: Double) -> InsightWidgetFoodDay? {
    guard let days = snapshot?.food, let last = days.last else { return nil }
    if let day = days.first(where: { $0.start <= now && now < $0.end }) { return day }
    // Longer ago than the days written: the newest goal, with nothing logged.
    return now >= last.end ? last : days.first
  }

  public func trainingDay(_ now: Double) -> InsightWidgetTrainingDay? {
    snapshot?.training.first { $0.start <= now && now < $0.end }
  }

  /// Ounces drunk today: the app's own total, plus the taps it has not counted yet, each once.
  public func water(_ now: Double) -> Double {
    guard let snapshot, let days = snapshot.water?.days, let first = days.first else { return 0 }
    // The day `now` is on. Past the days written, a day starts empty and holds only its own taps.
    let day = days.first { $0.start <= now && now < $0.end }
    let start: Double, end: Double
    if let day { start = day.start; end = day.end } else {
      let length: Double = 24 * 60 * 60 * 1000
      let n = ((now - first.start) / length).rounded(.down)
      start = first.start + n * length; end = start + length
    }
    var total = day?.oz ?? 0
    let mine = presses.filter { $0.account == snapshot.account }
    let undone = Set(mine.filter { $0.type == "undo" }.compactMap(\.target))
    let saved = Set(snapshot.saved)
    for p in mine {
      if p.type == "water", p.at >= start, p.at < end, !saved.contains(p.id), !undone.contains(p.id) { total += p.oz ?? 0 }
      // An undo of a drink the app has counted, until the app has taken it off.
      if p.type == "undo", !saved.contains(p.id), let target = p.target, saved.contains(target), let oz = p.oz { total -= oz }
    }
    return max(0, total)
  }

  /// The drink Undo would take back now.
  public func undoable(_ now: Double) -> InsightWidgetPress? {
    guard let last, last.account == account, now >= last.at, now < last.at + Self.undoFor else { return nil }
    return last
  }

  /// The workout going now, or nil: none, another account's, or left open.
  public func running(_ now: Double) -> InsightWidgetWorkout? {
    guard account != nil, let w = workout, w.state.phase != .fin, now < w.until else { return nil }
    return w
  }

  /// A hill for each exercise of the running workout, with the sets a button logged since the app last looked.
  public func hills(_ w: InsightWidgetWorkout) -> [InsightWidgetHill] {
    guard let run = snapshot?.run, run.sessionId == w.sessionId, !run.hills.isEmpty else {
      return [InsightWidgetHill(id: "", sets: max(1, w.state.total), done: min(w.state.sets, max(1, w.state.total)))]
    }
    // The snapshot may have caught up with some of the button's sets already: never light more than were logged.
    var hills = run.hills
    var extra = max(0, w.state.sets - hills.reduce(0) { $0 + $1.done })
    for id in w.logged.suffix(extra) {
      if extra > 0, let i = hills.firstIndex(where: { $0.id == id }), hills[i].done < hills[i].sets { hills[i].done += 1; extra -= 1 }
    }
    return hills
  }

  /// When the widgets should draw again by themselves: days turning over, a rest ending, Undo going, a workout left open.
  public func moments(after now: Double) -> [Double] {
    var out: [Double] = []
    out += (snapshot?.food ?? []).map(\.end)
    out += (snapshot?.training ?? []).map(\.end)
    if let last, last.account == account { out.append(last.at + Self.undoFor) }
    if let w = workout {
      out.append(w.until)
      if w.state.phase == .rest, let end = w.state.restEnd { out.append(end) }
    }
    return Array(Set(out.filter { $0 > now })).sorted()
  }
}

/// The widgets' names. iOS keeps a placed widget by its name: never change one.
public enum InsightWidgetKind {
  public static let workout = "InsightWorkout"
  public static let food = "InsightFood"
  public static let water = "InsightWater"
  public static let workoutLock = "InsightWorkoutLock"
  public static let foodLock = "InsightFoodLock"
  public static let waterLock = "InsightWaterLock"
}

/// The storage the app shares with its widgets: the App Group's folder. Files, so that the two processes never write the
/// same one: the app writes the snapshot and the workout, and each tap is a file of its own.
public enum InsightWidgetStore {
  /// group.<the app's bundle id>, for the app and its extensions alike.
  public static let group: String = {
    let id = Bundle.main.bundleIdentifier ?? "com.insightwellness.app"
    return "group." + (id.hasSuffix(".LiveActivity") ? String(id.dropLast(".LiveActivity".count)) : id)
  }()
  /// Posted across processes when a widget leaves a tap.
  public static let pressed = "com.insightwellness.widget.pressed"
  /// Tests and the drawing check use a folder of their own.
  nonisolated(unsafe) public static var folderOverride: URL?
  /// A tap no account has claimed for this long is let go (an account erased, or never signed in to again).
  static let keepFor: Double = 90 * 24 * 60 * 60 * 1000

  private static func folder() -> URL? {
    let base: URL
    if let folderOverride { base = folderOverride }
    else if let group = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) { base = group.appendingPathComponent("widgets", isDirectory: true) }
    else { return nil }
    try? FileManager.default.createDirectory(at: base.appendingPathComponent("taps", isDirectory: true), withIntermediateDirectories: true)
    return base
  }

  private static func read<T: Decodable>(_ type: T.Type, _ name: String) -> T? {
    guard let url = folder()?.appendingPathComponent(name), let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(type, from: data)
  }

  /// Readable once the phone has been unlocked after a restart, so the Lock Screen can draw.
  @discardableResult
  private static func write(_ data: Data, _ name: String) -> Bool {
    guard let url = folder()?.appendingPathComponent(name) else { return false }
    #if os(iOS)
    return (try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    #else
    return (try? data.write(to: url, options: .atomic)) != nil
    #endif
  }

  // MARK: the app's side

  /// Keeps `json` for the widgets, if it is a snapshot they can read.
  public static func write(snapshot json: String) -> Bool {
    let data = Data(json.utf8)
    guard (try? JSONDecoder().decode(InsightWidgetSnapshot.self, from: data)) != nil else { return false }
    return write(data, "snapshot.json")
  }

  public static func write(workout: InsightWidgetWorkout?) {
    if let workout { if let data = try? JSONEncoder().encode(workout) { write(data, "workout.json") } }
    else if let url = folder()?.appendingPathComponent("workout.json") { try? FileManager.default.removeItem(at: url) }
  }

  public static func workout() -> InsightWidgetWorkout? { read(InsightWidgetWorkout.self, "workout.json") }

  /// The taps waiting, oldest first.
  public static func presses(now: Double = Date().timeIntervalSince1970 * 1000) -> [InsightWidgetPress] {
    guard let taps = folder()?.appendingPathComponent("taps", isDirectory: true),
          let files = try? FileManager.default.contentsOfDirectory(at: taps, includingPropertiesForKeys: nil) else { return [] }
    var out: [InsightWidgetPress] = []
    for file in files where file.pathExtension == "json" {
      // A tap that can't be read yet (the phone was not unlocked since it restarted) is kept for later.
      guard let data = try? Data(contentsOf: file), let press = try? JSONDecoder().decode(InsightWidgetPress.self, from: data) else { continue }
      if press.at < now - keepFor { try? FileManager.default.removeItem(at: file); continue }
      out.append(press)
    }
    return out.sorted { $0.at == $1.at ? $0.id < $1.id : $0.at < $1.at }
  }

  /// The app saved these: let them go.
  public static func drop(_ ids: [String]) {
    guard let taps = folder()?.appendingPathComponent("taps", isDirectory: true) else { return }
    for id in ids where !id.contains("/") && !id.contains("..") { try? FileManager.default.removeItem(at: taps.appendingPathComponent("\(id).json")) }
  }

  // MARK: the widgets' side

  /// Everything a widget draws from. The taps are read before the snapshot: the app writes a snapshot that counts a tap
  /// before it lets the tap go, so a tap is always found in one of the two.
  public static func world() -> InsightWidgetWorld {
    let presses = presses()
    return InsightWidgetWorld(snapshot: read(InsightWidgetSnapshot.self, "snapshot.json"), presses: presses, last: read(InsightWidgetPress.self, "last.json"), workout: workout())
  }

  private static func add(_ press: InsightWidgetPress) -> Bool {
    guard let data = try? JSONEncoder().encode(press) else { return false }
    return write(data, "taps/\(press.id).json")
  }

  /// A drink button. `account` is the one the widget showed: a widget still showing another account changes nothing.
  @discardableResult
  public static func drink(_ c: InsightWidgetContainer, account: String, now: Double = Date().timeIntervalSince1970 * 1000) -> Bool {
    guard c.oz > 0, read(InsightWidgetSnapshot.self, "snapshot.json")?.account == account else { return false }
    let press = InsightWidgetPress(id: UUID().uuidString, type: "water", account: account, at: now, container: c.id, name: c.name, oz: c.oz, icon: c.icon)
    guard add(press) else { return false }
    if let data = try? JSONEncoder().encode(press) { write(data, "last.json") }
    return true
  }

  /// Undo, for the drink the widget showed it for. A second press finds nothing left to undo.
  @discardableResult
  public static func undo(_ id: String, now: Double = Date().timeIntervalSince1970 * 1000) -> Bool {
    guard let last = read(InsightWidgetPress.self, "last.json"), last.id == id else { return false }
    guard add(InsightWidgetPress(id: UUID().uuidString, type: "undo", account: last.account, at: now, oz: last.oz, target: last.id)) else { return false }
    if let url = folder()?.appendingPathComponent("last.json") { try? FileManager.default.removeItem(at: url) }
    return true
  }
}
