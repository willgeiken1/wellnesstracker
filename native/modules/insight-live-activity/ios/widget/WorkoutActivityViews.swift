import SwiftUI

// The Lock Screen card and the Dynamic Island views, drawn to the Dec 6 mockup (lastyles.js): the "Adjust first"
// information and controls in the look the person picked in Settings, Appearance, Live Activity (WorkoutLooks.swift).
// Plain SwiftUI over the shared state, so the same views draw in the widget and in the snapshot check (render/).
// Buttons go through WorkoutButton, which the widget backs with App Intents.

/// What a button does; WorkoutButton maps it to an App Intent.
enum WorkoutControl: Hashable {
  case log, weight(Int), reps(Int), addRest, skip
}

typealias WorkoutState = WorkoutActivityAttributes.ContentState

extension Color {
  /// #RRGGBB
  init(workoutHex hex: String) {
    let digits = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    let value = UInt64(digits, radix: 16) ?? 0
    self.init(.sRGB, red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255, blue: Double(value & 0xFF) / 255, opacity: 1)
  }
}

struct WorkoutPalette {
  let card, field, track, text, muted, training, onTraining, success, accent, accent2: Color
  let food, sleep, air, air2, night: Color
  init(_ c: WorkoutActivityColors) {
    card = Color(workoutHex: c.card); field = Color(workoutHex: c.field); track = Color(workoutHex: c.track)
    text = Color(workoutHex: c.text); muted = Color(workoutHex: c.muted); training = Color(workoutHex: c.training)
    onTraining = Color(workoutHex: c.onTraining); success = Color(workoutHex: c.success)
    accent = Color(workoutHex: c.accent); accent2 = Color(workoutHex: c.accent2)
    // A state from an older app has none of these: work them out as the app does.
    let sleepHex = c.sleep ?? "#898CEC"
    food = Color(workoutHex: c.food ?? "#F6C454"); sleep = Color(workoutHex: sleepHex)
    air = Color(workoutHex: c.air ?? WorkoutHex.mix(c.accent, "#FFFFFF", 0.3))
    air2 = Color(workoutHex: c.air2 ?? WorkoutHex.mix(sleepHex, c.accent, 0.3))
    night = Color(workoutHex: c.night ?? WorkoutHex.mix(c.card, sleepHex, 0.08))
  }
}

/// Plus Jakarta Sans, at fixed sizes: the card has a hard 160 point height.
enum WorkoutFont {
  static func semibold(_ size: CGFloat) -> Font { .custom("PlusJakartaSans-SemiBold", fixedSize: size) }
  static func bold(_ size: CGFloat) -> Font { .custom("PlusJakartaSans-Bold", fixedSize: size) }
  static func heavy(_ size: CGFloat) -> Font { .custom("PlusJakartaSans-ExtraBold", fixedSize: size) }
}

/// Which of the mockup's moments the state is in.
enum WorkoutMoment: Equatable {
  /// `more`: the widget logged every set it was given and the next one is in the app.
  case lift, rest, restDone, all, more, fin

  init(_ state: WorkoutState, stale: Bool, now: Date) {
    let ms = now.timeIntervalSince1970 * 1000
    let none: WorkoutMoment = state.more == true ? .more : .all
    switch state.phase {
    case .fin: self = .fin
    case .all: self = none
    case .lift: self = state.set == nil ? none : .lift
    case .rest:
      if state.set == nil { self = none } else { self = stale || state.restOver(ms) ? .restDone : .rest }
    }
  }

  var ended: Bool { self == .all || self == .more || self == .fin }
}

/// Sizes that differ between the Lock Screen and the expanded Dynamic Island.
enum WorkoutSize {
  case lock, island
  /// Steppers and the log check.
  var field: CGFloat { self == .lock ? 44 : 40 }
}

extension WorkoutState {
  var started: Date { Date(timeIntervalSince1970: startedAt / 1000) }
  var restEndDate: Date { Date(timeIntervalSince1970: (restEnd ?? 0) / 1000) }
  var restStartDate: Date { Date(timeIntervalSince1970: ((restEnd ?? 0) - restLength * 1000) / 1000) }
}

