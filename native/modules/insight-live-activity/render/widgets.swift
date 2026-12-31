import AppKit
import SwiftUI

// The Home Screen and Lock Screen widgets' part of the drawing check: what a tap does to the shared storage, checked
// first, then every state in both looks, small and medium, dark, light and tinted, at true point size.

/// The widgets' buttons, drawn without App Intents.
struct InsightWidgetButton<Label: View>: View {
  let action: InsightAction
  @ViewBuilder let label: () -> Label
  var body: some View { Button(action: {}) { label() }.buttonStyle(.plain) }
}

enum WidgetSample {
  static let dark = InsightWidgetColors(top: "#1D1E1F", bottom: "#131314", flat: "#171718", field: "#2B2C2D", track: "#3E3F41", dim: "#6D6E6F", text: "#F3F3F4", muted: "#ACADAF",
    training: "#F38F81", food: "#F6C454", water: "#49C5F5", sleep: "#898CEC", success: "#7FD492", on: "#111111")
  static let light = InsightWidgetColors(top: "#FEFEFF", bottom: "#F1F1F2", flat: "#FEFEFF", field: "#ECECED", track: "#C8C9CB", dim: "#9A9B9D", text: "#19191A", muted: "#5F6063",
    training: "#8D3536", food: "#9B5604", water: "#056F94", sleep: "#383686", success: "#21763C", on: "#FFFFFF")
  /// As widgetWords() in snapshot.ts gives them (tests/phone-widgets.test.ts keeps the two the same).
  static let words: [String: String] = [
    "today": "Today", "workout": "Workout", "food": "Food", "water": "Water", "rest": "Rest", "restDone": "Rest done", "done": "Done", "workoutDone": "Workout done",
    "start": "Start", "exercises": "{n} exercises", "exercise": "1 exercise", "aboutMin": "{what}, about {m} min", "min": "{what}, {m} min", "ofWeek": "{n} of {of} this week",
    "ofSets": "{n} of {of} sets", "of": "{n} of {of}", "setsMin": "{n} sets, {m} min", "lifted": "{v} {unit} lifted", "restDay": "Rest day", "nextUp": "Next: {name}", "nextUpOn": "Next: {name}, {day}",
    "noPlan": "Pick a workout", "noPlanHint": "Tap to open Training", "setOf": "Set {n} of {of}", "warmup": "Warm-up", "nextSet": "Next: set {n} of {of}", "allLogged": "All sets logged",
    "allLoggedHint": "Tap to finish in Insight", "more": "Next set is in Insight", "addRest": "+15s", "skip": "Skip", "log": "Log set",
    "lessWeight": "Less weight", "moreWeight": "More weight", "fewerReps": "Fewer reps", "moreReps": "More reps", "reps": "reps",
    "left": "{unit} left", "over": "{unit} over", "forToday": "{unit} for today", "ofGoal": "of {goal} {unit}", "goalReached": "Goal reached", "nothing": "Nothing logged yet",
    "proteinLeft": "{n} g protein left", "proteinHad": "{n} g protein", "protein": "Protein", "carbs": "Carbs", "fat": "Fat",
    "logFood": "Log food", "logShort": "Log", "barcode": "Scan a barcode", "goal": "Goal {goal} {unit}", "tapToAdd": "Tap to add a drink", "added": "{size} added", "undo": "Undo",
    "signInWorkout": "Sign in to see your workouts", "signInFood": "Sign in to see your food", "signInWater": "Sign in to log your water", "openInsight": "Tap to open Insight", "hidden": "Numbers are hidden",
  ]
  static let hour: Double = 3_600_000
  static let glass = InsightWidgetContainer(id: "glass", name: "Glass", oz: 8, icon: "glass")

