import AppKit
import CoreText
import SwiftUI

// Design check, not part of the app: draws the widget's views on a Mac at true point size (3x pixels), so the
// Lock Screen card and the Dynamic Island can be compared with the mockup without an Expo build. Run by the
// "Live Activity views" CI job: render/run.sh <fonts dir> <out dir>.

/// The widget's buttons, drawn without App Intents.
struct WorkoutButton<Label: View>: View {
  let control: WorkoutControl
  @ViewBuilder let label: () -> Label
  var body: some View { Button(action: {}) { label() }.buttonStyle(.plain) }
}

let args = CommandLine.arguments
let fonts = URL(fileURLWithPath: args.count > 1 ? args[1] : "fonts")
let out = URL(fileURLWithPath: args.count > 2 ? args[2] : "out")
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
for file in (try? FileManager.default.contentsOfDirectory(at: fonts, includingPropertiesForKeys: nil)) ?? [] where file.pathExtension == "ttf" {
  var error: Unmanaged<CFError>?
  if !CTFontManagerRegisterFontsForURL(file as CFURL, .process, &error) { print("font failed: \(file.lastPathComponent)") }
}
for name in ["PlusJakartaSans-SemiBold", "PlusJakartaSans-Bold", "PlusJakartaSans-ExtraBold"] {
  guard NSFont(name: name, size: 12) != nil else { fatalError("Missing font \(name)") }
}

let labels = WorkoutActivityLabels(
  setOf: "Set {n} of {of}", warmup: "Warm-up", next: "Next", rest: "Rest", restDone: "Rest done", go: "Go",
  addRest: "+15s", skip: "Skip", workoutDone: "Workout done", allLogged: "All sets logged",
  allLoggedHint: "Open Insight to finish or add a set", more: "Next set is in Insight",
  moreHint: "Open Insight to keep logging", time: "Time", sets: "Sets", setsCount: "{n} sets",
  lifted: "{unit} lifted", reps: "reps", done: "Done", log: "Log set", lessWeight: "Less weight",
  moreWeight: "More weight", fewerReps: "Fewer reps", moreReps: "More reps")
// Orchid evening drawn dark, as activityColors in live-activity.ts gives it.
let colors = WorkoutActivityColors(card: "#141516", field: "#2B2C2D", track: "#3E3F41", text: "#F3F3F4", muted: "#ACADAF",
  training: "#F38F81", onTraining: "#111111", success: "#7FD492", accent: "#D693D8", accent2: "#FBA587",
  food: "#F6C454", sleep: "#898CEC", air: "#E2B3E4", air2: "#A68FE5", night: "#19192A")
let attributes = WorkoutActivityAttributes(sessionId: "s1", labels: labels)
let now = Date().timeIntervalSince1970 * 1000
func set(_ name: String, _ short: String, _ num: Int, _ of: Int, _ w: Double, _ r: Int) -> WorkoutActivitySet {
  WorkoutActivitySet(entryId: name, index: num - 1, name: name, short: short, num: num, of: of, weight: w, reps: r, unit: "lb", rest: 90)
}
var lift = WorkoutState(title: "Push day", startedAt: now - 1_930_000, phase: .lift, set: set("Bench press", "Bench", 3, 4, 185, 8),
  plan: [set("Bench press", "Bench", 4, 4, 185, 8), set("Incline dumbbell press", "Incline", 1, 3, 60, 10)],
  restEnd: nil, restLength: 90, sets: 9, total: 18, volume: 11620, unit: "lb", finishedAt: nil, colors: colors, alert: nil)
var rest = lift
_ = rest.apply(.log, now: now - 28_000)
var done = rest
done.restEnd = now - 1000
var all = lift
all.phase = .all; all.set = nil; all.plan = []; all.sets = 18
var more = all
more.phase = .all; more.more = true; more.sets = 15
var fin = all
fin.phase = .fin; fin.finishedAt = now
let moments: [(String, WorkoutState, Bool)] = [("lift", lift, false), ("rest", rest, false), ("restdone", done, true), ("all", all, false), ("more", more, false), ("fin", fin, false)]