/// "Set 3 of 4", or "Warm-up".
func workoutSetText(_ s: WorkoutActivitySet, _ labels: WorkoutActivityLabels) -> String {
  s.num > 0 ? WorkoutActivityMath.fill(labels.setOf, ["n": String(s.num), "of": String(s.of)]) : labels.warmup
}

/// "185 lb × 8"
func workoutLoad(_ s: WorkoutActivitySet) -> String {
  "\(WorkoutActivityMath.number(s.weight)) \(s.unit) × \(s.reps)"
}

/// Working sets of this exercise already logged (none before a warm-up), and that as a share.
func workoutDoneSets(_ s: WorkoutActivitySet) -> Int { s.num > 0 ? max(0, s.num - 1) : 0 }
func workoutSetShare(_ s: WorkoutActivitySet) -> Double { Double(workoutDoneSets(s)) / Double(max(1, s.of)) }

/// The workout's running time, counting up. Fixed width: a timer text otherwise takes all the room it is given.
struct WorkoutElapsed: View {
  let state: WorkoutState
  let font: Font
  let color: Color
  var width: CGFloat = 56
  var alignment: Alignment = .trailing
  var body: some View {
    Group {
      if state.phase == .fin, let end = state.finishedAt {
        Text(WorkoutActivityMath.clock((end - state.startedAt) / 1000))
      } else {
        Text(timerInterval: state.started...Date.distantFuture, countsDown: false)
      }
    }
    .font(font).monospacedDigit().foregroundStyle(color)
    .multilineTextAlignment(alignment == .leading ? .leading : .trailing).lineLimit(1)
    .frame(width: width, alignment: alignment)
  }
}

/// The rest counting down. Fixed width, as a timer text otherwise takes all the room it is given.
struct WorkoutCountdown: View {
  let state: WorkoutState
  let font: Font
  let color: Color
  let width: CGFloat
  var tracking: CGFloat = 0
  var alignment: Alignment = .leading
  var body: some View {
    Text(timerInterval: state.restStartDate...state.restEndDate, countsDown: true)
      .font(font).tracking(tracking).monospacedDigit().foregroundStyle(color)
      .multilineTextAlignment(alignment == .trailing ? .trailing : alignment == .center ? .center : .leading)
      .lineLimit(1).minimumScaleFactor(0.6)
      .frame(width: width, alignment: alignment)
  }
}

/// The card's top line: the workout, its time and the app's mark.
struct WorkoutHeader: View {
  let state: WorkoutState
  var body: some View {
    let p = WorkoutPalette(state.colors)
    HStack(spacing: 7) {
      Circle().fill(p.training).frame(width: 9, height: 9)
      Text(state.title).font(WorkoutFont.semibold(13)).foregroundStyle(p.muted).lineLimit(1)
      Spacer(minLength: 4)
      WorkoutElapsed(state: state, font: WorkoutFont.semibold(13), color: p.muted)
      RoundedRectangle(cornerRadius: 5, style: .continuous)
        .fill(LinearGradient(colors: [p.accent, p.training], startPoint: .topLeading, endPoint: .bottomTrailing))
        .frame(width: 16, height: 16)
        .accessibilityHidden(true)
    }
    .frame(height: 16)
  }
}

/// A capsule stepper: minus, the value and its unit, plus.
struct WorkoutStepper: View {
  let value: String
  let unit: String
  let minus: WorkoutControl
  let plus: WorkoutControl
  let minusLabel: String
  let plusLabel: String
  let height: CGFloat
  let p: WorkoutPalette
  var body: some View {
    HStack(spacing: 0) {
      WorkoutButton(control: minus) { glyph("−") }.accessibilityLabel(minusLabel)
      HStack(alignment: .firstTextBaseline, spacing: 2) {
        Text(value).font(WorkoutFont.bold(18)).foregroundStyle(p.text)
        Text(unit).font(WorkoutFont.semibold(12)).foregroundStyle(p.muted)
      }
      .lineLimit(1).minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity)
      .accessibilityElement(children: .combine)
      WorkoutButton(control: plus) { glyph("+") }.accessibilityLabel(plusLabel)
    }
    .frame(height: height)
    .background(Capsule().fill(Color.white.opacity(0.08)))
  }

  private func glyph(_ text: String) -> some View {
    Text(text)
      .font(WorkoutFont.semibold(20))
      .foregroundStyle(p.muted)
      .frame(width: 32, height: height)
      .contentShape(Rectangle())
  }
}