  static func food(_ now: Double, eaten: Double?, logged: Bool = true, marks: [Double] = [], p: Double, c: Double, f: Double, goal: Double = 2200) -> [InsightWidgetFoodDay] {
    let day = InsightWidgetFoodDay(day: "a", start: now - 14 * hour, end: now + 10 * hour, goal: goal, logged: logged, eaten: eaten, marks: marks,
      protein: .init(eaten: p, goal: 165), carbs: .init(eaten: c, goal: 240), fat: .init(eaten: f, goal: 70))
    var next = day
    next.start = day.end; next.end = day.end + 24 * hour; next.logged = false; next.eaten = 0; next.marks = []
    next.protein.eaten = 0; next.carbs.eaten = 0; next.fat.eaten = 0
    return [day, next]
  }
  static func training(_ now: Double, _ kind: InsightWidgetTrainingDay.Kind, name: String, sets: [Int], minutes: Double, count: Int = 4, volume: Double = 0, next: String? = nil, nextDay: String? = nil) -> InsightWidgetTrainingDay {
    InsightWidgetTrainingDay(day: "a", start: now - 18 * hour, end: now + 6 * hour, kind: kind, name: name, routine: kind == .plan ? "40000000-0000-4000-8000-000000000001" : nil, sets: sets, minutes: minutes, volume: volume,
      next: next, nextDay: nextDay, week: InsightWidgetWeek(letters: ["M", "T", "W", "T", "F", "S", "S"], done: [true, false, true, true, false, true, count > 4], today: 6, count: count, goal: 5))
  }
  static func snapshot(_ now: Double, account: String? = "me") -> InsightWidgetSnapshot {
    InsightWidgetSnapshot(v: 1, writtenAt: now, account: account, theme: "system", dark: dark, light: light, words: words, hideFood: false, energyUnit: "kcal", weightUnit: "lb",
      food: account == nil ? [] : food(now, eaten: 1364, marks: [0.19, 0.47, 0.62], p: 92, c: 148, f: 44),
      training: account == nil ? [] : [training(now, .plan, name: "Push day B", sets: [4, 4, 3, 3, 3, 2], minutes: 50)],
      water: account == nil ? nil : InsightWidgetWater(unit: "oz", goalOz: 100,
        containers: [glass, .init(id: "bottle", name: "Bottle", oz: 16.9, icon: "bottle"), .init(id: "tumbler", name: "Tumbler", oz: 24, icon: "tumbler")],
        days: [.init(day: "a", start: now - 14 * hour, end: now + 10 * hour, oz: 57), .init(day: "b", start: now + 10 * hour, end: now + 34 * hour, oz: 0)]),
      run: nil, saved: [])
  }
  /// Legs A with 8 of 18 sets logged, the third exercise under way.
  static func workout(_ now: Double) -> (InsightWidgetWorkout, InsightWidgetRun) {
    func set(_ num: Int, _ entry: String = "lunge") -> WorkoutActivitySet {
      WorkoutActivitySet(entryId: entry, index: num - 1, name: "Walking lunge", short: "Lunge", num: num, of: 3, weight: 50, reps: 10, unit: "lb", rest: 90)
    }
    let state = WorkoutState(title: "Legs A", startedAt: now - 1_450_000, phase: .lift, set: set(2), plan: [set(3), set(1, "curl")], more: true, restEnd: nil, restLength: 0, sets: 8, total: 18, volume: 9000,
      unit: "lb", finishedAt: nil, colors: colors, alert: nil)
    return (InsightWidgetWorkout(sessionId: "s1", labels: labels, state: state, logged: [], at: now - 60_000),
            InsightWidgetRun(sessionId: "s1", hills: [.init(id: "squat", sets: 4, done: 4), .init(id: "press", sets: 3, done: 3), .init(id: "lunge", sets: 3, done: 1), .init(id: "curl", sets: 3, done: 0), .init(id: "ext", sets: 3, done: 0), .init(id: "calf", sets: 2, done: 0)]))
  }
}

// MARK: what a tap does

