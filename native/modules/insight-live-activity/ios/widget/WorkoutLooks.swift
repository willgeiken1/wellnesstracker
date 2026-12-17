import SwiftUI

// The fifteen looks of the workout's Live Activity (the Dec 6 mockup, lastyles.js): five for each Home map setting, all
// with the same information and controls. The card is always dark and the Island always black. Shapes are Paths in the
// palette's Dark colours; a rest drains with the system's own timer (a linear ProgressView used as a mask over the shape,
// or a circular one for rings), so it keeps running with the app closed. Nothing else moves.
//   Ridgeline map: Horizon, Summits, Far ranges, Goal tick, Ridge rule
//   Aurora map: Limb, Airglow edge, Limb gauge, Contours, Night tint
//   Map off (Basic): Classic, Ring, Big type, Segments, Accent edge

/// Which five looks are on offer: the Home map's setting, or Basic when the map is off or hidden.
enum WorkoutLookCase: String { case ridge, aurora, basic }

/// One look: the mark it draws on the card, how it shows the sets and the rest, and its layout.
struct WorkoutLook: Equatable {
  enum Deco { case none, horizon, rule, ranges, limb, edge, contours, night, accent }
  enum SetMark { case chip, peaks, ticks, arc, segs }
  enum RestMark { case none, ridge, tick, arc, grad, air, ring, training }
  enum Layout { case standard, ring, big }
  var kind: WorkoutLookCase
  var deco: Deco = .none
  var set: SetMark = .chip
  var rest: RestMark = .training
  var layout: Layout = .standard
  /// The log check in the airglow gradient (Contours).
  var airCheck = false
  /// The globe's night colour behind the card (Night tint).
  var nightTint = false
  /// Room under the header for the look's mark (Ridge rule).
  var pad: CGFloat = 0

  /// Each case's pick on a fresh install: Ridge rule, Airglow edge, Accent edge.
  static let defaults: [WorkoutLookCase: Int] = [.ridge: 4, .aurora: 1, .basic: 4]

  static func of(_ look: WorkoutActivityLook?) -> WorkoutLook {
    let kind = WorkoutLookCase(rawValue: look?.kind ?? "") ?? .aurora
    let all = options(kind)
    let fallback = defaults[kind] ?? 0
    let pick = look?.pick ?? fallback
    return all[pick >= 0 && pick < all.count ? pick : fallback]
  }

  static func options(_ kind: WorkoutLookCase) -> [WorkoutLook] {
    switch kind {
    case .ridge:
      return [
        WorkoutLook(kind: kind, deco: .horizon, rest: .none),
        WorkoutLook(kind: kind, set: .peaks, rest: .ridge),
        WorkoutLook(kind: kind, deco: .ranges, rest: .grad),
        WorkoutLook(kind: kind, set: .ticks, rest: .tick),
        WorkoutLook(kind: kind, deco: .rule, rest: .none, pad: 9),
      ]
    case .aurora:
      return [
        WorkoutLook(kind: kind, deco: .limb, rest: .none),
        WorkoutLook(kind: kind, deco: .edge, rest: .air),
        WorkoutLook(kind: kind, set: .arc, rest: .arc),
        WorkoutLook(kind: kind, deco: .contours, rest: .ring, airCheck: true),
        WorkoutLook(kind: kind, deco: .night, rest: .air, nightTint: true),
      ]
    case .basic:
      return [
        WorkoutLook(kind: kind),
        WorkoutLook(kind: kind, layout: .ring),
        WorkoutLook(kind: kind, layout: .big),
        WorkoutLook(kind: kind, set: .segs),
        WorkoutLook(kind: kind, deco: .accent),
      ]
    }
  }
}

/// #RRGGBB mixing as the mockup does it: `t` of the way from `a` to `b`, each channel rounded.
enum WorkoutHex {
  static func mix(_ a: String, _ b: String, _ t: Double) -> String {
    let x = channels(a), y = channels(b)
    let out = (0..<3).map { i -> Int in Int((Double(x[i]) + Double(y[i] - x[i]) * t).rounded()) }
    return String(format: "#%02X%02X%02X", out[0], out[1], out[2])
  }
  static func channels(_ hex: String) -> [Int] {
    let digits = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    let value = Int(UInt64(digits, radix: 16) ?? 0)
    return [(value >> 16) & 0xFF, (value >> 8) & 0xFF, value & 0xFF]
  }
}