/// +15s and Skip: wide capsules, or small ones at the right for Big type.
struct WorkoutRestButtons: View {
  let labels: WorkoutActivityLabels
  let p: WorkoutPalette
  var height: CGFloat = 40
  var small = false
  var body: some View {
    HStack(spacing: 8) {
      if small { Spacer(minLength: 0) }
      button(labels.addRest, .addRest)
      button(labels.skip, .skip)
    }
  }

  private func button(_ title: String, _ control: WorkoutControl) -> some View {
    WorkoutButton(control: control) {
      Text(title).font(WorkoutFont.bold(15)).foregroundStyle(p.text).lineLimit(1)
        .padding(.horizontal, small ? 16 : 0)
        .frame(maxWidth: small ? nil : .infinity)
        .frame(height: small ? 32 : height)
        .background(Capsule().fill(Color.white.opacity(0.09)))
    }
  }
}

/// The log check: coral (or the airglow for Contours), green and glowing once the rest is done.
struct WorkoutLogButton: View {
  let labels: WorkoutActivityLabels
  let look: WorkoutLook
  let p: WorkoutPalette
  let ready: Bool
  var width: CGFloat = 56
  var height: CGFloat = 44
  var body: some View {
    WorkoutButton(control: .log) {
      LookCheckMark(color: Color(workoutHex: "#111111"))
        .frame(width: width, height: height)
        .background {
          if ready {
            Capsule().fill(p.success).shadow(color: p.success.opacity(0.45), radius: 8)
          } else if look.airCheck {
            Capsule().fill(LinearGradient(colors: [p.accent, p.air2], startPoint: .topLeading, endPoint: .bottomTrailing))
              .shadow(color: p.accent.opacity(0.4), radius: 7)
          } else {
            Capsule().fill(p.training)
          }
        }
    }
    .accessibilityLabel(labels.log)
  }
}

/// Time, sets and weight lifted, for the finished workout and when every set is logged.
struct WorkoutStats: View {
  let state: WorkoutState
  let labels: WorkoutActivityLabels
  var body: some View {
    let p = WorkoutPalette(state.colors)
    HStack(alignment: .top, spacing: 20) {
      stat(label: labels.time) {
        WorkoutElapsed(state: state, font: WorkoutFont.bold(22), color: p.text, width: 92, alignment: .leading)
      }
      stat(label: labels.sets) { Text(String(state.sets)).font(WorkoutFont.bold(22)).foregroundStyle(p.text) }
      stat(label: WorkoutActivityMath.fill(labels.lifted, ["unit": state.unit])) {
        Text(WorkoutActivityMath.grouped(state.volume)).font(WorkoutFont.bold(22)).foregroundStyle(p.text)
      }
      Spacer(minLength: 0)
    }
  }

  private func stat<V: View>(label: String, @ViewBuilder value: () -> V) -> some View {
    let p = WorkoutPalette(state.colors)
    return VStack(alignment: .leading, spacing: 0) {
      value().tracking(-0.22).monospacedDigit().lineLimit(1)
      Text(label).font(WorkoutFont.semibold(12)).foregroundStyle(p.muted).lineLimit(1)
    }
    .accessibilityElement(children: .combine)
  }
}

/// Everything under the header: the moment's text and buttons, laid out as the look has them.
struct WorkoutBody: View {
  let state: WorkoutState
  let labels: WorkoutActivityLabels
  let moment: WorkoutMoment
  let size: WorkoutSize
  let look: WorkoutLook

  var body: some View {
    let p = WorkoutPalette(state.colors)
    switch moment {
    case .fin:
      ended(p, title: labels.workoutDone, hint: nil)
    case .all:
      ended(p, title: labels.allLogged, hint: labels.allLoggedHint)
    case .more:
      ended(p, title: labels.more, hint: labels.moreHint)
    case .rest:
      if let s = state.set {
        if size == .island { islandRest(s, p) }
        else if look.layout == .ring || look.rest == .ring { ringRest(s, p) }
        else if look.layout == .big { bigRest(s, p) }
        else { rest(s, p) }
      }
    case .lift, .restDone:
      if let s = state.set {
        if look.layout == .ring { ringLift(s, p, ready: moment == .restDone) }
        else if look.layout == .big { bigLift(s, p, ready: moment == .restDone) }
        else { lift(s, p, ready: moment == .restDone) }
      }
    }
  }

