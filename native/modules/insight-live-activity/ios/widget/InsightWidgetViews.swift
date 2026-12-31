import SwiftUI

// The Workout, Food and Water widgets in the two looks Will picked on Dec 31, 2026: Landscape (the picture fills up as
// the day does) and Ridge rule (the Live Activity's sibling). Placed as the approved mockup places them, on a widget
// 158 points tall (insight-widgets/), and scaled to each iPhone's size. Plain SwiftUI over InsightWidgetWorld, so the
// same views draw in the widget and in the drawing check (render/). Buttons go through InsightWidgetButton.

enum InsightLook: String, CaseIterable, Sendable { case landscape, ridgeRule }

/// What a control on a widget does.
enum InsightAction: Hashable {
  case drink(InsightWidgetContainer, account: String)
  case undo(String)
  case workout(WorkoutActivityCommand, InsightWidgetSeen)
  case open(URL)
}

enum InsightLink {
  static let workout = URL(string: "insight://workout/start")!
  static let food = URL(string: "insight://food/log")!
  static let barcode = URL(string: "insight://food/barcode")!
  static let water = URL(string: "insight://food/water")!
  /// Starts today's workout. Any other tap only opens Training, or the workout that is going.
  static func start(_ routine: String?) -> URL { routine.flatMap { URL(string: "insight://workout/start?routine=\($0)") } ?? workout }
}

/// One widget at one moment: what it shows, how large, and in which colours.
struct InsightScene {
  let world: InsightWidgetWorld
  let look: InsightLook
  /// The widget's real size.
  let size: CGSize
  let now: Date
  let dark: Bool
  var tinted = false
  /// Numbers are covered while the phone is locked.
  var hideLocked = true

  var ms: Double { now.timeIntervalSince1970 * 1000 }
  var u: CGFloat { size.height / 158 }
  /// Width on the 158-tall drawing.
  var w: CGFloat { size.width / u }
  var medium: Bool { w > 240 }
  var p: InsightPalette { InsightPalette(c: colors, dark: isDark, tinted: tinted) }
  private var isDark: Bool { switch world.snapshot?.theme { case "light": false; case "system": dark; default: true } }
  private var colors: InsightWidgetColors {
    guard let s = world.snapshot else { return .fallback }
    return isDark ? s.dark : s.light
  }
  func word(_ key: String, _ values: [String: String] = [:]) -> String { WorkoutActivityMath.fill(world.snapshot?.words[key] ?? Self.english[key] ?? "", values) }
  /// Before Insight was opened once after an update that brought the widgets, there is no snapshot to take words from.
  private static let english = ["openInsight": "Tap to open Insight", "signInWorkout": "Open Insight to see your workouts", "signInFood": "Open Insight to see your food", "signInWater": "Open Insight to log your water"]
}

extension InsightWidgetColors {
  static let fallback = InsightWidgetColors(top: "#1D1E1F", bottom: "#131314", flat: "#171718", field: "#2B2C2D", track: "#3E3F41", dim: "#6D6E6F", text: "#F3F3F4", muted: "#ACADAF",
    training: "#F38F81", food: "#F6C454", water: "#49C5F5", sleep: "#898CEC", success: "#7FD492", on: "#111111")
}

// MARK: pieces

private enum Face {
  case semibold, bold, heavy
  func font(_ size: CGFloat) -> Font { switch self { case .semibold: WorkoutFont.semibold(size); case .bold: WorkoutFont.bold(size); case .heavy: WorkoutFont.heavy(size) } }
}
private enum Edge { case left, middle, right }

private extension InsightScene {
  /// A line of text by its baseline, as the mockup places it. It shrinks a little, then ends in "…", to stay in `width`.
  func text(_ s: Text, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ face: Face, _ color: Color, width: CGFloat, edge: Edge = .left, track: CGFloat = 0, shrink: CGFloat = 0.8) -> some View {
    s.font(face.font(size * u)).tracking(track * u).foregroundStyle(color).lineLimit(1).minimumScaleFactor(shrink)
      .frame(width: width * u, height: size * 1.26 * u, alignment: edge == .left ? .leading : edge == .right ? .trailing : .center)
      .offset(x: (edge == .left ? x : edge == .right ? x - width : x - width / 2) * u, y: (y - 1.038 * size) * u)
  }
  func text(_ s: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ face: Face, _ color: Color, width: CGFloat, edge: Edge = .left, track: CGFloat = 0, shrink: CGFloat = 0.8) -> some View {
    text(Text(s), x, y, size, face, color, width: width, edge: edge, track: track, shrink: shrink)
  }

  /// The top line: a dot in the widget's colour, what it is, and one more thing at the right.
  @ViewBuilder func head(_ color: String, _ label: String, right: String = "", muted: Color? = nil, rightWidth: CGFloat = 150) -> some View {
    let side = right.isEmpty ? 0 : rightWidth
    Circle().fill(p.solid(color)).frame(width: 9 * u, height: 9 * u).offset(x: 16 * u, y: 17 * u)
    text(label, 31, 26, 13, .semibold, muted ?? p.muted, width: w - 47 - side)
    if !right.isEmpty { text(right, w - 16, 26, 13, .semibold, muted ?? p.muted, width: side, edge: .right) }
  }