/// The shapes, worked out as in the mockup so the app's preview and the widget draw the same lines.
enum LookShape {
  /// A ridge across `width`, its foot at `base`, rising up to `amp` (ridgePts).
  static func ridge(width w: CGFloat, base: CGFloat, amp: CGFloat, seed: Double, step: CGFloat = 4) -> [CGPoint] {
    var out: [CGPoint] = []
    var x: CGFloat = -4
    while x <= w + 4 {
      let t = Double(x / max(1, w))
      let a: Double = 0.55 * peak(t * 4.1 + seed, 1.6)
      let b: Double = 0.3 * peak(t * 9.3 + seed * 2.1, 2)
      let c: Double = 0.15 * (0.5 + 0.5 * sin(t * 21 + seed * 0.7))
      out.append(CGPoint(x: x, y: base - amp * CGFloat(a + b + c)))
      x += step
    }
    return out
  }

  static func peak(_ v: Double, _ e: Double) -> Double { pow(1 - abs(sin(v)), e) }

  /// The highest point (the first, where two are as high).
  static func top(_ points: [CGPoint]) -> CGPoint {
    var best = points.first ?? .zero
    for q in points where q.y < best.y { best = q }
    return best
  }

  static func line(_ points: [CGPoint]) -> Path {
    var path = Path()
    path.addLines(points)
    return path
  }

  /// The points under a line, closed along the bottom (`h`).
  static func area(_ points: [CGPoint], width w: CGFloat, bottom h: CGFloat) -> Path {
    var path = Path()
    path.addLines(points)
    path.addLine(to: CGPoint(x: w + 4, y: h))
    path.addLine(to: CGPoint(x: -4, y: h))
    path.closeSubpath()
    return path
  }

  /// The top of a circle of radius `r` whose top sits at `top`, from `x0` to `x1`, drawn in a box `scale` times wider
  /// than the units it is worked out in (the mockup stretches these to the card's width).
  static func arc(r: CGFloat, centerX cx: CGFloat, top: CGFloat, from x0: CGFloat, to x1: CGFloat, scale: CGFloat = 1) -> [CGPoint] {
    let cy = top + r
    var out: [CGPoint] = []
    var x = x0
    while x < x1 {
      out.append(CGPoint(x: x * scale, y: cy - (r * r - (x - cx) * (x - cx)).squareRoot()))
      x += 2
    }
    out.append(CGPoint(x: x1 * scale, y: cy - (r * r - (x1 - cx) * (x1 - cx)).squareRoot()))
    return out
  }
}

extension WorkoutPalette {
  /// Training, food and sleep, left to right: the Ridgeline's colours.
  var ridgeGradient: LinearGradient { LinearGradient(colors: [training, food, sleep], startPoint: .leading, endPoint: .trailing) }
  /// Orchid to violet: the Aurora's airglow.
  var airGradient: LinearGradient { LinearGradient(colors: [accent, air2], startPoint: .leading, endPoint: .trailing) }
}

/// The rest still to go as a mask: opaque from the leading edge (the bottom, when `vertical`) to the share of the rest
/// that is left. The system's own timer moves it, so it drains with the app closed.
struct RestMask: View {
  let state: WorkoutState
  var vertical = false
  var body: some View {
    GeometryReader { g in
      let length = vertical ? g.size.height : g.size.width
      let thick = vertical ? g.size.width : g.size.height
      ProgressView(timerInterval: state.restStartDate...state.restEndDate, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
        .progressViewStyle(.linear)
        .tint(.white)
        .frame(width: length)
        .scaleEffect(x: 1, y: max(1, (thick + 8) / 3), anchor: .center)
        .frame(width: length, height: thick)
        .rotationEffect(.degrees(vertical ? -90 : 0))
        .frame(width: g.size.width, height: g.size.height)
    }
  }
}

extension View {
  /// Drains with the rest when `state` is given; drawn whole otherwise.
  @ViewBuilder func draining(_ state: WorkoutState?, vertical: Bool = false) -> some View {
    if let state { self.mask { RestMask(state: state, vertical: vertical) } } else { self }
  }
}

/// A ridge line in the pillar colours (or the airglow), with its soft glow and, when whole, a lit summit (ridgeLine).
struct LookRidgeLine: View {
  let points: [CGPoint]
  let p: WorkoutPalette
  var width: CGFloat = 1.5
  var glow: Double = 0.5
  var summit = false
  /// The rest it drains with, or nil to draw it whole.
  var rest: WorkoutState? = nil
  var body: some View {
    let path = LookShape.line(points)
    ZStack(alignment: .topLeading) {
      if rest != nil { path.stroke(Color.white.opacity(0.1), lineWidth: width) }
      ZStack(alignment: .topLeading) {
        path.stroke(p.ridgeGradient, lineWidth: 3).opacity(glow).blur(radius: 2.5)
        path.stroke(p.ridgeGradient, style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
      }
      .draining(rest)
      if summit && rest == nil {
        let s = LookShape.top(points)
        Circle().stroke(p.food.opacity(0.45), lineWidth: 0.8).frame(width: 12, height: 12).position(s)
        Circle().fill(p.food).frame(width: 5.2, height: 5.2).position(s)
      }
    }
  }
}

/// The look's mark across the whole card (or the expanded Island's body), behind the text and controls.
struct LookDeco: View {
  let look: WorkoutLook
  let p: WorkoutPalette
  let state: WorkoutState
  /// A rest is counting down: the mark drains with it.
  let resting: Bool
  /// No set left to show (all logged or finished).
  let ended: Bool
  /// Working sets done of this exercise, as a share (0 to 1).
  let sets: Double
  /// Drawn in the expanded Island rather than on the Lock Screen card.
  let island: Bool