  // MARK: pieces

  private func name(_ s: WorkoutActivitySet, _ p: WorkoutPalette, ready: Bool) -> some View {
    Text(ready ? "\(labels.restDone) · \(s.name)" : s.name)
      .font(WorkoutFont.bold(17)).tracking(-0.17).foregroundStyle(ready ? p.success : p.text).lineLimit(1)
  }

  private func chip(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    Text(workoutSetText(s, labels)).font(WorkoutFont.bold(13)).foregroundStyle(p.muted).lineLimit(1).fixedSize()
  }

  private func next(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    Text("\(labels.next) · \(workoutSetText(s, labels))").font(WorkoutFont.semibold(14)).foregroundStyle(p.muted).lineLimit(1)
  }

  private func load(_ text: String, _ p: WorkoutPalette) -> some View {
    Text(text).font(WorkoutFont.bold(15)).foregroundStyle(p.text).lineLimit(1)
  }

  private func steppers(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    Group {
      WorkoutStepper(value: WorkoutActivityMath.number(s.weight), unit: s.unit, minus: .weight(-1), plus: .weight(1),
                     minusLabel: labels.lessWeight, plusLabel: labels.moreWeight, height: size.field, p: p)
      WorkoutStepper(value: String(s.reps), unit: labels.reps, minus: .reps(-1), plus: .reps(1),
                     minusLabel: labels.fewerReps, plusLabel: labels.moreReps, height: size.field, p: p)
    }
  }

  /// The countdown's width: a timer text takes all the room it is given, so it is sized to "1:04", or "10:00" and up.
  private func countdownWidth(_ size: CGFloat) -> CGFloat {
    (state.restLength >= 600 ? 2.9 : 2.3) * size
  }

  // MARK: moments