  func box(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> CGRect { CGRect(x: x, y: y, width: width, height: height) }

  /// A button whose whole face takes the tap.
  func button<V: View>(_ action: InsightAction, _ r: CGRect, radius: CGFloat = 17, fill: Color, label: String, @ViewBuilder content: () -> V) -> some View {
    let face = content()
    return InsightWidgetButton(action: action) {
      face
        .frame(width: r.width * u, height: r.height * u)
        .background(RoundedRectangle(cornerRadius: min(radius, r.height / 2) * u, style: .continuous).fill(fill))
        .contentShape(Rectangle())
    }
    .accessibilityLabel(label)
    .offset(x: r.minX * u, y: r.minY * u)
  }
  func caption(_ icon: InsightIcon?, _ s: String, _ size: CGFloat, _ color: Color, iconColor: Color? = nil, gap: CGFloat = 5) -> some View {
    HStack(spacing: gap * u) {
      if let icon { InsightIconView(icon: icon, size: 18 * u, color: iconColor ?? color, width: 2.2) }
      Text(s).font(WorkoutFont.bold(size * u)).foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.7)
    }
    .padding(.horizontal, 6 * u)
  }

  /// The check that logs a set.
  func check(_ action: InsightAction, _ r: CGRect, ready: Bool) -> some View {
    button(action, r, radius: 18, fill: p.fill(ready ? p.c.success : p.c.training), label: word("log")) {
      InsightIconView(icon: .check, size: 26 * u, color: p.on, width: 3)
    }
  }
  /// Workout done: a check in a green disc.
  func tick(_ cx: CGFloat, _ cy: CGFloat, _ r: CGFloat) -> some View {
    ZStack { Circle().fill(p.fill(p.c.success)); InsightIconView(icon: .check, size: r * 1.2 * u, color: p.on, width: 3) }
      .frame(width: 2 * r * u, height: 2 * r * u).offset(x: (cx - r) * u, y: (cy - r) * u).accessibilityHidden(true)
  }

  @ViewBuilder func bar(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ share: Double, _ color: String, track: Color) -> some View {
    Capsule().fill(track).frame(width: width * u, height: 4 * u).offset(x: x * u, y: y * u)
    if share > 0 { Capsule().fill(p.solid(color)).frame(width: max(4, width * CGFloat(min(1, share))) * u, height: 4 * u).offset(x: x * u, y: y * u) }
  }

  /// The week: a letter and a dot for each day, filled when trained.
  func week(_ week: InsightWidgetWeek, _ x: CGFloat, _ y: CGFloat, _ width: CGFloat) -> some View {
    let step = width / CGFloat(max(1, week.letters.count))
    return ForEach(week.letters.indices, id: \.self) { i in
      let cx = x + step * (CGFloat(i) + 0.5), on = i < week.done.count && week.done[i], today = i == week.today
      text(week.letters[i], cx, y, 10.5, .semibold, today ? p.text : p.muted, width: step, edge: .middle)
      Group {
        if on { Circle().fill(p.solid(p.c.training)).frame(width: 10 * u, height: 10 * u) }
        else { Circle().strokeBorder(today ? p.text : p.dim, lineWidth: 1.4 * u).frame(width: 10 * u, height: 10 * u) }
      }
      .offset(x: (cx - 5) * u, y: (y + 7) * u)
    }
    .accessibilityHidden(true)
  }

  func grouped(_ v: Double) -> String { WorkoutActivityMath.grouped(v) }

  @ViewBuilder func signedOut(_ key: String) -> some View {
    InsightMark(p: p, size: 32 * u).offset(x: 16 * u, y: 16 * u)
    Text(word(key)).font(WorkoutFont.bold(15 * u)).lineSpacing(0).foregroundStyle(p.text).lineLimit(2).minimumScaleFactor(0.8)
      .frame(width: 126 * u, height: 40 * u, alignment: .topLeading).offset(x: 16 * u, y: 57 * u)
    text(word("openInsight"), 16, 113, 12.5, .semibold, p.muted, width: w - 32)
  }
}

/// A widget's face: its background and its contents, from the top left.
struct InsightCard<Content: View>: View {
  let scene: InsightScene
  @ViewBuilder let content: () -> Content
  var body: some View {
    ZStack(alignment: .topLeading) { content() }
      .frame(width: scene.size.width, height: scene.size.height, alignment: .topLeading)
      .clipped()
  }
}
/// Behind a widget. iOS takes it away on a tinted Home Screen and in StandBy.
struct InsightBackground: View {
  let scene: InsightScene
  var body: some View {
    if scene.look == .landscape { LinearGradient(colors: [scene.p.top, scene.p.bottom], startPoint: .top, endPoint: .bottom) } else { scene.p.flat }
  }
}

// MARK: workout

struct InsightWorkoutWidget: View {
  let scene: InsightScene

  /// Where a tap anywhere but on a button goes. The small widget has no buttons of its own, so its play sign starts the workout.
  static func link(_ s: InsightScene) -> URL {
    if s.world.account == nil || s.world.running(s.ms) != nil || s.medium { return InsightLink.workout }
    if let day = s.world.trainingDay(s.ms), day.kind == .plan { return InsightLink.start(day.routine) }
    return InsightLink.workout
  }

  var body: some View {
    let s = scene
    InsightCard(scene: s) {
      if s.world.account == nil {
        if s.look == .landscape { still(s, [3, 4, 3], height: 30, base: 162) }
        s.signedOut("signInWorkout")
      } else if let w = s.world.running(s.ms) {
        running(s, w)
      } else if let day = s.world.trainingDay(s.ms) {
        switch day.kind {
        case .plan: ready(s, day)
        case .rest: rest(s, day)
        case .done: done(s, day)
        case .none: open(s, day)
        }
      } else {
        open(s, nil)
      }
    }
  }

  private func x0(_ s: InsightScene) -> CGFloat { s.medium ? 10 : 4 }
  private func hills(_ s: InsightScene, _ hills: [InsightHills.Hill], to x1: CGFloat? = nil, height: CGFloat, base: CGFloat = 160, current: Int = -1) -> some View {
    InsightHills(hills: hills, x0: x0(s), x1: x1 ?? s.w - x0(s), base: base, height: height, current: current, p: s.p, u: s.u)
  }
  /// Hills with nothing lit.
  private func still(_ s: InsightScene, _ sets: [Int], to x1: CGFloat? = nil, height: CGFloat, base: CGFloat = 160) -> some View {
    hills(s, (sets.isEmpty ? [3, 4, 3] : sets).map { .init(sets: $0, done: 0) }, to: x1, height: height, base: base)
  }
  private func weekLine(_ s: InsightScene, _ day: InsightWidgetTrainingDay) -> String { s.word("ofWeek", ["n": String(day.week.count), "of": String(day.week.goal)]) }