func checkWidgetTaps() {
  let folder = FileManager.default.temporaryDirectory.appendingPathComponent("insight-widget-check-\(UUID().uuidString)", isDirectory: true)
  InsightWidgetStore.folderOverride = folder
  defer { InsightWidgetStore.folderOverride = nil; try? FileManager.default.removeItem(at: folder) }
  let now = Date().timeIntervalSince1970 * 1000, glass = WidgetSample.glass
  /// The app's water log: a tap's id, and its ounces. Saving the same id twice changes nothing (savePresses in presses.ts).
  var app: [String: Double] = [:], gone = Set<String>()
  func save(_ presses: [InsightWidgetPress]) {
    for p in presses where p.type == "undo" { if let t = p.target { app[t] = nil; gone.insert(t) } }
    for p in presses where p.type == "water" && !gone.contains(p.id) { app[p.id] = p.oz }
  }
  var saved: [String] = []
  func write() {
    var s = WidgetSample.snapshot(now)
    s.water!.days[0].oz = app.values.reduce(0, +)
    s.saved = saved
    check(InsightWidgetStore.write(snapshot: String(data: try! JSONEncoder().encode(s), encoding: .utf8)!), "the snapshot is kept")
  }
  func shown() -> Double { InsightWidgetStore.world().water(now) }

  check(!InsightWidgetStore.drink(glass, account: "me"), "no snapshot, no tap")
  write()
  check(shown() == 0, "starts empty")
  check(InsightWidgetStore.drink(glass, account: "me", now: now), "a tap is kept")
  check(shown() == 8, "a tap shows at once with the app closed, \(shown())")
  check(!InsightWidgetStore.drink(glass, account: "someone else", now: now), "a widget still showing another account adds nothing")
  check(shown() == 8, "and nothing changed")

  // The app takes it in, one step at a time; the widget may draw between any two steps.
  let waiting = InsightWidgetStore.presses()
  save(waiting)
  check(shown() == 8, "saved, snapshot not written yet: still 8, \(shown())")
  saved += waiting.map(\.id); write()
  check(InsightWidgetStore.presses().count == 1 && shown() == 8, "in the snapshot and still waiting: 8, not 16, \(shown())")
  save(InsightWidgetStore.presses())
  check(app.values.reduce(0, +) == 8, "the same tap taken in again is one drink")
  InsightWidgetStore.drop(waiting.map(\.id))
  check(InsightWidgetStore.presses().isEmpty && shown() == 8, "let go: 8")

  // Undo, of a drink the app has and of one still waiting.
  let last = InsightWidgetStore.world().undoable(now + 1000)
  check(last?.id == waiting[0].id, "Undo is for the last drink")
  check(InsightWidgetStore.world().undoable(now + InsightWidgetWorld.undoFor) == nil, "and goes after a minute")
  check(InsightWidgetStore.undo(last!.id, now: now + 1000) && shown() == 0, "undone at once, \(shown())")
  check(!InsightWidgetStore.undo(last!.id, now: now + 1000), "a second press on Undo does nothing")
  save(InsightWidgetStore.presses()); saved += InsightWidgetStore.presses().map(\.id); write()
  check(shown() == 0, "undone in the app too, \(shown())")
  InsightWidgetStore.drop(InsightWidgetStore.presses().map(\.id))
  InsightWidgetStore.drink(glass, account: "me", now: now)
  InsightWidgetStore.undo(InsightWidgetStore.world().last!.id, now: now + 1)
  check(shown() == 0, "a waiting drink undone")
  save(InsightWidgetStore.presses()); saved += InsightWidgetStore.presses().map(\.id); write(); InsightWidgetStore.drop(InsightWidgetStore.presses().map(\.id))
  check(app.isEmpty && shown() == 0, "and never counted")

  // Both at once: taps from many threads while the app keeps taking them in, some of its goodbyes lost.
  let taps = 200, group = DispatchGroup(), lock = NSLock()
  var finished = false
  DispatchQueue.global().async(group: group) {
    DispatchQueue.concurrentPerform(iterations: taps) { _ in _ = InsightWidgetStore.drink(glass, account: "me", now: now) }
    lock.lock(); finished = true; lock.unlock()
  }
  var round = 0
  while true {
    lock.lock(); let over = finished; lock.unlock()
    let batch = InsightWidgetStore.presses()
    save(batch)
    saved += batch.map(\.id).filter { !saved.contains($0) }; write()
    let total = app.values.reduce(0, +)
    check(shown() >= total, "a widget never shows less than the app has, \(shown()) \(total)")
    round += 1
    if round % 3 != 0 { InsightWidgetStore.drop(batch.map(\.id)) }
    if over && InsightWidgetStore.presses().isEmpty { break }
  }
  group.wait()
  check(app.count == taps && app.values.reduce(0, +) == Double(taps * 8), "\(taps) taps are \(taps) drinks, \(app.count)")
  check(shown() == Double(taps * 8), "and the widget agrees, \(shown())")

  // Days turning over by themselves.
  let world = InsightWidgetStore.world(), hour = WidgetSample.hour
  check(world.water(now + 11 * hour) == 0 && world.foodDay(now + 11 * hour)?.logged == false, "a new day starts empty with the app closed")
  check(world.water(now + 100 * hour) == 0 && world.trainingDay(now + 100 * hour) == nil, "and so does one past the days written")
  check(world.moments(after: now).contains(now + 10 * hour), "the widget draws again when the day turns")

  // A set logged from the widget.
  var (w, run) = WidgetSample.workout(now)
  let seen = InsightWidgetSeen(sessionId: "s1", entryId: "lunge", index: 1)
  let first = w.apply(.log, seen: seen, now: now)
  check(first.count == 1 && first[0].sessionId == "s1" && w.state.sets == 9 && w.state.phase == .rest, "the check logs the set and starts its rest")
  check(w.apply(.log, seen: seen, now: now + 50).isEmpty && w.state.sets == 9, "a double tap logs one set")
  check(w.apply(.skip, seen: InsightWidgetSeen(sessionId: "s1", entryId: "lunge", index: 2), now: now + 60).count == 1, "Skip, drawn for the next set")
  check(w.apply(.log, seen: seen, now: now + 70).isEmpty && w.state.sets == 9, "a widget a set behind logs nothing")
  check(w.apply(.log, seen: InsightWidgetSeen(sessionId: "other", entryId: "lunge", index: 2), now: now + 80).isEmpty, "nor does one showing another workout")
  var snapshot = WidgetSample.snapshot(now)
  snapshot.run = run
  check(InsightWidgetWorld(snapshot: snapshot, workout: w).hills(w)[2].done == 2, "the hill climbs a set")
  run.hills[2].done = 2; snapshot.run = run
  check(InsightWidgetWorld(snapshot: snapshot, workout: w).hills(w)[2].done == 2, "and only one once the app has caught up")
  check(InsightWidgetWorld(snapshot: snapshot, workout: w).running(now + InsightWidgetWorkout.openFor + 1000) == nil, "a workout left open stops showing")
  snapshot.account = nil
  check(InsightWidgetWorld(snapshot: snapshot, workout: w).running(now) == nil, "signed out, no workout")
  InsightWidgetStore.write(workout: w)
  check(InsightWidgetStore.workout() == w, "the workout is kept as it was")
  InsightWidgetStore.write(workout: nil)
  check(InsightWidgetStore.workout() == nil, "and forgotten")
  print("Widget tap checks passed")
}