  private func ended(_ p: WorkoutPalette, title: String, hint: String?) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(title).font(WorkoutFont.heavy(20)).tracking(-0.4).foregroundStyle(p.text).lineLimit(1).padding(.top, size == .lock ? 8 : 0)
      if let hint { Text(hint).font(WorkoutFont.semibold(14)).foregroundStyle(p.muted).lineLimit(1) }
      WorkoutStats(state: state, labels: labels).padding(.top, size == .lock ? 10 : 6)
    }
  }

  /// The standard set: the exercise and how far through its sets you are, then weight, reps and the check.
  private func lift(_ s: WorkoutActivitySet, _ p: WorkoutPalette, ready: Bool) -> some View {
    let done = workoutDoneSets(s), of = max(1, s.of)
    return VStack(alignment: .leading, spacing: 0) {
      switch look.set {
      case .segs:
        LookSegments(done: done, of: of, p: p).padding(.top, 9)
        HStack(spacing: 8) { name(s, p, ready: ready); Spacer(minLength: 8); chip(s, p) }.padding(.top, 8)
      case .arc:
        LookArcGauge(p: p, done: done, of: of).padding(.top, 2).padding(.bottom, -10)
        HStack(spacing: 8) { name(s, p, ready: ready); Spacer(minLength: 8); chip(s, p) }
      default:
        HStack(spacing: 8) {
          name(s, p, ready: ready)
          Spacer(minLength: 8)
          if look.set == .peaks && s.num > 0 {
            LookPeaks(done: done, of: of, lit: !ready, p: p).accessibilityElement(children: .ignore).accessibilityLabel(workoutSetText(s, labels))
          } else if look.set == .ticks && s.num > 0 {
            LookTicks(done: done, of: of, p: p).accessibilityElement(children: .ignore).accessibilityLabel(workoutSetText(s, labels))
          } else {
            chip(s, p)
          }
        }
        .padding(.top, look.pad > 0 ? 4 : 9)
      }
      HStack(spacing: 8) {
        steppers(s, p)
        WorkoutLogButton(labels: labels, look: look, p: p, ready: ready, height: size.field)
      }
      .padding(.top, look.set == .segs || look.set == .arc ? 8 : 12)
    }
  }

  /// The standard rest: the countdown, the next set, the look's rest mark, then +15s and Skip.
  private func rest(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 14) {
        WorkoutCountdown(state: state, font: WorkoutFont.heavy(40), color: p.text, width: countdownWidth(40), tracking: -1.2)
        VStack(alignment: .leading, spacing: 0) { next(s, p); load(workoutLoad(s), p) }
      }
      .padding(.top, look.pad > 0 ? 6 : 10)
      if look.rest == .none {
        Color.clear.frame(height: 8)
      } else {
        LookRestBar(look: look, state: state, p: p).padding(.top, 8)
      }
      WorkoutRestButtons(labels: labels, p: p).padding(.top, 8)
    }
  }

  /// Ring (and Contours' rest): the rest draining round a ring with the countdown inside.
  private func ringRest(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    let color = look.layout == .ring ? p.training : p.accent
    return VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 8) {
        LookRing(size: 56, line: 5, color: color, rest: state) {
          WorkoutCountdown(state: state, font: WorkoutFont.heavy(14), color: p.text, width: 44, alignment: .center)
        }
        VStack(alignment: .leading, spacing: 0) { next(s, p); load("\(s.name) · \(workoutLoad(s))", p) }
      }
      .padding(.top, 12)
      WorkoutRestButtons(labels: labels, p: p).padding(.top, 8)
    }
  }

  /// Ring: the sets so far round a ring by the exercise, weight and reps under its name.
  private func ringLift(_ s: WorkoutActivitySet, _ p: WorkoutPalette, ready: Bool) -> some View {
    HStack(spacing: 10) {
      LookRing(size: 62, line: 6, color: ready ? p.success : p.training, share: ready ? 1 : workoutSetShare(s)) {
        if ready {
          Path { path in
            path.move(to: CGPoint(x: 20, y: 31))
            path.addLine(to: CGPoint(x: 28, y: 39))
            path.addLine(to: CGPoint(x: 42, y: 24))
          }
          .stroke(p.success, style: StrokeStyle(lineWidth: 4.5, lineCap: .round, lineJoin: .round))
          .frame(width: 62, height: 62)
        } else {
          Text(s.num > 0 ? "\(s.num)/\(s.of)" : String(labels.warmup.prefix(1)))
            .font(WorkoutFont.heavy(18)).foregroundStyle(p.text).lineLimit(1).minimumScaleFactor(0.6)
            .accessibilityLabel(workoutSetText(s, labels))
        }
      }
      VStack(alignment: .leading, spacing: 6) {
        name(s, p, ready: ready)
        HStack(spacing: 6) { steppers(s, p) }
      }
      WorkoutLogButton(labels: labels, look: look, p: p, ready: ready, height: size.field)
    }
    .padding(.top, 12)
  }

  /// Big type: the countdown large, a bar under it, small +15s and Skip at the right.
  private func bigRest(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .bottom, spacing: 14) {
        WorkoutCountdown(state: state, font: WorkoutFont.heavy(50), color: p.text, width: countdownWidth(50), tracking: -2)
        VStack(alignment: .leading, spacing: 0) { next(s, p); load(workoutLoad(s), p) }.padding(.bottom, 4)
      }
      .padding(.top, 10)
      LookBar(fill: LinearGradient(colors: [p.training, p.training], startPoint: .leading, endPoint: .trailing), state: state).padding(.top, 10)
      WorkoutRestButtons(labels: labels, p: p, small: true).padding(.top, 8)
    }
  }

  /// Big type: weight and reps large with round steppers, the check at the right.
  private func bigLift(_ s: WorkoutActivitySet, _ p: WorkoutPalette, ready: Bool) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      (Text(ready ? "\(labels.restDone) · \(s.name) · " : "\(s.name) · ").foregroundColor(ready ? p.success : p.text)
        + Text(workoutSetText(s, labels)).foregroundColor(p.muted))
        .font(WorkoutFont.semibold(14)).lineLimit(1)
        .padding(.top, 9)
      HStack(spacing: 0) {
        bigNumber(WorkoutActivityMath.number(s.weight), unit: s.unit, minus: .weight(-1), plus: .weight(1),
                  minusLabel: labels.lessWeight, plusLabel: labels.moreWeight, p: p)
        Spacer(minLength: 4)
        Text("×").font(WorkoutFont.bold(22)).foregroundStyle(p.muted).accessibilityHidden(true)
        Spacer(minLength: 4)
        bigNumber(String(s.reps), unit: nil, minus: .reps(-1), plus: .reps(1), minusLabel: labels.fewerReps, plusLabel: labels.moreReps, p: p)
        Spacer(minLength: 4)
        WorkoutLogButton(labels: labels, look: look, p: p, ready: ready, width: 48, height: 48)
      }
      .padding(.top, 12)
    }
  }

  private func bigNumber(_ value: String, unit: String?, minus: WorkoutControl, plus: WorkoutControl, minusLabel: String, plusLabel: String, p: WorkoutPalette) -> some View {
    HStack(spacing: 2) {
      WorkoutButton(control: minus) { roundGlyph("−", p) }.accessibilityLabel(minusLabel)
      HStack(alignment: .firstTextBaseline, spacing: 2) {
        Text(value).font(WorkoutFont.heavy(34)).tracking(-1.02).foregroundStyle(p.text)
        if let unit { Text(unit).font(WorkoutFont.semibold(12)).foregroundStyle(p.muted) }
      }
      .lineLimit(1).minimumScaleFactor(0.6)
      .accessibilityElement(children: .combine)
      WorkoutButton(control: plus) { roundGlyph("+", p) }.accessibilityLabel(plusLabel)
    }
  }

  private func roundGlyph(_ text: String, _ p: WorkoutPalette) -> some View {
    Text(text).font(WorkoutFont.semibold(17)).foregroundStyle(p.muted)
      .frame(width: 30, height: 30)
      .background(Circle().fill(Color(workoutHex: "#242527")))
      .contentShape(Circle())
  }

  /// The expanded Island's rest, which has under 110 points for its body: the countdown beside the next set and the
  /// look's rest mark, then +15s and Skip.
  private func islandRest(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    let ring = look.layout == .ring || look.rest == .ring
    return VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 12) {
        if ring {
          LookRing(size: 44, line: 4, color: look.layout == .ring ? p.training : p.accent, rest: state) {
            WorkoutCountdown(state: state, font: WorkoutFont.heavy(12), color: p.text, width: 36, alignment: .center)
          }
        } else {
          WorkoutCountdown(state: state, font: WorkoutFont.heavy(34), color: p.text, width: countdownWidth(34), tracking: -1)
        }
        VStack(alignment: .leading, spacing: 6) {
          Text("\(labels.next) · \(workoutSetText(s, labels)) · \(workoutLoad(s))").font(WorkoutFont.semibold(14)).foregroundStyle(p.muted).lineLimit(1)
          if look.layout == .big {
            LookBar(fill: LinearGradient(colors: [p.training, p.training], startPoint: .leading, endPoint: .trailing), state: state)
          } else if !ring && look.rest != .none {
            LookRestBar(look: look, state: state, p: p)
          }
        }
      }
      WorkoutRestButtons(labels: labels, p: p, height: 36).padding(.top, 10)
    }
  }
}