  /// Today's workout, not started.
  @ViewBuilder private func ready(_ s: InsightScene, _ day: InsightWidgetTrainingDay) -> some View {
    let M = s.medium, tr = s.p.c.training, n = day.sets.count
    let what = n == 1 ? s.word("exercise") : s.word("exercises", ["n": String(n)])
    let line = n == 0 ? "" : s.word(M ? "aboutMin" : "min", ["what": what, "m": String(Int(day.minutes))])
    if s.look == .landscape {
      still(s, day.sets, to: M ? s.w - 116 : nil, height: M ? 50 : 46)
      s.head(tr, s.word("today"), right: M ? weekLine(s, day) : "")
      s.text(day.name, 16, M ? 56 : 64, M ? 23 : 20, .heavy, s.p.text, width: M ? s.w - 158 : 126, track: -0.4)
      s.text(line, 16, M ? 76 : 83, M ? 14 : 13, .semibold, s.p.muted, width: M ? s.w - 158 : 126)
      if M { s.week(day.week, s.w - 128, 50, 116); start(s, day, s.box(s.w - 104, 102, 88, 42)) }
      else {
        ZStack { Circle().fill(s.p.fill(tr)); InsightIconView(icon: .play, size: 17 * s.u, color: s.p.on).offset(x: 0.6 * s.u) }
          .frame(width: 32 * s.u, height: 32 * s.u).offset(x: (s.w - 47) * s.u, y: 15 * s.u).accessibilityHidden(true)
      }
    } else {
      InsightRule(width: s.w, share: 0, p: s.p, u: s.u)
      s.head(tr, s.word("today"), right: M ? weekLine(s, day) : "")
      s.text(day.name, 16, 70, M ? 20 : 19, .bold, s.p.text, width: s.w - 32, track: -0.3)
      s.text(line, 16, 89, 13, .semibold, s.p.muted, width: s.w - 32)
      if M { s.week(day.week, 8, 117, 190); start(s, day, s.box(s.w - 112, 100, 96, 42)) }
      else {
        s.caption(.play, s.word("start"), 14.5, s.p.on).frame(width: 126 * s.u, height: 38 * s.u)
          .background(RoundedRectangle(cornerRadius: 16 * s.u, style: .continuous).fill(s.p.fill(tr))).offset(x: 16 * s.u, y: 104 * s.u)
      }
    }
  }
  private func start(_ s: InsightScene, _ day: InsightWidgetTrainingDay, _ r: CGRect) -> some View {
    s.button(.open(InsightLink.start(day.routine)), r, fill: s.p.fill(s.p.c.training), label: "\(s.word("start")) \(day.name)") { s.caption(.play, s.word("start"), 15, s.p.on) }
  }

  /// No plan yet, or none written this far ahead.
  @ViewBuilder private func open(_ s: InsightScene, _ day: InsightWidgetTrainingDay?) -> some View {
    let M = s.medium
    if s.look == .landscape { still(s, [3, 4, 3, 3, 4], height: 40) } else { InsightRule(width: s.w, share: 0, p: s.p, u: s.u) }
    s.head(s.p.c.training, s.word("today"), right: M ? day.map { weekLine(s, $0) } ?? "" : "")
    s.text(s.word("noPlan"), 16, 66, M ? 21 : 17, .heavy, s.p.text, width: s.w - 32, track: -0.3)
    s.text(s.word("noPlanHint"), 16, 86, 13, .semibold, s.p.muted, width: s.w - 32)
  }

  @ViewBuilder private func rest(_ s: InsightScene, _ day: InsightWidgetTrainingDay) -> some View {
    let M = s.medium, land = s.look == .landscape
    let next = day.next.map { n in day.nextDay.map { s.word("nextUpOn", ["name": n, "day": $0]) } ?? s.word("nextUp", ["name": n]) } ?? ""
    // Two short lines in the small one, broken after the workout's name and not inside it.
    let lines = M || (day.next ?? "").count > 12 ? next : next.replacingOccurrences(of: " ", with: "\u{00A0}").replacingOccurrences(of: ",\u{00A0}", with: ", ")
    if land {
      let cy: CGFloat = M ? 56 : 34, moon = s.p.tinted ? Color.white : Color(workoutHex: s.p.dark ? "#EDE7F1" : "#D9D3E2")
      Circle().fill(moon.opacity(0.10)).frame(width: 40 * s.u, height: 40 * s.u).offset(x: (s.w - 58) * s.u, y: (cy - 20) * s.u).accessibilityHidden(true)
      Circle().fill(moon.opacity(0.92)).frame(width: 22 * s.u, height: 22 * s.u).offset(x: (s.w - 49) * s.u, y: (cy - 11) * s.u).accessibilityHidden(true)
      InsightHills(hills: [.init(sets: 3, done: 0), .init(sets: 4, done: 0), .init(sets: 3, done: 0)], x0: -20, x1: s.w + 20, base: 160, height: 34, p: s.p, u: s.u)
    } else { InsightRule(width: s.w, share: 0, p: s.p, u: s.u) }
    s.head(s.p.c.training, s.word("today"), right: M && !land ? weekLine(s, day) : "")
    s.text(s.word("restDay"), 16, land ? (M ? 56 : 66) : 74, land ? (M ? 23 : 20) : 19, land ? .heavy : .bold, s.p.text, width: M ? s.w - 90 : 126, track: -0.4)
    Text(lines).font(WorkoutFont.semibold(13.5 * s.u)).foregroundStyle(s.p.muted).lineLimit(M ? 1 : 2).minimumScaleFactor(0.8)
      .frame(width: (M ? s.w - 90 : 126) * s.u, height: 36 * s.u, alignment: .topLeading).offset(x: 16 * s.u, y: (land ? (M ? 62 : 71) : 80) * s.u)
  }