// MARK: every state

typealias WidgetState = (id: String, title: String, world: InsightWidgetWorld)

func widgetStates(_ now: Double) -> [(String, [WidgetState])] {
  let base = WidgetSample.snapshot(now), out = InsightWidgetWorld(snapshot: WidgetSample.snapshot(now, account: nil))
  func world(_ change: (inout InsightWidgetSnapshot) -> Void) -> InsightWidgetWorld { var s = base; change(&s); return InsightWidgetWorld(snapshot: s) }
  let (lift, run) = WidgetSample.workout(now)
  var rest = lift, over = lift, all = lift
  _ = rest.apply(.log, seen: nil, now: now - 18_000)
  _ = over.apply(.log, seen: nil, now: now - 95_000)
  all.state.phase = .all; all.state.set = nil; all.state.plan = []; all.state.more = false; all.state.sets = 18
  func going(_ w: InsightWidgetWorkout) -> InsightWidgetWorld { var s = base; s.run = run; if w.state.phase == .all { s.run!.hills = run.hills.map { .init(id: $0.id, sets: $0.sets, done: $0.sets) } }; return InsightWidgetWorld(snapshot: s, workout: w) }
  let tap = InsightWidgetPress(id: "t", type: "water", account: "me", at: now - 5000, container: "glass", name: "Glass", oz: 8, icon: "glass")
  return [
    ("Workout", [
      ("ready", "Before you start", InsightWidgetWorld(snapshot: base)), ("run", "Workout running", going(lift)), ("rest", "Resting", going(rest)), ("restdone", "Rest over", going(over)), ("all", "Every set logged", going(all)),
      ("done", "Finished", world { $0.training = [WidgetSample.training(now, .done, name: "Legs A", sets: [4, 3, 3, 3, 3, 2], minutes: 52, count: 5, volume: 17850)] }),
      ("restday", "Rest day", world { $0.training = [WidgetSample.training(now, .rest, name: "", sets: [], minutes: 0, next: "Pull A", nextDay: "Tuesday")] }),
      ("none", "No plan yet", world { $0.training = [WidgetSample.training(now, .none, name: "", sets: [], minutes: 0, count: 1)] }), ("out", "Signed out", out),
    ]),
    ("Food", [
      ("empty", "Nothing logged yet", world { $0.food = WidgetSample.food(now, eaten: 0, logged: false, p: 0, c: 0, f: 0) }), ("go", "Partway through the day", InsightWidgetWorld(snapshot: base)),
      ("goal", "Goal reached", world { $0.food = WidgetSample.food(now, eaten: 2214, marks: [0.18, 0.45, 0.6, 0.93], p: 168, c: 236, f: 69) }),
      ("unknown", "Food with no calories given", world { $0.food = WidgetSample.food(now, eaten: nil, p: 20, c: 10, f: 5) }),
      ("hidden", "Numbers hidden", world { $0.hideFood = true }), ("out", "Signed out", out),
    ]),
    ("Water", [
      ("empty", "Nothing logged yet", world { $0.water!.days[0].oz = 0 }), ("go", "Partway through the day", InsightWidgetWorld(snapshot: base)),
      ("added", "Just after a tap", InsightWidgetWorld(snapshot: base, presses: [tap], last: tap)), ("goal", "Goal reached", world { $0.water!.days[0].oz = 104 }), ("out", "Signed out", out),
    ]),
    ("Long and metric", [
      ("w-long", "Long names", world { $0.training = [WidgetSample.training(now, .plan, name: "Upper body strength and conditioning", sets: [4, 4, 3, 3, 3, 2, 3, 3, 2], minutes: 75)] }),
      ("w-longrun", "Long exercise, kg", { var w = lift; w.state.set!.name = "Barbell Romanian deadlift · Right leg"; w.state.set!.weight = 147.5; w.state.set!.unit = "kg"; w.state.set!.reps = 12; return going(w) }()),
      ("f-kj", "Kilojoules", world { $0.energyUnit = "kJ"; $0.food = WidgetSample.food(now, eaten: 1207, marks: [0.07, 0.1], p: 20, c: 30, f: 9, goal: 11205) }),
      ("h-ml", "Millilitres", world { $0.water!.unit = "ml" }),
    ]),
  ]
}