/// The look's backdrop: Night tint's colour and the look's mark, filling the card or the Island's body.
struct WorkoutBackdrop: View {
  let state: WorkoutState
  let look: WorkoutLook
  let moment: WorkoutMoment
  let island: Bool
  var body: some View {
    let p = WorkoutPalette(state.colors)
    ZStack {
      if look.nightTint && !island {
        LinearGradient(colors: [p.night, p.card], startPoint: .top, endPoint: .bottom)
      }
      LookDeco(look: look, p: p, state: state, resting: moment == .rest, ended: moment.ended,
               sets: state.set.map(workoutSetShare) ?? 1, island: island)
    }
    .accessibilityHidden(true)
  }
}

/// The Lock Screen card (and the banner on a phone without a Dynamic Island): 160 points tall, as the mockup draws it.
struct WorkoutLockView: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let look = WorkoutLook.of(state.look), moment = WorkoutMoment(state, stale: stale, now: now)
    VStack(alignment: .leading, spacing: 0) {
      WorkoutHeader(state: state)
      if look.pad > 0 { Color.clear.frame(height: look.pad) }
      WorkoutBody(state: state, labels: attributes.labels, moment: moment, size: .lock, look: look)
    }
    .padding(.horizontal, 16)
    .padding(.top, 12)
    .frame(maxWidth: .infinity, minHeight: 160, maxHeight: 160, alignment: .topLeading)
    .background { WorkoutBackdrop(state: state, look: look, moment: moment, island: false) }
    .clipped()
  }
}