  @ViewBuilder private func done(_ s: InsightScene, _ day: InsightWidgetTrainingDay) -> some View {
    let M = s.medium, land = s.look == .landscape
    let sets = s.word("setsMin", ["n": String(day.sets.reduce(0, +)), "m": String(Int(day.minutes))])
    let lifted = day.volume > 0 ? s.word("lifted", ["v": s.grouped(day.volume), "unit": s.world.snapshot?.weightUnit ?? ""]) : ""
    if land {
      hills(s, day.sets.map { .init(sets: $0, done: $0) }, height: M ? 56 : 54)
      s.head(s.p.c.success, s.word(M ? "workoutDone" : "done"), right: M ? weekLine(s, day) : "")
      s.text(day.name, 16, M ? 56 : 64, M ? 23 : 20, .heavy, s.p.text, width: M ? s.w - 80 : 126, track: -0.4)
      s.text(M && !lifted.isEmpty ? "\(sets), \(lifted)" : sets, 16, M ? 76 : 83, 13.5, .semibold, s.p.muted, width: M ? s.w - 80 : 126)
      s.tick(s.w - 29, M ? 54 : 28, 15)
    } else {
      InsightRule(width: s.w, share: 1, p: s.p, u: s.u)
      s.head(s.p.c.success, s.word("done"), right: M ? weekLine(s, day) : "")
      s.text(day.name, 16, 74, 19, .bold, s.p.text, width: M ? s.w - 96 : 126, track: -0.3)
      s.text(sets, 16, 94, 13.5, .semibold, s.p.muted, width: M ? s.w - 96 : 126)
      if !lifted.isEmpty { s.text(lifted, 16, 111, 13.5, .semibold, s.p.muted, width: M ? s.w - 96 : 126) }
      if M { s.tick(s.w - 42, 98, 24) }
    }
  }

  // The workout under way: the set to log, the rest counting down, or every set logged.
  @ViewBuilder private func running(_ s: InsightScene, _ w: InsightWidgetWorkout) -> some View {
    let state = w.state, M = s.medium, land = s.look == .landscape
    let lit = s.world.hills(w), at = state.set.flatMap { set in lit.firstIndex { $0.id == InsightWidgetWorkout.exercise(set.entryId) } } ?? -1
    let share = Double(state.sets) / Double(max(1, state.total))
    let count = s.word("ofSets", ["n": String(state.sets), "of": String(state.total)])
    if land {
      hills(s, lit.map { .init(sets: $0.sets, done: $0.done) }, height: M ? (state.resting(s.ms) ? 46 : 54) : (state.resting(s.ms) ? 44 : 54), current: at)
    } else { InsightRule(width: s.w, share: share, p: s.p, u: s.u) }
    if let set = state.set {
      let seen = InsightWidgetSeen(sessionId: w.sessionId, entryId: set.entryId, index: set.index)
      if state.resting(s.ms) { resting(s, w, set, seen, count: count) } else { lift(s, w, set, seen, count: count, ready: state.restOver(s.ms)) }
    } else {
      // Every set logged, or the next one is only in the app.
      s.head(s.p.c.training, state.title, right: M ? count : "")
      s.text(state.more == true ? s.word("more") : s.word("allLogged"), 16, land ? 58 : 74, M ? 21 : 17, .heavy, s.p.text, width: s.w - 32, track: -0.3, shrink: 0.7)
      s.text(state.more == true ? s.word("openInsight") : s.word("allLoggedHint"), 16, land ? 78 : 94, 13.5, .semibold, s.p.muted, width: s.w - 32)
    }
  }

  /// The workout's clock, at the right of the top line.
  private func clock(_ s: InsightScene, _ state: WorkoutState, _ color: Color) -> some View {
    s.text(Text(timerInterval: state.started...Date.distantFuture, countsDown: false).monospacedDigit(), s.w - 16, 26, 13, .semibold, color, width: 52, edge: .right)
      .multilineTextAlignment(.trailing)
  }