enum WidgetMode: String, CaseIterable { case dark, light, tinted }

@MainActor func widgetFace(_ kind: String, _ world: InsightWidgetWorld, _ look: InsightLook, _ size: CGSize, _ mode: WidgetMode, _ now: Date) -> some View {
  let scene = InsightScene(world: world, look: look, size: size, now: now, dark: mode != .light, tinted: mode == .tinted, hideLocked: false)
  let shape = RoundedRectangle(cornerRadius: 24 * size.height / 158, style: .continuous)
  return Group {
    switch kind {
    case "Food": InsightFoodWidget(scene: scene)
    case "Water": InsightWaterWidget(scene: scene)
    default: InsightWorkoutWidget(scene: scene)
    }
  }
  // iOS takes the background away on a tinted Home Screen and shows the wallpaper through dark glass.
  .background { if mode == .tinted { Color(red: 0.10, green: 0.09, blue: 0.13) } else { InsightBackground(scene: scene) } }
  .clipShape(shape)
  .overlay { shape.strokeBorder(mode == .light ? Color.black.opacity(0.07) : Color.white.opacity(0.08), lineWidth: 0.5) }
  .colorMultiply(mode == .tinted ? Color(red: 0.88, green: 0.82, blue: 0.97) : .white)
}

@MainActor func renderWidgets() {
  let now = Date(), states = widgetStates(now.timeIntervalSince1970 * 1000)
  let small = CGSize(width: 158, height: 158), medium = CGSize(width: 338, height: 158)
  func kind(_ group: String, _ id: String) -> String { group != "Long and metric" ? group : id.hasPrefix("f") ? "Food" : id.hasPrefix("h") ? "Water" : "Workout" }
  for look in InsightLook.allCases {
    for mode in WidgetMode.allCases {
      // One sheet a look and mode: every state, small and medium.
      let sheet = HStack(alignment: .top, spacing: 40) {
        ForEach(states.indices, id: \.self) { g in
          VStack(alignment: .leading, spacing: 8) {
            Text(states[g].0).font(WorkoutFont.heavy(24)).foregroundStyle(.white)
            ForEach(states[g].1.indices, id: \.self) { i in
              let st = states[g].1[i], k = kind(states[g].0, st.id)
              Text(st.title).font(WorkoutFont.semibold(13)).foregroundStyle(.white.opacity(0.7)).padding(.top, 6)
              HStack(spacing: 16) { widgetFace(k, st.world, look, small, mode, now); widgetFace(k, st.world, look, medium, mode, now) }
            }
          }
        }
      }
      .padding(32).background(Color(red: 0.2, green: 0.19, blue: 0.24))
      save(sheet, "widgets-\(look.rawValue)-\(mode.rawValue)", scale: 2)
    }
    // Each one alone, for the mockup and the pictures.
    for (group, list) in states where group != "Long and metric" {
      for st in list { for (n, size) in [("small", small), ("medium", medium)] { save(widgetFace(group, st.world, look, size, .dark, now), "widget-\(look.rawValue)-\(group.lowercased())-\(st.id)-\(n)") } }
    }
    // The smallest and the largest iPhone.
    for (name, s, m) in [("se", CGSize(width: 148, height: 148), CGSize(width: 321, height: 148)), ("max", CGSize(width: 170, height: 170), CGSize(width: 364, height: 170))] {
      let row = VStack(spacing: 16) {
        ForEach(states.prefix(3).indices, id: \.self) { g in HStack(spacing: 16) { widgetFace(states[g].0, states[g].1[1].world, look, s, .dark, now); widgetFace(states[g].0, states[g].1[1].world, look, m, .dark, now) } }
      }
      save(row.padding(20).background(Color(red: 0.2, green: 0.19, blue: 0.24)), "widgets-\(look.rawValue)-size-\(name)", scale: 2)
    }
  }
  let lock = HStack(spacing: 16) {
    InsightLockRing(share: 0.62, icon: .meal, number: nil).frame(width: 72, height: 72).background(Circle().fill(.white.opacity(0.14)))
    InsightLockRing(share: 0.57, icon: .drop, number: nil).frame(width: 72, height: 72).background(Circle().fill(.white.opacity(0.14)))
    InsightLockWorkout(title: "Today", name: "Push day B", sets: [4, 4, 3, 3, 3, 2], share: 0).frame(width: 160, height: 72)
    InsightLockRing(share: 0.62, icon: .meal, number: "836").frame(width: 72, height: 72).background(Circle().fill(.white.opacity(0.14)))
    InsightLockRing(share: 0.57, icon: .drop, number: "57").frame(width: 72, height: 72).background(Circle().fill(.white.opacity(0.14)))
    InsightLockWorkout(title: "Workout", name: "Legs A", sets: [4, 3, 3, 3, 3, 2], share: 0.44).frame(width: 160, height: 72)
  }
  save(lock.padding(24).background(wallpaper), "widgets-lock")
}