@MainActor func save<V: View>(_ view: V, _ name: String, maxHeight: CGFloat? = nil, scale: CGFloat = 3) {
  let renderer = ImageRenderer(content: view.environment(\.colorScheme, .dark))
  renderer.scale = scale
  guard let image = renderer.cgImage else { fatalError("Could not draw \(name)") }
  let rep = NSBitmapImageRep(cgImage: image)
  try! rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent("\(name).png"))
  let height = CGFloat(image.height) / scale
  print("\(name): \(CGFloat(image.width) / scale) x \(height) pt")
  if let maxHeight, height > maxHeight { fatalError("\(name) is \(height) pt tall; the limit is \(maxHeight)") }
}

let wallpaper = LinearGradient(colors: [Color(red: 0.25, green: 0.13, blue: 0.27), Color(red: 0.07, green: 0.06, blue: 0.09)], startPoint: .top, endPoint: .bottom)

/// Every look: the Home map's case and the pick, named as in Settings.
let looks: [(String, WorkoutActivityLook)] = [
  ("ridge1-horizon", .init(kind: "ridge", pick: 0)), ("ridge2-summits", .init(kind: "ridge", pick: 1)),
  ("ridge3-ranges", .init(kind: "ridge", pick: 2)), ("ridge4-goaltick", .init(kind: "ridge", pick: 3)),
  ("ridge5-rule", .init(kind: "ridge", pick: 4)),
  ("aurora1-limb", .init(kind: "aurora", pick: 0)), ("aurora2-edge", .init(kind: "aurora", pick: 1)),
  ("aurora3-gauge", .init(kind: "aurora", pick: 2)), ("aurora4-contours", .init(kind: "aurora", pick: 3)),
  ("aurora5-night", .init(kind: "aurora", pick: 4)),
  ("basic1-classic", .init(kind: "basic", pick: 0)), ("basic2-ring", .init(kind: "basic", pick: 1)),
  ("basic3-big", .init(kind: "basic", pick: 2)), ("basic4-segments", .init(kind: "basic", pick: 3)),
  ("basic5-accent", .init(kind: "basic", pick: 4)),
]