  @ViewBuilder private func lift(_ s: InsightScene, _ w: InsightWidgetWorkout, _ set: WorkoutActivitySet, _ seen: InsightWidgetSeen, count: String, ready: Bool) -> some View {
    let M = s.medium, state = w.state, color = ready ? s.p.c.success : s.p.c.training
    let load = "\(WorkoutActivityMath.number(set.weight)) \(set.unit) × \(set.reps)", number = workoutSetText(set, w.labels)
    let title = ready ? s.word("restDone") : state.title
    Circle().fill(s.p.solid(color)).frame(width: 9 * s.u, height: 9 * s.u).offset(x: 16 * s.u, y: 17 * s.u)
    s.text(title, 31, 26, 13, .semibold, ready ? s.p.solid(color) : s.p.muted, width: M ? s.w - 210 : 58)
    if M { s.text(count, s.w - 72, 26, 13, .semibold, s.p.muted, width: 100, edge: .right) }
    clock(s, state, s.p.muted)
    if s.look == .landscape {
      s.text(set.name, 16, M ? 56 : 50, M ? 21 : 16.5, .bold, s.p.text, width: M ? s.w - 102 : 126, track: -0.3, shrink: 0.85)
      if M {
        s.text(Text(load).font(WorkoutFont.heavy(17 * s.u)).foregroundColor(s.p.solid(s.p.c.training)) + Text("   \(number)").font(WorkoutFont.semibold(13.5 * s.u)).foregroundColor(s.p.muted),
               16, 79, 17, .heavy, s.p.text, width: s.w - 102)
        s.check(.workout(.log, seen), s.box(s.w - 72, 40, 56, 52), ready: ready)
      } else {
        s.text(load, 16, 73, 18, .heavy, s.p.solid(s.p.c.training), width: 126, track: -0.3)
        s.text(number, 16, 92, 13, .semibold, s.p.muted, width: 126)
      }
    } else if M {
      s.text(set.name, 16, 70, 17, .bold, s.p.text, width: s.w - 112, track: -0.2)
      s.text(number, s.w - 16, 70, 13, .bold, s.p.muted, width: 76, edge: .right)
      let step = (s.w - 32 - 68 - 16) / 2
      stepper(s, w, seen, s.box(16, 96, step, 46), WorkoutActivityMath.number(set.weight), set.unit, .weight(-1), .weight(1), "lessWeight", "moreWeight")
      stepper(s, w, seen, s.box(24 + step, 96, step, 46), String(set.reps), s.word("reps"), .reps(-1), .reps(1), "fewerReps", "moreReps")
      s.check(.workout(.log, seen), s.box(s.w - 84, 96, 68, 46), ready: ready)
    } else {
      s.text(set.name, 16, 70, 16.5, .bold, s.p.text, width: 126, track: -0.2, shrink: 0.85)
      s.text(load, 16, 96, 20, .heavy, s.p.solid(s.p.c.training), width: 126, track: -0.4)
      s.text(number, 16, 116, 13, .semibold, s.p.muted, width: 126)
      s.text(count, 16, 136, 13, .semibold, s.p.muted, width: 126)
    }
  }

  private func stepper(_ s: InsightScene, _ w: InsightWidgetWorkout, _ seen: InsightWidgetSeen, _ r: CGRect, _ value: String, _ unit: String,
                       _ minus: WorkoutActivityCommand, _ plus: WorkoutActivityCommand, _ less: String, _ more: String) -> some View {
    func side(_ c: WorkoutActivityCommand, _ glyph: String, _ label: String) -> some View {
      InsightWidgetButton(action: .workout(c, seen)) {
        Text(glyph).font(WorkoutFont.semibold(20 * s.u)).foregroundStyle(s.p.muted).frame(width: 33 * s.u, height: r.height * s.u).contentShape(Rectangle())
      }
      .accessibilityLabel(s.word(label))
    }
    return HStack(spacing: 0) {
      side(minus, "−", less)
      // One text, so 147.5 kg shrinks as a whole and is never cut.
      (Text(value).font(WorkoutFont.bold(18 * s.u)).foregroundColor(s.p.text) + Text(" \(unit)").font(WorkoutFont.semibold(12 * s.u)).foregroundColor(s.p.muted))
        .lineLimit(1).minimumScaleFactor(0.5).frame(maxWidth: .infinity)
      side(plus, "+", more)
    }
    .frame(width: r.width * s.u, height: r.height * s.u)
    .background(RoundedRectangle(cornerRadius: 17 * s.u, style: .continuous).fill(s.p.field))
    .offset(x: r.minX * s.u, y: r.minY * s.u)
  }

  @ViewBuilder private func resting(_ s: InsightScene, _ w: InsightWidgetWorkout, _ set: WorkoutActivitySet, _ seen: InsightWidgetSeen, count: String) -> some View {
    let M = s.medium, state = w.state, land = s.look == .landscape
    let load = "\(WorkoutActivityMath.number(set.weight)) \(set.unit) × \(set.reps)"
    let next = set.num > 0 ? s.word("nextSet", ["n": String(set.num), "of": String(set.of)]) : w.labels.warmup
    let long = state.restLength >= 600
    s.head(s.p.c.training, s.word("rest"), right: M ? "\(state.title), \(count)" : land ? s.word("of", ["n": String(state.sets), "of": String(state.total)]) : "", rightWidth: M ? 230 : 70)
    let size: CGFloat = land ? (M ? 44 : 38) : 36, y: CGFloat = land ? (M ? 70 : 66) : 84
    s.text(Text(timerInterval: state.restStartDate...state.restEndDate, countsDown: true).monospacedDigit(), 15, y, size, .heavy, land ? s.p.solid(s.p.c.training) : s.p.text,
           width: (long ? 3 : 2.5) * size, track: -1.1, shrink: 0.6)
    if land {
      if M {
        s.text("\(next), \(load)", 16, 95, 13.5, .semibold, s.p.text, width: s.w - 32)
        restButton(s, .addRest(15), seen, s.box(s.w - 146, 36, 62, 44), "addRest")
        restButton(s, .skip, seen, s.box(s.w - 78, 36, 62, 44), "skip")
      } else {
        s.text(next, 16, 85, 13, .semibold, s.p.text, width: 126)
        s.text(load, 16, 102, 13, .semibold, s.p.muted, width: 126)
      }
    } else if M {
      s.text(next, s.w - 16, 70, 13, .semibold, s.p.muted, width: s.w - 150, edge: .right)
      s.text(load, s.w - 16, 89, 15, .bold, s.p.text, width: s.w - 150, edge: .right)
      let half = (s.w - 40) / 2
      restButton(s, .addRest(15), seen, s.box(16, 102, half, 40), "addRest")
      restButton(s, .skip, seen, s.box(24 + half, 102, half, 40), "skip")
    } else {
      s.text(next, 16, 107, 13, .semibold, s.p.muted, width: 126)
      s.text(load, 16, 126, 15, .bold, s.p.text, width: 126)
    }
  }
  private func restButton(_ s: InsightScene, _ c: WorkoutActivityCommand, _ seen: InsightWidgetSeen, _ r: CGRect, _ key: String) -> some View {
    s.button(.workout(c, seen), r, radius: 16, fill: s.p.field, label: s.word(key)) { s.caption(nil, s.word(key), 15, s.p.text) }
  }
}

