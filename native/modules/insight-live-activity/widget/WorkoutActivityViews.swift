import SwiftUI

// The Lock Screen card and the Dynamic Island views, drawn to the final mockup ("Adjust first"). Plain SwiftUI over
// the shared state, so the same views draw in the widget and in the snapshot check (render/). Buttons go through
// WorkoutButton, which the widget backs with App Intents.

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
  init(_ c: WorkoutActivityColors) {
    card = Color(workoutHex: c.card); field = Color(workoutHex: c.field); track = Color(workoutHex: c.track)
    text = Color(workoutHex: c.text); muted = Color(workoutHex: c.muted); training = Color(workoutHex: c.training)
    onTraining = Color(workoutHex: c.onTraining); success = Color(workoutHex: c.success)
    accent = Color(workoutHex: c.accent); accent2 = Color(workoutHex: c.accent2)
  }
}

/// Plus Jakarta Sans, at fixed sizes: the card has a hard 160 point height.
enum WorkoutFont {
  static func semibold(_ size: CGFloat) -> Font { .custom("PlusJakartaSans-SemiBold", fixedSize: size) }
  static func bold(_ size: CGFloat) -> Font { .custom("PlusJakartaSans-Bold", fixedSize: size) }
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
}

/// Sizes that differ between the Lock Screen and the expanded Dynamic Island.
enum WorkoutSize {
  case lock, island
  var field: CGFloat { self == .lock ? 44 : 40 }
  var button: CGFloat { self == .lock ? 40 : 36 }
  var top: CGFloat { self == .lock ? 8 : 0 }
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

/// The rest counting down.
struct WorkoutCountdown: View {
  let state: WorkoutState
  let font: Font
  let color: Color
  let width: CGFloat
  var alignment: Alignment = .leading
  var body: some View {
    Text(timerInterval: state.restStartDate...state.restEndDate, countsDown: true)
      .font(font).monospacedDigit().foregroundStyle(color)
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
        .fill(LinearGradient(colors: [p.accent, p.accent2], startPoint: .topLeading, endPoint: .bottomTrailing))
        .frame(width: 16, height: 16)
        .accessibilityHidden(true)
    }
    .frame(height: 16)
  }
}

/// Minus, the value, plus.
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
      WorkoutButton(control: minus) { glyph("minus") }.accessibilityLabel(minusLabel)
      HStack(alignment: .firstTextBaseline, spacing: 2) {
        Text(value).font(WorkoutFont.bold(19)).foregroundStyle(p.text)
        Text(unit).font(WorkoutFont.semibold(12)).foregroundStyle(p.muted)
      }
      .lineLimit(1).minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity)
      .accessibilityElement(children: .combine)
      WorkoutButton(control: plus) { glyph("plus") }.accessibilityLabel(plusLabel)
    }
    .frame(height: height)
    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(p.field))
  }

  private func glyph(_ name: String) -> some View {
    Image(systemName: name)
      .font(.system(size: 14, weight: .bold))
      .foregroundStyle(p.muted)
      .frame(width: 34, height: height)
      .contentShape(Rectangle())
  }
}

/// +15s and Skip.
struct WorkoutWideButton: View {
  let title: String
  let control: WorkoutControl
  let height: CGFloat
  let p: WorkoutPalette
  var body: some View {
    WorkoutButton(control: control) {
      Text(title).font(WorkoutFont.bold(15)).foregroundStyle(p.text)
        .frame(maxWidth: .infinity).frame(height: height)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(p.field))
    }
  }
}

/// Time, sets and weight lifted, for the finished workout and when every set is logged.
struct WorkoutStats: View {
  let state: WorkoutState
  let labels: WorkoutActivityLabels
  var body: some View {
    let p = WorkoutPalette(state.colors)
    HStack(alignment: .top, spacing: 18) {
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
      value().monospacedDigit().lineLimit(1)
      Text(label).font(WorkoutFont.semibold(12)).foregroundStyle(p.muted).lineLimit(1)
    }
    .accessibilityElement(children: .combine)
  }
}

/// Everything under the header: the moment's text and buttons.
struct WorkoutBody: View {
  let state: WorkoutState
  let labels: WorkoutActivityLabels
  let moment: WorkoutMoment
  let size: WorkoutSize

  var body: some View {
    let p = WorkoutPalette(state.colors)
    switch moment {
    case .fin:
      VStack(alignment: .leading, spacing: 0) {
        Text(labels.workoutDone).font(WorkoutFont.bold(20)).foregroundStyle(p.text).lineLimit(1)
        WorkoutStats(state: state, labels: labels).padding(.top, 10)
      }
      .padding(.top, size.top)
    case .all, .more:
      VStack(alignment: .leading, spacing: 0) {
        Text(moment == .more ? labels.more : labels.allLogged).font(WorkoutFont.bold(20)).foregroundStyle(p.text).lineLimit(1)
        Text(moment == .more ? labels.moreHint : labels.allLoggedHint).font(WorkoutFont.semibold(14)).foregroundStyle(p.muted).lineLimit(1).padding(.top, 2)
        WorkoutStats(state: state, labels: labels).padding(.top, 10)
      }
      .padding(.top, size.top)
    case .rest:
      if let s = state.set { rest(s, p) }
    case .lift, .restDone:
      if let s = state.set { lift(s, p, done: moment == .restDone) }
    }
  }