  var body: some View {
    GeometryReader { g in
      let w = g.size.width, h = g.size.height
      let rest: WorkoutState? = resting ? state : nil
      ZStack(alignment: .topLeading) {
        switch look.deco {
        case .none:
          EmptyView()
        case .horizon:
          LookRidgeLine(points: LookShape.ridge(width: w, base: h - 6, amp: 11, seed: 1.1), p: p, glow: 0.45, summit: true, rest: rest)
        case .rule:
          // Under the header on the card; at the top of the Island's body, which starts below its own top line.
          LookRidgeLine(points: LookShape.ridge(width: w, base: island ? 4 : 38, amp: 7, seed: 3.3), p: p, width: 1.2, glow: 0.35, rest: rest)
        case .ranges:
          ranges(w, h)
        case .limb:
          limb(w, h, lift: 10, rest: rest)
        case .edge:
          VStack(spacing: 0) {
            LinearGradient(colors: [p.accent.opacity(0.16), p.accent.opacity(0)], startPoint: .top, endPoint: .bottom).frame(height: 40)
            Spacer(minLength: 0)
          }
          Rectangle().fill(p.airGradient).frame(width: w, height: 1.5)
        case .contours:
          if !ended && !resting { contours(w, h) }
        case .night:
          ForEach(Array([(h * 1.3, 0.07), (h * 0.9, 0.05)].enumerated()), id: \.offset) { _, q in
            Ellipse().stroke(p.air.opacity(q.1), lineWidth: 1)
              .frame(width: w * 1.8, height: q.0 * 2)
              .position(x: w / 2, y: h + q.0 * 0.55)
          }
        case .accent:
          accent(h)
        }
      }
      .frame(width: w, height: h, alignment: .topLeading)
    }
  }

  /// Two faint ranges fading into the top right corner.
  private func ranges(_ w: CGFloat, _ h: CGFloat) -> some View {
    let a = LookShape.ridge(width: w, base: 40, amp: 22, seed: 2.2)
    let b = LookShape.ridge(width: w, base: 48, amp: 16, seed: 4.1)
    return ZStack(alignment: .topLeading) {
      fade(LookShape.area(a, width: w, bottom: h), h)
      fade(LookShape.area(b, width: w, bottom: h), h)
      LookShape.line(a).stroke(p.sleep.opacity(0.4), lineWidth: 1)
      LookShape.line(b).stroke(p.training.opacity(0.4), lineWidth: 1)
    }
    .mask(LinearGradient(stops: [.init(color: .clear, location: 0.4), .init(color: .white, location: 1)], startPoint: .leading, endPoint: .trailing))
  }

  /// The sleep colour at 14 percent at the top of the area, gone 22 percent of the way down it.
  private func fade(_ area: Path, _ h: CGFloat) -> some View {
    let box = area.boundingRect
    let y0 = box.minY / max(1, h), y1 = (box.minY + box.height * 0.22) / max(1, h)
    return area.fill(LinearGradient(colors: [p.sleep.opacity(0.14), p.sleep.opacity(0)], startPoint: UnitPoint(x: 0.5, y: y0), endPoint: UnitPoint(x: 0.5, y: y1)))
  }