// MARK: food

struct InsightFoodWidget: View {
  let scene: InsightScene
  var body: some View {
    let s = scene
    InsightCard(scene: s) {
      if s.world.account != nil, let day = s.world.foodDay(s.ms) { today(s, day) } else {
        if s.look == .landscape { InsightClimb(width: s.w, summit: s.medium ? s.w - 60 : 136, low: 154, high: 124, share: 0, marks: [], p: s.p, u: s.u) }
        s.signedOut("signInFood")
      }
    }
  }

  @ViewBuilder private func today(_ s: InsightScene, _ written: InsightWidgetFoodDay) -> some View {
    // Past the days written, only the goal still holds.
    let stale = s.ms >= written.end, day = written, logged = day.logged && !stale, eaten = stale ? 0 : day.eaten
    let unit = s.world.snapshot?.energyUnit ?? "kcal", hide = s.world.snapshot?.hideFood == true
    let share = day.goal > 0 ? (eaten ?? 0) / day.goal : 0, reached = logged && share >= 1
    let M = s.medium, land = s.look == .landscape, fo = s.p.c.food
    let big = hide ? "•••" : !logged ? s.grouped(day.goal) : eaten == nil ? "–" : reached ? s.grouped(eaten!) : s.grouped(day.goal - eaten!)
    let small = hide ? s.word("hidden") : !logged ? s.word("forToday", ["unit": unit]) : reached ? s.word("ofGoal", ["goal": s.grouped(day.goal), "unit": unit]) : s.word("left", ["unit": unit])
    let proteinGoal = day.protein.goal, protein = stale ? 0 : day.protein.eaten
    let more = !logged ? s.word("nothing") : hide || protein == nil ? "" : protein! >= proteinGoal ? s.word("proteinHad", ["n": s.grouped(protein!)]) : s.word("proteinLeft", ["n": s.grouped(proteinGoal - protein!)])
    if land {
      InsightClimb(width: s.w, summit: M ? s.w - 152 : 136, low: 152, high: M ? 106 : 117, share: share, marks: logged ? day.marks : [], fade: M, p: s.p, u: s.u)
    } else { InsightRule(width: s.w, share: share, p: s.p, u: s.u) }
    s.head(reached ? s.p.c.success : fo, reached ? s.word("goalReached") : s.word("food"))
    if land {
      s.text(big, 15, M ? 66 : 63, M ? 42 : 38, .heavy, s.p.text, width: M ? s.w - 160 : 130, track: -1.3, shrink: 0.6).privacySensitive(s.hideLocked)
      s.text(small, 16, M ? 85 : 83, 14, .semibold, s.p.text, width: M ? s.w - 160 : 128)
      if !M || !logged { s.text(more, 16, M ? 103 : 101, 13, .semibold, s.p.muted, width: M ? s.w - 160 : 128).privacySensitive(s.hideLocked) }
    } else if M {
      s.text(Text(big).font(WorkoutFont.heavy(32 * s.u)).tracking(-1 * s.u).foregroundColor(s.p.text) + Text("  \(small)").font(WorkoutFont.semibold(13.5 * s.u)).foregroundColor(s.p.muted),
             15, 82, 32, .heavy, s.p.text, width: s.w - 131, shrink: 0.6).privacySensitive(s.hideLocked)
    } else {
      s.text(big, 15, 86, 36, .heavy, s.p.text, width: 130, track: -1, shrink: 0.6).privacySensitive(s.hideLocked)
      s.text(small, 16, 104, 13.5, .semibold, s.p.muted, width: 126)
      s.text(more, 16, 131, 12.5, .semibold, s.p.muted, width: 126).privacySensitive(s.hideLocked)
      s.bar(16, 138, 126, proteinGoal > 0 ? (protein ?? 0) / proteinGoal : 0, fo, track: s.p.track)
    }
    if M {
      let rows: [(String, InsightWidgetNutrient)] = [("protein", day.protein), ("carbs", day.carbs), ("fat", day.fat)]
      ForEach(rows.indices, id: \.self) { i in macro(s, s.word(rows[i].0), rows[i].1, stale: stale, hide: hide, i) }
      if land {
        s.button(.open(InsightLink.food), s.box(s.w - 134, 104, 72, 40), fill: s.p.fill(fo), label: s.word("logFood")) { s.caption(.plus, s.word("logShort"), 15, s.p.on, gap: 4) }
        s.button(.open(InsightLink.barcode), s.box(s.w - 56, 104, 40, 40), fill: s.p.dark || s.p.tinted ? s.p.tone(fo, 0.24) : s.p.field, label: s.word("barcode")) {
          InsightIconView(icon: .barcode, size: 20 * s.u, color: s.p.dark || s.p.tinted ? s.p.text : s.p.solid(fo), width: 1.9)
        }
      } else {
        s.button(.open(InsightLink.food), s.box(s.w - 108, 54, 92, 40), fill: s.p.field, label: s.word("logFood")) { s.caption(nil, s.word("logFood"), 14.5, s.p.text) }
      }
    }
  }