@MainActor func render() {
  for (lookName, look) in looks {
    for (name, base, stale) in moments {
      var state = base
      state.look = look
      let p = WorkoutPalette(state.colors)
      // Lock Screen: 360 points wide on a 6.1 inch iPhone, at most 160 tall.
      let card = WorkoutLockView(attributes: attributes, state: state, stale: stale, now: Date())
        .frame(width: 360, alignment: .leading)
        .background(p.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
      save(card, "lock-\(lookName)-\(name)", maxHeight: 160)
      if name == "lift" || name == "rest" { save(card.padding(16).background(wallpaper), "lock-\(lookName)-\(name)-wall") }
      // Expanded Dynamic Island: 371 wide, at most 160 tall.
      let expanded = VStack(spacing: 0) {
        HStack { WorkoutExpandedLeading(state: state, stale: stale); Spacer(); WorkoutExpandedTrailing(state: state) }
          .padding(.bottom, 8)
        WorkoutExpandedBottom(attributes: attributes, state: state, stale: stale)
      }
        .padding(EdgeInsets(top: 10, leading: 20, bottom: 14, trailing: 20))
        .frame(width: 371, alignment: .leading)
        .background(Color.black, in: RoundedRectangle(cornerRadius: 44, style: .continuous))
      save(expanded, "island-expanded-\(lookName)-\(name)", maxHeight: 160)
      // Compact and minimal differ only by the Home map's case: draw them for each case's first look.
      guard look.pick == 0 else { continue }
      let compact = HStack(spacing: 0) {
        WorkoutCompactLeading(attributes: attributes, state: state, stale: stale)
        Spacer(minLength: 126)
        WorkoutCompactTrailing(attributes: attributes, state: state, stale: stale)
      }
        .padding(.leading, 12).padding(.trailing, 12)
        .frame(height: 37)
        .fixedSize()
        .background(Color.black, in: Capsule())
      save(compact.padding(12).background(wallpaper), "island-compact-\(look.kind)-\(name)")
      let minimal = WorkoutMinimal(attributes: attributes, state: state, stale: stale)
        .frame(width: 37, height: 37)
        .background(Color.black, in: Circle())
      save(minimal.padding(12).background(wallpaper), "island-minimal-\(look.kind)-\(name)")
    }
  }
}

/// What the buttons do without the app, checked before drawing (the widget has no test target).
func check(_ ok: Bool, _ what: String) { if !ok { fatalError("Check failed: \(what)") } }
func checkButtons() {
  // Logging the last set the widget carries: all done only when nothing waits past it.
  var last = lift
  last.plan = []
  _ = last.apply(.log, now: now)
  check(last.phase == .all && last.set == nil && WorkoutMoment(last, stale: false, now: Date()) == .all, "last set logs to all done")
  var cut = lift
  cut.plan = []
  cut.more = true
  check(cut.apply(.log, now: now).first?.length == nil, "past the carried sets the app's own rest stands")
  check(cut.set == nil && WorkoutMoment(cut, stale: false, now: Date()) == .more, "a cut-short plan says the next set is in the app")
  check(cut.sets == lift.sets + 1, "logging counts the set")
  // Lifted total: both sides of a one-side-at-a-time set, the right side's own numbers when it has them.
  var one = lift
  one.set = set("Walking lunge", "Lunge", 1, 3, 40, 10)
  one.set!.uni = true
  _ = one.apply(.log, now: now)
  check(one.volume == lift.volume + 800, "both sides count, \(one.volume - lift.volume)")
  var own = lift
  own.set = set("Walking lunge", "Lunge", 1, 3, 40, 10)
  own.set!.uni = true; own.set!.rightWeight = 45; own.set!.rightReps = 8
  _ = own.apply(.log, now: now)
  check(own.volume == lift.volume + 760, "the right side's own numbers, \(own.volume - lift.volume)")
  // One side of a pair that leaves the other to log lifts its weight but counts no set; the side that finishes counts one.
  var half = lift
  half.set = set("Hammer curl · Left arm", "Hammer", 1, 3, 35, 10)
  half.set!.half = true
  _ = half.apply(.log, now: now)
  check(half.sets == lift.sets && half.volume == lift.volume + 350, "half a pair counts no set, \(half.sets - lift.sets)")
  var plain = lift
  let logged = plain.apply(.log, now: now)
  check(logged.first?.length == 90 && plain.restLength == 90, "the log tells the app the rest it started")
  var lastLog = lift
  lastLog.plan = []
  check(lastLog.apply(.log, now: now).first?.length == 0, "no rest started after the last carried set")
  check(plain.volume == lift.volume + 185 * 8, "one side for a normal set")
  // A warm-up is logged but counts toward neither sets nor the lifted total.
  var warm = lift
  warm.set = set("Bench press", "Bench", 0, 4, 95, 10)
  _ = warm.apply(.log, now: now)
  check(warm.sets == lift.sets && warm.volume == lift.volume, "a warm-up counts toward nothing")
  // The steppers move the set by its step and stay in bounds; they never log it.
  var up = lift
  let drafted = up.apply(.weight(1), now: now)
  check(up.set!.weight == 190 && up.sets == lift.sets && drafted.first?.type == "draft", "+ weight is one 5 lb step")
  var fewer = lift
  fewer.set!.reps = 0
  _ = fewer.apply(.reps(-1), now: now)
  check(fewer.set!.reps == 0 && fewer.apply(.log, now: now).isEmpty, "reps stop at 0, and a set of 0 does not log")
  // +15s moves the end and the length; Skip ends the rest; neither works outside a rest.
  var longer = plain
  let end = longer.restEnd!
  let moved = longer.apply(.addRest(15), now: now)
  check(longer.restEnd == end + 15_000 && longer.restLength == 105 && moved.first?.type == "rest", "+15s adds 15 seconds")
  check(longer.apply(.skip, now: now).first?.type == "skip" && longer.phase == .lift && longer.restEnd == nil, "Skip ends the rest")
  var still = lift
  check(still.apply(.addRest(15), now: now).isEmpty && still.apply(.skip, now: now).isEmpty, "no rest, nothing to move or skip")
  print("Button checks passed")
}

checkButtons()
checkWidgetTaps()
MainActor.assumeIsolated { renderWidgets(); render() }