/// The Dynamic Island, compact: left of the camera.
struct WorkoutCompactLeading: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let p = WorkoutPalette(state.colors), look = WorkoutLook.of(state.look)
    switch WorkoutMoment(state, stale: stale, now: now) {
    case .fin, .all: Circle().fill(p.success).frame(width: 9, height: 9)
    case .more: Circle().fill(p.training).frame(width: 9, height: 9)
    case .restDone: LookRing(size: 20, line: 3, color: p.success, share: 1) { EmptyView() }
    case .rest: LookRing(size: 20, line: 3, color: look.kind == .aurora ? p.accent : p.training, rest: state) { EmptyView() }
    case .lift: LookGlyph(kind: look.kind, p: p)
    }
  }
}

/// The Dynamic Island, compact: right of the camera.
struct WorkoutCompactTrailing: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let p = WorkoutPalette(state.colors), labels = attributes.labels, look = WorkoutLook.of(state.look)
    Group {
      switch WorkoutMoment(state, stale: stale, now: now) {
      case .fin: Text(labels.done).foregroundStyle(p.success)
      case .all: Text(WorkoutActivityMath.fill(labels.setsCount, ["n": String(state.sets)])).foregroundStyle(p.success)
      case .more: Text(WorkoutActivityMath.fill(labels.setsCount, ["n": String(state.sets)])).foregroundStyle(p.text)
      case .restDone: Text(labels.go).foregroundStyle(p.success)
      case .rest:
        WorkoutCountdown(state: state, font: WorkoutFont.bold(14), color: look.kind == .aurora ? p.accent : p.training,
                         width: state.restLength >= 600 ? 46 : 38, alignment: .trailing)
      case .lift:
        if let s = state.set { Text("\(WorkoutActivityMath.number(s.weight))×\(s.reps)").foregroundStyle(p.text) }
      }
    }
    .font(WorkoutFont.bold(14)).monospacedDigit().lineLimit(1)
  }
}

/// The Dynamic Island, minimal: when another app's activity shares it.
struct WorkoutMinimal: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let p = WorkoutPalette(state.colors), look = WorkoutLook.of(state.look)
    switch WorkoutMoment(state, stale: stale, now: now) {
    case .fin, .all: Circle().fill(p.success).frame(width: 11, height: 11)
    case .more: Circle().fill(p.training).frame(width: 11, height: 11)
    case .restDone: Circle().strokeBorder(p.success, lineWidth: 3.5).frame(width: 25, height: 25)
    case .rest: WorkoutCountdown(state: state, font: WorkoutFont.bold(11), color: look.kind == .aurora ? p.accent : p.training, width: 30, alignment: .center)
    case .lift: Circle().fill(p.training).frame(width: 11, height: 11)
    }
  }
}

/// The Dynamic Island, expanded: the workout on the left.
struct WorkoutExpandedLeading: View {
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let p = WorkoutPalette(state.colors)
    HStack(spacing: 7) {
      Circle().fill(p.training).frame(width: 9, height: 9)
      Text(state.title).font(WorkoutFont.bold(14)).foregroundStyle(p.text).lineLimit(1)
    }
    .frame(maxWidth: 130, alignment: .leading)
    .frame(height: 24)
  }
}

/// The Dynamic Island, expanded: the workout's time on the right.
struct WorkoutExpandedTrailing: View {
  let state: WorkoutState
  var body: some View {
    let p = WorkoutPalette(state.colors)
    WorkoutElapsed(state: state, font: WorkoutFont.bold(14), color: p.muted, width: 60).frame(height: 24)
  }
}

/// The Dynamic Island, expanded: the card's body under the camera, with the look's mark behind it.
struct WorkoutExpandedBottom: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let look = WorkoutLook.of(state.look), moment = WorkoutMoment(state, stale: stale, now: now)
    VStack(alignment: .leading, spacing: 0) {
      if look.pad > 0 { Color.clear.frame(height: look.pad - 4) }
      WorkoutBody(state: state, labels: attributes.labels, moment: moment, size: .island, look: look)
    }
    .background { WorkoutBackdrop(state: state, look: look, moment: moment, island: true) }
  }
}