  @ViewBuilder private func macro(_ s: InsightScene, _ name: String, _ n: InsightWidgetNutrient, stale: Bool, hide: Bool, _ i: Int) -> some View {
    let eaten = stale ? 0 : n.eaten, share = n.goal > 0 ? (eaten ?? 0) / n.goal : 0
    let value = Text(hide ? "•••" : eaten.map { s.grouped($0) } ?? "–").font(WorkoutFont.bold(12.5 * s.u)).foregroundColor(s.p.text)
      + Text(hide ? "" : " / \(s.grouped(n.goal)) g").font(WorkoutFont.semibold(12.5 * s.u)).foregroundColor(s.p.muted)
    if s.look == .landscape {
      let y = 25 + CGFloat(i) * 25
      s.text(name, s.w - 134, y, 12.5, .semibold, s.p.muted, width: 48)
      s.text(value, s.w - 16, y, 12.5, .semibold, s.p.text, width: 76, edge: .right).privacySensitive(s.hideLocked)
      s.bar(s.w - 134, y + 6, 118, share, s.p.c.food, track: s.p.tone(s.p.c.food, 0.2))
    } else {
      let step = (s.w - 32 + 9) / 3, x = 16 + CGFloat(i) * step
      s.text(name, x, 114, 12.5, .semibold, s.p.muted, width: step - 9)
      s.bar(x, 121, step - 9, share, s.p.c.food, track: s.p.track)
      s.text(value, x, 141, 12.5, .semibold, s.p.text, width: step - 9).privacySensitive(s.hideLocked)
    }
  }
}

// MARK: water

enum InsightWaterMath {
  static let ozPerLitre = 33.814
  /// 57, or 1,690 in mL to the nearest 10: the app's waterNum.
  static func total(_ oz: Double, _ unit: String) -> String { WorkoutActivityMath.grouped(unit == "ml" ? (oz / ozPerLitre * 100).rounded() * 10 : oz.rounded()) }
  /// 8, 16.9 or 237: the app's sizeNum.
  static func size(_ oz: Double, _ unit: String) -> String { unit == "ml" ? WorkoutActivityMath.grouped(oz / ozPerLitre * 1000) : WorkoutActivityMath.number((oz * 10).rounded() / 10) }
  static func label(_ unit: String) -> String { unit == "ml" ? "mL" : "oz" }
}

struct InsightWaterWidget: View {
  let scene: InsightScene
  var body: some View {
    let s = scene
    InsightCard(scene: s) {
      if let account = s.world.account, let water = s.world.snapshot?.water { today(s, water, account) } else {
        if s.look == .landscape { InsightLake(width: s.w, share: 0.12, p: s.p, u: s.u) }
        s.signedOut("signInWater")
      }
    }
  }

  @ViewBuilder private func today(_ s: InsightScene, _ water: InsightWidgetWater, _ account: String) -> some View {
    let oz = s.world.water(s.ms), share = water.goalOz > 0 ? oz / water.goalOz : 0, reached = share >= 1
    let M = s.medium, land = s.look == .landscape, unit = water.unit, wa = s.p.c.water, muted = land ? s.p.onWater : s.p.muted
    let total = InsightWaterMath.total(oz, unit), goal = InsightWaterMath.total(water.goalOz, unit), name = InsightWaterMath.label(unit)
    let undo = s.world.undoable(s.ms), added = undo.map { s.word("added", ["size": "\(InsightWaterMath.size($0.oz ?? 0, unit)) \(name)"]) }
    // Four figures and more leave no room for the goal beside them: it goes under.
    let long = total.count + goal.count > (M ? 9 : 6)
    if land { InsightLake(width: s.w, share: share, p: s.p, u: s.u) } else { InsightRule(width: s.w, share: share, p: s.p, u: s.u) }
    s.head(reached ? s.p.c.success : wa, reached ? s.word("goalReached") : s.word("water"), right: M && land ? added ?? s.word("tapToAdd") : "", muted: muted)
    if land {
      s.text(Text(total).font(WorkoutFont.heavy((M ? 42 : 40) * s.u)).tracking(-1.2 * s.u).foregroundColor(s.p.text)
             + (reached || long ? Text(" \(name)").font(WorkoutFont.bold(17 * s.u)).foregroundColor(s.p.text) : Text(" / \(goal) \(name)").font(WorkoutFont.semibold(14.5 * s.u)).foregroundColor(muted)),
             15, M ? 66 : 64, M ? 42 : 40, .heavy, s.p.text, width: M ? 200 : 134, shrink: 0.6).privacySensitive(s.hideLocked)
      if oz <= 0 { s.text(s.word("nothing"), 16, M ? 86 : 84, 13.5, .semibold, muted, width: 126) }
      else if reached { s.text(s.word("goal", ["goal": goal, "unit": name]), 16, M ? 86 : 84, 13.5, .semibold, muted, width: 126) }
      else if long { s.text(s.word("ofGoal", ["goal": goal, "unit": name]), 16, M ? 86 : 84, 13.5, .semibold, muted, width: 126) }
    } else {
      s.text(Text(total).font(WorkoutFont.heavy(34 * s.u)).tracking(-1 * s.u).foregroundColor(s.p.text) + Text(" \(s.word("ofGoal", ["goal": goal, "unit": name]))").font(WorkoutFont.semibold(13.5 * s.u)).foregroundColor(s.p.muted),
             15, M ? 82 : 80, 34, .heavy, s.p.text, width: M ? s.w - 131 : 130, shrink: 0.5).privacySensitive(s.hideLocked)
      if !M, let added { s.text(added, 16, 97, 12.5, .semibold, s.p.muted, width: 126) }
    }
    let drinks = Array(water.containers.prefix(M ? 3 : 1))
    if M {
      if let undo { undoButton(s, undo, land ? s.box(s.w - 100, 38, 84, 36) : s.box(s.w - 108, 54, 92, 36)) }
      ForEach(drinks.indices, id: \.self) { i in
        let c = drinks[i], label = "\(c.name), \(InsightWaterMath.size(c.oz, unit)) \(name)", icon = InsightIcon(rawValue: c.icon) ?? .glass
        if land {
          s.button(.drink(c, account: account), s.box(s.w - 16 - CGFloat(drinks.count - i) * 61 + 7, 90, 54, 53), fill: s.p.fill(wa), label: label) {
            VStack(spacing: 1 * s.u) {
              InsightIconView(icon: icon, size: 22 * s.u, color: s.p.on, width: 1.9)
              Text("+\(InsightWaterMath.size(c.oz, unit))").font(WorkoutFont.heavy(14 * s.u)).foregroundStyle(s.p.on).lineLimit(1).minimumScaleFactor(0.7)
            }
            .padding(.horizontal, 4 * s.u)
          }
        } else {
          let step = (s.w - 32 + 6) / CGFloat(max(1, drinks.count))
          s.button(.drink(c, account: account), s.box(16 + CGFloat(i) * step, 100, step - 6, 42), fill: s.p.field, label: label) {
            s.caption(icon, "\(InsightWaterMath.size(c.oz, unit)) \(name)", 14.5, s.p.solid(wa))
          }
        }
      }
    } else if let undo {
      if land {
        s.text("+\(InsightWaterMath.size(undo.oz ?? 0, unit)) \(name)", 15, 130, 15, .heavy, s.p.dark ? s.p.lit(wa, 0.3) : s.p.text, width: 50, shrink: 0.7)
        undoButton(s, undo, s.box(66, 106, 76, 38))
      } else { undoButton(s, undo, s.box(16, 104, 126, 38)) }
    } else if let c = drinks.first {
      let size = InsightWaterMath.size(c.oz, unit)
      if land {
        s.text(c.name, 16, 126.5, 13.5, .semibold, muted, width: 74)
        s.button(.drink(c, account: account), s.box(s.w - 60, 98, 46, 46), radius: 23, fill: s.p.fill(wa), label: "\(c.name), \(size) \(name)") {
          Text("+\(size)").font(WorkoutFont.heavy(17 * s.u)).foregroundStyle(s.p.on).lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, 4 * s.u)
        }
      } else {
        s.button(.drink(c, account: account), s.box(16, 104, 126, 38), fill: s.p.field, label: "\(c.name), \(size) \(name)") { s.caption(.plus, "\(c.name) \(size) \(name)", 14.5, s.p.solid(wa)) }
      }
    }
  }

  private func undoButton(_ s: InsightScene, _ press: InsightWidgetPress, _ r: CGRect) -> some View {
    let land = s.look == .landscape
    return s.button(.undo(press.id), r, radius: 16, fill: !land || s.p.tinted ? s.p.field : s.p.dark ? s.p.tone(s.p.c.water, 0.12) : .white, label: s.word("undo")) { s.caption(.undo, s.word("undo"), 14, s.p.text, gap: 4) }
  }
}