  /// The globe's edge along the bottom with a soft glow; the night side below it.
  private func limb(_ w: CGFloat, _ h: CGFloat, lift: CGFloat, rest: WorkoutState?) -> some View {
    let points = LookShape.arc(r: 620, centerX: w / 2, top: h - lift, from: -6, to: w + 6)
    let edge = LookShape.line(points)
    var night = Path()
    night.addLines(points)
    night.addLine(to: CGPoint(x: w + 6, y: h))
    night.addLine(to: CGPoint(x: -6, y: h))
    night.closeSubpath()
    return ZStack(alignment: .topLeading) {
      EllipticalGradient(colors: [p.accent.opacity(0.22), p.accent.opacity(0)], center: .bottom, startRadiusFraction: 0, endRadiusFraction: 0.7)
        .frame(width: w, height: lift + 46)
        .offset(y: h - lift - 46)
      night.fill(Color(workoutHex: "#0C0B10"))
      if rest != nil { edge.stroke(Color.white.opacity(0.1), lineWidth: 1.5) }
      ZStack(alignment: .topLeading) {
        edge.stroke(p.airGradient, lineWidth: 4).opacity(0.55).blur(radius: 3)
        edge.stroke(p.airGradient, style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
      }
      .draining(rest)
    }
  }

  /// Faint contours rippling out from the log check.
  private func contours(_ w: CGFloat, _ h: CGFloat) -> some View {
    let cx = w - (island ? 51 : 45), cy = h - (island ? 41 : 43)
    return ZStack(alignment: .topLeading) {
      ForEach(0..<4, id: \.self) { i in
        Ellipse()
          .stroke((i % 2 == 1 ? p.air2 : p.accent).opacity(0.22 - Double(i) * 0.045), lineWidth: 1)
          .frame(width: CGFloat(42 + i * 15) * 2, height: CGFloat(26 + i * 9) * 2)
          .position(x: cx, y: cy)
      }
    }
  }

  /// A thin coral edge on the left that fills with the sets and drains with the rest.
  private func accent(_ h: CGFloat) -> some View {
    ZStack(alignment: .bottomLeading) {
      Rectangle().fill(Color.white.opacity(0.08)).frame(width: 3, height: h)
      if resting {
        Rectangle().fill(p.training).frame(width: 3, height: h).draining(state, vertical: true)
      } else {
        Rectangle().fill(p.training).frame(width: 3, height: h * CGFloat(ended ? 1 : sets))
      }
    }
    .frame(width: 3, height: h, alignment: .bottomLeading)
  }
}

/// Each set a small peak by the exercise; logged sets light their summit, the next one is marked (Summits).
struct LookPeaks: View {
  let done: Int
  let of: Int
  let lit: Bool
  let p: WorkoutPalette
  var body: some View {
    let dim = Color(workoutHex: "#4A4B4E")
    ZStack(alignment: .topLeading) {
      ForEach(0..<max(1, of), id: \.self) { i in
        let a = CGFloat(i * 16 + 1), m = a + 8
        LookShape.line([CGPoint(x: a, y: 14), CGPoint(x: m, y: 3), CGPoint(x: a + 16, y: 14)])
          .stroke(i < done ? p.food : dim, style: StrokeStyle(lineWidth: 1.6, lineJoin: .round))
        if i < done {
          Circle().fill(p.food).frame(width: 4, height: 4).position(x: m, y: 3)
        }
        if i == done && lit {
          LookShape.line([CGPoint(x: m, y: 5), CGPoint(x: m, y: 14)])
            .stroke(p.accent, style: StrokeStyle(lineWidth: 1, dash: [1.5, 2]))
          LookShape.line([CGPoint(x: m - 3, y: 3), CGPoint(x: m + 3, y: 3)])
            .stroke(p.accent, style: StrokeStyle(lineWidth: 1.3, lineCap: .round))
        }
      }
    }
    .frame(width: CGFloat(max(1, of) * 16 + 2), height: 16, alignment: .topLeading)
    // One element: the card names it "Set 3 of 4" where it is placed.
    .accessibilityElement(children: .ignore)
  }
}

/// A tick rail: logged sets in the training colour, the next one tall and white (Goal tick).
struct LookTicks: View {
  let done: Int
  let of: Int
  let p: WorkoutPalette
  var body: some View {
    HStack(alignment: .bottom, spacing: 5) {
      ForEach(0..<max(1, of), id: \.self) { i in
        RoundedRectangle(cornerRadius: 1)
          .fill(i < done ? p.training : i == done ? p.text : Color(workoutHex: "#3A3B3E"))
          .frame(width: 2, height: i == done ? 14 : 10)
      }
    }
    .fixedSize()
    // One element: the card names it "Set 3 of 4" where it is placed.
    .accessibilityElement(children: .ignore)
  }
}

/// A segmented set track under the header (Segments).
struct LookSegments: View {
  let done: Int
  let of: Int
  let p: WorkoutPalette
  var body: some View {
    HStack(spacing: 4) {
      ForEach(0..<max(1, of), id: \.self) { i in
        Capsule().fill(i < done ? p.training : i == done ? p.accent : Color(workoutHex: "#2A2B2E")).frame(height: 4)
      }
    }
    .accessibilityHidden(true)
  }
}

/// The curved gauge of the Aurora's limb, 300 units wide stretched to the card and 30 tall: the sets as segments, or the
/// rest draining along it (arcGauge).
struct LookArcGauge: View {
  let p: WorkoutPalette
  var done = 0
  var of = 0
  /// The rest it drains with; nil draws the sets.
  var rest: WorkoutState? = nil
  var body: some View {
    GeometryReader { g in
      let k = g.size.width / 300
      ZStack(alignment: .topLeading) {
        if let rest {
          let whole = LookShape.line(LookShape.arc(r: 520, centerX: 150, top: 26, from: 2, to: 298, scale: k))
          whole.stroke(Color.white.opacity(0.12), style: StrokeStyle(lineWidth: 2.4, lineCap: .round))
          whole.stroke(p.airGradient, style: StrokeStyle(lineWidth: 2.4, lineCap: .round)).draining(rest)
        } else {
          let count = max(1, of)
          let gap: CGFloat = 6
          let seg = (296 - gap * CGFloat(count - 1)) / CGFloat(count)
          ForEach(0..<count, id: \.self) { i in
            let a = 2 + CGFloat(i) * (seg + gap)
            LookShape.line(LookShape.arc(r: 520, centerX: 150, top: 26, from: a, to: a + seg, scale: k))
              .stroke(i < done ? p.accent : i == done ? p.air2.opacity(0.7) : Color.white.opacity(0.12), style: StrokeStyle(lineWidth: 2.4, lineCap: .round))
          }
        }
      }
    }
    .frame(height: 30)
    .clipped()
    .accessibilityHidden(true)
  }
}

/// How the rest shows under the countdown, for the looks whose card mark does not drain itself.
struct LookRestBar: View {
  let look: WorkoutLook
  let state: WorkoutState
  let p: WorkoutPalette
  var body: some View {
    switch look.rest {
    case .none, .ring:
      EmptyView()
    case .ridge:
      // A small ridge, 300 by 16, stretched to the card.
      GeometryReader { g in
        let k = g.size.width / 300
        let line = LookShape.line(LookShape.ridge(width: 300, base: 13, amp: 10, seed: 0.9).map { CGPoint(x: $0.x * k, y: $0.y) })
        ZStack(alignment: .topLeading) {
          line.stroke(Color.white.opacity(0.12), lineWidth: 2)
          line.stroke(p.ridgeGradient, style: StrokeStyle(lineWidth: 2, lineCap: .round)).draining(state)
        }
      }
      .frame(height: 16)
      .accessibilityHidden(true)
    case .tick:
      // A rail with Home's goal tick where the rest ends.
      GeometryReader { g in
        let k = g.size.width / 300
        ZStack(alignment: .topLeading) {
          LookShape.line([CGPoint(x: 1 * k, y: 12), CGPoint(x: 298 * k, y: 12)]).stroke(Color.white.opacity(0.12), style: StrokeStyle(lineWidth: 2, lineCap: .round))
          LookShape.line([CGPoint(x: 1 * k, y: 12), CGPoint(x: 298 * k, y: 12)]).stroke(p.training, style: StrokeStyle(lineWidth: 2, lineCap: .round)).draining(state)
          LookShape.line([CGPoint(x: 298 * k, y: 4), CGPoint(x: 298 * k, y: 12)]).stroke(p.muted, lineWidth: 1)
          LookShape.line([CGPoint(x: 292 * k, y: 3.5), CGPoint(x: 298.5 * k, y: 3.5)]).stroke(p.muted, lineWidth: 1.4)
        }
      }
      .frame(height: 18)
      .accessibilityHidden(true)
    case .arc:
      LookArcGauge(p: p, rest: state)
    case .grad:
      LookBar(fill: p.ridgeGradient, state: state)
    case .air:
      LookBar(fill: p.airGradient, state: state)
    case .training:
      LookBar(fill: LinearGradient(colors: [p.training, p.training], startPoint: .leading, endPoint: .trailing), state: state)
    }
  }
}

/// A 5 point bar on a faint track, draining with the rest.
struct LookBar: View {
  let fill: LinearGradient
  let state: WorkoutState
  var body: some View {
    ZStack(alignment: .leading) {
      Capsule().fill(Color.white.opacity(0.08))
      Capsule().fill(fill).draining(state)
    }
    .frame(height: 5)
    .accessibilityHidden(true)
  }
}

/// A ring: the rest draining (the system's live timer), or a share drawn still.
struct LookRing<Inner: View>: View {
  let size: CGFloat
  let line: CGFloat
  let color: Color
  /// The rest it drains with; nil draws `share`.
  var rest: WorkoutState? = nil
  var share: Double = 1
  @ViewBuilder var inner: () -> Inner
  var body: some View {
    ZStack {
      if let rest {
        // The system draws this ring and its own track at a line width of its choosing, which no modifier sets, so no
        // track of ours goes under it: two tracks of different widths would show as a double edge.
        ProgressView(timerInterval: rest.restStartDate...rest.restEndDate, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
          .progressViewStyle(.circular)
          .tint(color)
          .frame(width: size, height: size)
      } else {
        Circle().stroke(Color(workoutHex: "#2C2C2F"), lineWidth: line).padding(line / 2)
        Circle().trim(from: 0, to: CGFloat(max(0, min(1, share))))
          .stroke(color, style: StrokeStyle(lineWidth: line, lineCap: .round))
          .rotationEffect(.degrees(-90))
          .padding(line / 2)
      }
      inner()
    }
    .frame(width: size, height: size)
  }
}

/// The compact Island's mark while lifting: a small ridge, the limb, or a plain dot.
struct LookGlyph: View {
  let kind: WorkoutLookCase
  let p: WorkoutPalette
  var body: some View {
    switch kind {
    case .ridge:
      ZStack(alignment: .topLeading) {
        LookShape.line([CGPoint(x: 1, y: 12), CGPoint(x: 6, y: 6), CGPoint(x: 9, y: 9), CGPoint(x: 13, y: 3), CGPoint(x: 17, y: 8), CGPoint(x: 19, y: 6), CGPoint(x: 23, y: 12)])
          .stroke(p.ridgeGradient, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
        Circle().fill(p.food).frame(width: 4, height: 4).position(x: 13, y: 3)
      }
      .frame(width: 24, height: 14, alignment: .topLeading)
      .accessibilityHidden(true)
    case .aurora:
      // The arc from (1, 12) to (23, 12) on a circle of radius 26.
      let top: CGFloat = 12 + CGFloat(26 * 26 - 11 * 11).squareRoot() - 26
      ZStack(alignment: .topLeading) {
        LookShape.line(LookShape.arc(r: 26, centerX: 12, top: top, from: 1, to: 23))
          .stroke(p.airGradient, style: StrokeStyle(lineWidth: 2.2, lineCap: .round))
        Circle().fill(p.air).frame(width: 3.6, height: 3.6).position(x: 12, y: 5.2)
      }
      .frame(width: 24, height: 14, alignment: .topLeading)
      .accessibilityHidden(true)
    case .basic:
      Circle().fill(p.training).frame(width: 9, height: 9)
    }
  }
}

/// The log check (✓), drawn as the mockup's path.
struct LookCheckMark: View {
  let color: Color
  var size: CGFloat = 22
  var body: some View {
    Path { path in
      path.move(to: CGPoint(x: 5, y: 12.5))
      path.addLine(to: CGPoint(x: 9.5, y: 17))
      path.addLine(to: CGPoint(x: 19, y: 7.5))
    }
    .stroke(color, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
    .frame(width: 24, height: 24)
    .scaleEffect(size / 24)
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}