  private func rest(_ s: WorkoutActivitySet, _ p: WorkoutPalette) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .center, spacing: 12) {
        WorkoutCountdown(state: state, font: WorkoutFont.bold(34), color: p.training, width: state.restLength >= 600 ? 104 : 84)
        VStack(alignment: .leading, spacing: 7) {
          Text("\(labels.next) · \(workoutSetText(s, labels)) · \(workoutLoad(s))")
            .font(WorkoutFont.semibold(14)).foregroundStyle(p.muted).lineLimit(1)
          ProgressView(timerInterval: state.restStartDate...state.restEndDate, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
            .progressViewStyle(.linear)
            .tint(p.training)
        }
      }
      HStack(spacing: 8) {
        WorkoutWideButton(title: labels.addRest, control: .addRest, height: size.button, p: p)
        WorkoutWideButton(title: labels.skip, control: .skip, height: size.button, p: p)
      }
      .padding(.top, 12)
    }
    .padding(.top, size.top)
  }

  private func lift(_ s: WorkoutActivitySet, _ p: WorkoutPalette, done: Bool) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(done ? "\(labels.restDone) · \(s.name)" : s.name)
          .font(WorkoutFont.bold(18)).foregroundStyle(done ? p.success : p.text).lineLimit(1)
        Spacer(minLength: 0)
        Text(s.num > 0 ? "\(s.num)/\(s.of)" : labels.warmup)
          .font(WorkoutFont.semibold(14)).foregroundStyle(p.training).lineLimit(1).fixedSize()
          .accessibilityLabel(workoutSetText(s, labels))
      }
      HStack(spacing: 8) {
        WorkoutStepper(value: WorkoutActivityMath.number(s.weight), unit: s.unit, minus: .weight(-1), plus: .weight(1),
                       minusLabel: labels.lessWeight, plusLabel: labels.moreWeight, height: size.field, p: p)
        WorkoutStepper(value: String(s.reps), unit: labels.reps, minus: .reps(-1), plus: .reps(1),
                       minusLabel: labels.fewerReps, plusLabel: labels.moreReps, height: size.field, p: p)
        WorkoutButton(control: .log) {
          Image(systemName: "checkmark")
            .font(.system(size: 19, weight: .bold))
            .foregroundStyle(p.onTraining)
            .frame(width: 58, height: size.field)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(p.training))
            .overlay {
              if done {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                  .strokeBorder(p.training.opacity(0.35), lineWidth: 3)
                  .padding(-3)
              }
            }
        }
        .accessibilityLabel(labels.log)
      }
      .padding(.top, 10)
    }
    .padding(.top, size.top)
  }
}

/// The Lock Screen card (and the banner on a phone without a Dynamic Island).
struct WorkoutLockView: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      WorkoutHeader(state: state)
      WorkoutBody(state: state, labels: attributes.labels, moment: WorkoutMoment(state, stale: stale, now: now), size: .lock)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
  }
}

/// The Dynamic Island, compact: left of the camera.
struct WorkoutCompactLeading: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let p = WorkoutPalette(state.colors)
    switch WorkoutMoment(state, stale: stale, now: now) {
    case .fin, .all: Circle().fill(p.success).frame(width: 9, height: 9)
    case .more: Circle().fill(p.training).frame(width: 9, height: 9)
    case .restDone: Text(attributes.labels.go).font(WorkoutFont.bold(14)).foregroundStyle(p.success)
    case .rest: Text(attributes.labels.rest).font(WorkoutFont.bold(14)).foregroundStyle(p.muted)
    case .lift: Circle().fill(p.training).frame(width: 9, height: 9)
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
    let p = WorkoutPalette(state.colors), labels = attributes.labels
    Group {
      switch WorkoutMoment(state, stale: stale, now: now) {
      case .fin: Text(labels.done).foregroundStyle(p.success)
      case .all: Text(WorkoutActivityMath.fill(labels.setsCount, ["n": String(state.sets)])).foregroundStyle(p.success)
      case .more: Text(WorkoutActivityMath.fill(labels.setsCount, ["n": String(state.sets)])).foregroundStyle(p.text)
      case .restDone: Text(WorkoutActivityMath.clock(0)).foregroundStyle(p.success)
      case .rest: WorkoutCountdown(state: state, font: WorkoutFont.bold(14), color: p.training, width: state.restLength >= 600 ? 46 : 38, alignment: .trailing)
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
    let p = WorkoutPalette(state.colors)
    switch WorkoutMoment(state, stale: stale, now: now) {
    case .fin, .all: Circle().fill(p.success).frame(width: 11, height: 11)
    case .more: Circle().fill(p.training).frame(width: 11, height: 11)
    case .restDone: Circle().strokeBorder(p.success, lineWidth: 3.5).frame(width: 25, height: 25)
    case .rest: WorkoutCountdown(state: state, font: WorkoutFont.bold(11), color: p.training, width: 30, alignment: .center)
    case .lift: Circle().fill(p.training).frame(width: 11, height: 11)
    }
  }
}

/// The Dynamic Island, expanded: the exercise on the left.
struct WorkoutExpandedLeading: View {
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    let p = WorkoutPalette(state.colors), moment = WorkoutMoment(state, stale: stale, now: now)
    HStack(spacing: 7) {
      Circle().fill(p.training).frame(width: 9, height: 9)
      Text(moment == .fin || moment == .all || moment == .more ? state.title : state.set?.short ?? state.title)
        .font(WorkoutFont.bold(14)).foregroundStyle(p.text).lineLimit(1)
    }
    .frame(maxWidth: 110, alignment: .leading)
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

/// The Dynamic Island, expanded: the card's body under the camera.
struct WorkoutExpandedBottom: View {
  let attributes: WorkoutActivityAttributes
  let state: WorkoutState
  let stale: Bool
  var now = Date()
  var body: some View {
    WorkoutBody(state: state, labels: attributes.labels, moment: WorkoutMoment(state, stale: stale, now: now), size: .island)
  }
}