// MARK: Lock Screen

/// A Lock Screen ring: how far the day has come, and the number only when the person turned numbers on.
struct InsightLockRing: View {
  let share: Double
  let icon: InsightIcon
  let number: String?
  var body: some View {
    GeometryReader { g in
      let d = min(g.size.width, g.size.height), line = d * 0.085, share = min(1, max(0, share))
      ZStack {
        ring(1, line, d).opacity(0.3)
        if share > 0 { ring(share, line, d) }
        if let number {
          Text(number).font(WorkoutFont.heavy(d * 0.27)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.5).frame(width: d * 0.66).privacySensitive()
          InsightIconView(icon: icon, size: d * 0.18, color: .white, width: 2.4).offset(y: d * 0.34)
        } else {
          InsightIconView(icon: icon, size: d * 0.38, color: .white, width: 2)
        }
      }
      .frame(width: d, height: d)
      .position(x: g.size.width / 2, y: g.size.height / 2)
    }
  }
  /// 280 degrees of a circle, open at the bottom.
  private func ring(_ share: Double, _ line: CGFloat, _ d: CGFloat) -> some View {
    Circle().trim(from: 0, to: 280.0 / 360 * share).stroke(Color.white, style: StrokeStyle(lineWidth: line, lineCap: .round)).rotationEffect(.degrees(130)).padding(d * 0.07 + line / 2)
  }
}

/// The Lock Screen's workout line: today's workout by name, and its hills as one line, filled as sets are logged.
struct InsightLockWorkout: View {
  let title: String
  let name: String
  let sets: [Int]
  let share: Double
  var body: some View {
    GeometryReader { g in
      let w = g.size.width, h = g.size.height, points = outline(w, h)
      ZStack(alignment: .topLeading) {
        HStack(spacing: 5) { InsightIconView(icon: .weight, size: 14, color: .white, width: 2.2); Text(title).font(WorkoutFont.bold(13.5)).foregroundStyle(.white).lineLimit(1) }
        Text(name).font(WorkoutFont.semibold(14.5)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8).frame(width: w, alignment: .leading).offset(y: 18)
        curve(points).stroke(Color.white.opacity(0.42), style: StrokeStyle(lineWidth: 1.8, lineJoin: .round))
        if share > 0 {
          curve(points).stroke(Color.white, style: StrokeStyle(lineWidth: 2.2, lineJoin: .round))
            .mask(alignment: .leading) { Rectangle().frame(width: w * CGFloat(min(1, share))) }
        }
      }
    }
  }
  private func curve(_ points: [CGPoint]) -> Path { Path { p in if let f = points.first { p.move(to: f) }; for q in points.dropFirst() { p.addLine(to: q) } } }
  private func outline(_ w: CGFloat, _ h: CGFloat) -> [CGPoint] {
    let by = sets.isEmpty ? [3, 4, 3] : sets, step = Double(w) / Double(by.count), most = Double(max(3, by.max() ?? 3))
    return stride(from: 0.0, through: Double(w), by: 2).map { x in
      var v = 0.0
      for i in by.indices {
        let d = (x - step * (Double(i) + 0.5)) / (step * 0.52)
        v = max(v, (0.5 + 0.5 * Double(by[i]) / most) * (0.86 + 0.14 * sin(Double(i) * 2.3 + 1)) * exp(-(d * d) / 1.35))
      }
      return CGPoint(x: x, y: Double(h) - 2 - 22 * v)
    }
  }
}
