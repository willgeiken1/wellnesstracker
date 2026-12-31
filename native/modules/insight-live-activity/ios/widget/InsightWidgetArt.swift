import SwiftUI

// The pictures the Home Screen and Lock Screen widgets draw: Landscape's hills, climb and lake, and Ridge rule's line.
// Ported from the approved mockup (insight-widgets/source/widgets.js). Shapes only, so they draw the same in the widget
// and in the drawing check (render/). Sizes are points on a widget 158 tall; `u` scales them to the widget's real size.

/// The colours of one widget, for the app's own look or for a Home Screen the person tinted, where iOS keeps only how
/// strong each colour is: there the fills are light tints instead of solid colours.
struct InsightPalette {
  let c: InsightWidgetColors
  let dark: Bool
  let tinted: Bool

  func hex(_ h: String) -> Color { Color(workoutHex: h) }
  var top: Color { hex(c.top) }
  var bottom: Color { hex(c.bottom) }
  var flat: Color { hex(c.flat) }
  var field: Color { tinted ? Color.white.opacity(0.18) : hex(c.field) }
  var track: Color { tinted ? Color.white.opacity(0.22) : hex(c.track) }
  var dim: Color { tinted ? Color.white.opacity(0.4) : hex(c.dim) }
  var text: Color { tinted ? .white : hex(c.text) }
  var muted: Color { tinted ? Color.white.opacity(0.72) : hex(c.muted) }
  /// Muted text over the lake.
  var onWater: Color { tinted ? Color.white.opacity(0.8) : hex(WorkoutHex.mix(c.muted, c.text, dark ? 0.45 : 0.25)) }
  /// A little of a colour over the card.
  func tone(_ h: String, _ k: Double) -> Color { tinted ? Color.white.opacity(k) : hex(WorkoutHex.mix(c.bottom, h, k)) }
  /// A colour lifted toward white in the dark; as it is in the light.
  func lit(_ h: String, _ k: Double) -> Color { tinted ? .white : dark ? hex(WorkoutHex.mix(h, "#FFFFFF", k)) : hex(h) }
  func solid(_ h: String) -> Color { tinted ? .white : hex(h) }
  /// A filled button and what stands on it.
  func fill(_ h: String) -> Color { tinted ? Color.white.opacity(0.26) : hex(h) }
  var on: Color { tinted ? .white : hex(c.on) }
}

enum InsightIcon: String {
  case plus, check, undo, play, meal, barcode, drop, weight, glass, bottle, tumbler, jug

  /// The app's icons on their 24 grid, as absolute moves, lines and curves.
  var data: String {
    switch self {
    case .plus: return "M12 5.5L12 18.5M5.5 12L18.5 12"
    case .check: return "M5 12.5L9.5 17L19 7.5"
    case .undo: return "M8.5 5L4.5 9L8.5 13M4.5 9L14 9C16.9 9 19.25 11.35 19.25 14.25C19.25 17.15 16.9 19.5 14 19.5L9 19.5"
    case .play: return "M8 5.5L8 18.5L18.5 12Z"
    case .meal: return "M5.5 13C5.5 16.59 8.41 19.5 12 19.5C15.59 19.5 18.5 16.59 18.5 13C18.5 9.41 15.59 6.5 12 6.5C8.41 6.5 5.5 9.41 5.5 13ZM9 13C9 14.66 10.34 16 12 16C13.66 16 15 14.66 15 13C15 11.34 13.66 10 12 10C10.34 10 9 11.34 9 13ZM3 4L3 8.5M3 8.5L3 20M21 4C19.6 4.8 19 6.6 19 9L21 9M21 9L21 20"
    case .barcode: return "M4 7L4 5.5C4 4.67 4.67 4 5.5 4L7 4M17 4L18.5 4C19.33 4 20 4.67 20 5.5L20 7M20 17L20 18.5C20 19.33 19.33 20 18.5 20L17 20M7 20L5.5 20C4.67 20 4 19.33 4 18.5L4 17M7.5 8L7.5 16M10.5 8L10.5 16M13 8L13 16M16.5 8L16.5 16"
    case .drop: return "M12 3C9.5 6.25 5.5 9.75 5.5 14C5.5 17.59 8.41 20.5 12 20.5C15.59 20.5 18.5 17.59 18.5 14C18.5 9.75 14.5 6.25 12 3Z"
    case .weight: return "M5.75 14.25C5.75 17.7 8.55 20.5 12 20.5C15.45 20.5 18.25 17.7 18.25 14.25C18.25 10.8 15.45 8 12 8C8.55 8 5.75 10.8 5.75 14.25ZM8.75 8.9L8 6.25C7.84 5.64 7.98 4.99 8.37 4.5C8.77 4.01 9.37 3.73 10 3.75L14 3.75C14.63 3.73 15.23 4.01 15.63 4.5C16.02 4.99 16.16 5.64 16 6.25L15.25 8.9"
    case .glass: return "M6 4L18 4L16.4 19.6C16.3 20.4 15.61 21.01 14.8 21L9.2 21C8.39 21.01 7.7 20.4 7.6 19.6ZM6.7 10.5L17.3 10.5"
    case .bottle: return "M10 2.75L14 2.75L14 5.25L10 5.25ZM10 5.25C10 6.85 7.25 7.65 7.25 10L7.25 19.5C7.25 20.4 7.95 21.25 9 21.25L15 21.25C16 21.25 16.75 20.4 16.75 19.5L16.75 10C16.75 7.65 14 6.85 14 5.25M7.25 12.5L16.75 12.5M7.25 16.5L16.75 16.5"
    case .tumbler: return "M5.75 7.25L18.25 7.25M6.5 7.25C6.5 5.75 7.4 4.75 8.9 4.75L15.1 4.75C16.6 4.75 17.5 5.75 17.5 7.25M6.75 7.25L7.9 19.7C7.98 20.52 8.67 21.15 9.5 21.15L14.5 21.15C15.33 21.15 16.02 20.52 16.1 19.7L17.25 7.25M13.5 4.75L15.25 1.75"
    case .jug: return "M9.25 2.75L14.75 2.75L14.75 5.5L9.25 5.5ZM8 5.5L16 5.5C17.1 5.5 18 6.4 18 7.5L18 19.5C18 20.47 17.22 21.25 16.25 21.25L7.75 21.25C6.78 21.25 6 20.47 6 19.5L6 7.5C6 6.4 6.9 5.5 8 5.5ZM6 10.5L8.75 10.5M6 13.75L8.75 13.75M6 17L8.75 17"
    }
  }
}

/// An icon's path, scaled to the shape's width.
struct InsightIconShape: Shape {
  let icon: InsightIcon
  func path(in rect: CGRect) -> Path {
    var path = Path(), numbers: [CGFloat] = [], op: Character = " "
    let k = rect.width / 24
    func point(_ i: Int) -> CGPoint { CGPoint(x: rect.minX + numbers[i] * k, y: rect.minY + numbers[i + 1] * k) }
    func flush() {
      switch op {
      case "M" where numbers.count >= 2: path.move(to: point(0))
      case "L" where numbers.count >= 2: path.addLine(to: point(0))
      case "C":
        var i = 0
        while i + 5 < numbers.count { path.addCurve(to: point(i + 4), control1: point(i), control2: point(i + 2)); i += 6 }
      case "Z": path.closeSubpath()
      default: break
      }
      numbers = []
    }
    var word = ""
    func number() { if let v = Double(word) { numbers.append(CGFloat(v)) }; word = "" }
    for ch in icon.data {
      if ch.isLetter { number(); flush(); op = ch } else if ch == " " { number() } else { word.append(ch) }
    }
    number(); flush()
    return path
  }
}

struct InsightIconView: View {
  let icon: InsightIcon
  let size: CGFloat
  let color: Color
  var width: CGFloat = 1.75
  var body: some View {
    Group {
      if icon == .play { InsightIconShape(icon: icon).fill(color) }
      else { InsightIconShape(icon: icon).stroke(color, style: StrokeStyle(lineWidth: width * size / 24, lineCap: .round, lineJoin: .round)) }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

/// A line through points, and the area under it down to `floor`.
private func line(_ points: [CGPoint]) -> Path {
  Path { p in
    guard let first = points.first else { return }
    p.move(to: first)
    for q in points.dropFirst() { p.addLine(to: q) }
  }
}
private func area(_ points: [CGPoint], floor: CGFloat) -> Path {
  Path { p in
    guard let first = points.first, let last = points.last else { return }
    p.addPath(line(points))
    p.addLine(to: CGPoint(x: last.x, y: floor))
    p.addLine(to: CGPoint(x: first.x, y: floor))
    p.closeSubpath()
  }
}

/// Keeps what is inside a rectangle of the drawing.
private struct Window: Shape {
  let rect: CGRect
  func path(in _: CGRect) -> Path { Path(rect) }
}

/// A shape filled from its own top to its own bottom. (Filling a path directly would run the gradient over the whole widget.)
private func poured(_ path: Path, _ stops: [Gradient.Stop]) -> some View {
  let r = path.boundingRect
  return LinearGradient(stops: stops, startPoint: .top, endPoint: .bottom)
    .frame(width: r.width, height: r.height)
    .mask(path.offsetBy(dx: -r.minX, dy: -r.minY))
    .offset(x: r.minX, y: r.minY)
    // It takes no room of its own, so a shape that runs past the widget's edge never makes the widget bigger.
    .frame(width: 0, height: 0, alignment: .topLeading)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
}

/// The workout: a hill for each exercise, its height from its sets, lit from the bottom as they are logged.
struct InsightHills: View {
  struct Hill { let sets: Int; let done: Int }
  let hills: [Hill]
  let x0, x1, base, height: CGFloat
  /// The exercise under way: its outline is lit.
  var current = -1
  var summits = true
  let p: InsightPalette
  let u: CGFloat

  var body: some View {
    let n = CGFloat(max(1, hills.count)), step = (x1 - x0) / n, most = CGFloat(max(3, hills.map(\.sets).max() ?? 3))
    ZStack(alignment: .topLeading) {
      ForEach(hills.indices, id: \.self) { i in hill(i, step: step, most: most) }
    }
    .accessibilityHidden(true)
  }

  @ViewBuilder private func hill(_ i: Int, step: CGFloat, most: CGFloat) -> some View {
    let h = height * (0.5 + 0.5 * CGFloat(hills[i].sets) / most) * (0.86 + 0.14 * CGFloat(sin(Double(i) * 2.3 + 1)))
    let cx = x0 + step * (CGFloat(i) + 0.5), s = step * 0.58
    let points: [CGPoint] = stride(from: CGFloat(-1.9), through: 1.9, by: 1.0 / 14).map { k in
      let d = Double(k * step / s)
      return CGPoint(x: (cx + k * step) * u, y: (base + 4 - (h + 4) * CGFloat(exp(-(d * d) / 1.35))) * u)
    }
    let part = min(1, max(0, CGFloat(hills[i].done) / CGFloat(max(1, hills[i].sets)))), level = base - h * part
    let ground = area(points, floor: (base + 30) * u), ridge = line(points), tr = p.c.training
    ground.fill(p.tone(tr, 0.09))
    ridge.stroke(i == current ? p.solid(tr) : p.tone(tr, 0.42), lineWidth: 1.3 * u)
    if part > 0 {
      let lit = Window(rect: CGRect(x: (cx - 1.9 * step) * u, y: level * u, width: 3.8 * step * u, height: (base + 40 - level) * u))
      ground.fill(p.tone(tr, 0.30)).clipShape(lit)
      poured(ground, [.init(color: p.lit(tr, 0.18).opacity(0.95), location: 0), .init(color: p.solid(tr).opacity(0.55), location: 0.55), .init(color: p.solid(tr).opacity(0.16), location: 1)])
        .clipShape(lit)
      ridge.stroke(p.lit(tr, 0.25), lineWidth: 1.6 * u).clipShape(lit)
      if part < 1 {
        let half = s * CGFloat((-1.35 * log(Double((h * part + 4) / (h + 4)))).squareRoot())
        line([CGPoint(x: (cx - half) * u, y: level * u), CGPoint(x: (cx + half) * u, y: level * u)]).stroke(p.solid(tr), lineWidth: 1.4 * u)
      } else if summits {
        Circle().fill(p.tinted ? .white : p.dark ? p.hex(WorkoutHex.mix(tr, "#FFFFFF", 0.75)) : p.hex(tr)).frame(width: 5.2 * u, height: 5.2 * u).position(x: cx * u, y: (base - h) * u)
      }
    }
  }
}

/// The day's food: a ridge that climbs to the goal at its summit. What has been eaten is lit, with a mark for each food.
struct InsightClimb: View {
  /// The widget's width, the summit's place, and the ridge's low and high points.
  let width, summit, low, high: CGFloat
  let share: Double
  let marks: [Double]
  /// Fades out past the summit, under the buttons.
  var fade = false
  let p: InsightPalette
  let u: CGFloat

  private func y(_ x: CGFloat) -> CGFloat {
    let t = Double(min(1, max(0, x / summit)))
    let ease = t * t * (3 - 2 * t) * 0.72 + t * 0.28
    if x > summit {
      let after = Double((x - summit) / (width - summit + 30))
      return low + (high - low) * CGFloat(ease * (1 - after * 0.62))
    }
    let bumps = LookShape.peak(t * 7.3 + 0.9, 1.7) * 0.7 + LookShape.peak(t * 15.5 + 2, 2) * 0.3
    return low + (high - low) * CGFloat(ease) - (low - high) * 0.12 * CGFloat(bumps * (1 - t) * 1.6 * min(1, t * 6))
  }

  var body: some View {
    let points: [CGPoint] = stride(from: CGFloat(-4), through: width + 4, by: 2).map { CGPoint(x: $0 * u, y: y($0) * u) }
    let reached = share >= 1, end = reached ? width + 6 : summit * CGFloat(max(0, share)), fo = p.c.food
    let ground = area(points, floor: 162 * u), ridge = line(points)
    let lit = Window(rect: CGRect(x: -6 * u, y: 0, width: (end + 6) * u, height: 164 * u))
    let along = LinearGradient(colors: [p.solid(fo).opacity(0.55), p.lit(fo, 0.25)], startPoint: .leading, endPoint: UnitPoint(x: max(0.1, end / width), y: 0))
    ZStack(alignment: .topLeading) {
      ZStack(alignment: .topLeading) {
        ground.fill(p.tone(fo, 0.07))
        ridge.stroke(p.tone(fo, 0.36), lineWidth: 1.4 * u)
        if share > 0 {
          poured(ground, [.init(color: p.solid(fo).opacity(0.52), location: 0), .init(color: p.solid(fo).opacity(0.06), location: 1)]).clipShape(lit)
          ridge.stroke(p.solid(fo), lineWidth: 4 * u).opacity(0.45).blur(radius: 3 * u).clipShape(lit)
          ridge.stroke(along, style: StrokeStyle(lineWidth: 2.4 * u, lineCap: .round, lineJoin: .round)).clipShape(lit)
        }
        ForEach(Array(marks.enumerated()), id: \.offset) { _, m in
          if m > 0.03 && m < min(1, share) - 0.02 { dot(summit * CGFloat(m), 2.3, fill: p.tinted ? .clear : p.bottom, ring: p.solid(fo), 1.5) }
        }
        if reached {
          Circle().fill(p.solid(fo).opacity(0.25)).frame(width: 18 * u, height: 18 * u).position(x: summit * u, y: y(summit) * u)
          dot(summit, 4.6, fill: p.solid(fo), ring: .clear, 0)
        } else {
          dot(summit, 4.2, fill: p.tinted ? .clear : p.bottom, ring: p.tone(fo, 0.7), 1.5)
        }
      }
      .mask(alignment: .topLeading) {
        if fade {
          LinearGradient(stops: [.init(color: .black, location: 0), .init(color: .black, location: Double((summit + 2) / width)), .init(color: .clear, location: Double((summit + 30) / width))],
                         startPoint: .leading, endPoint: .trailing)
        } else { Rectangle() }
      }
      if share > 0 && !reached {
        Circle().fill(p.solid(fo).opacity(0.28)).frame(width: 16 * u, height: 16 * u).position(x: end * u, y: y(end) * u)
        dot(end, 4, fill: p.lit(fo, 0.35), ring: .clear, 0)
      }
    }
    .accessibilityHidden(true)
  }

  private func dot(_ x: CGFloat, _ r: CGFloat, fill: Color, ring: Color, _ w: CGFloat) -> some View {
    Circle().fill(fill).overlay(Circle().stroke(ring, lineWidth: w * u)).frame(width: 2 * r * u, height: 2 * r * u).position(x: x * u, y: y(x) * u)
  }
}

/// The day's water: a lake whose surface stands at the share of the goal drunk.
struct InsightLake: View {
  let width: CGFloat
  let share: Double
  let p: InsightPalette
  let u: CGFloat

  private func wave(_ at: CGFloat, phase: Double, height: CGFloat, length: Double) -> [CGPoint] {
    stride(from: CGFloat(-4), through: width + 4, by: 3).map { x in CGPoint(x: x * u, y: (at + height * CGFloat(sin(Double(x) / length + phase))) * u) }
  }

  var body: some View {
    let full = CGFloat(min(1, max(0, share)))
    let level: CGFloat = full <= 0 ? 151 : full >= 1 ? -14 : 150 - 116 * full
    let front = wave(level, phase: 0.6, height: 2.6, length: 24), back = wave(level - 4, phase: 2.6, height: 3, length: 31), wa = p.c.water
    let wide = width > 200
    let glint = LinearGradient(stops: [.init(color: p.solid(wa).opacity(0), location: 0), .init(color: p.solid(wa).opacity(0.12), location: wide ? 0.28 : 0.42),
                                       .init(color: p.solid(wa).opacity(0.9), location: wide ? 0.5 : 0.8), .init(color: p.lit(wa, 0.4), location: 1)], startPoint: .leading, endPoint: .trailing)
    ZStack(alignment: .topLeading) {
      area(back, floor: 162 * u).fill(LinearGradient(colors: [p.solid(wa).opacity(0.05), p.solid(wa).opacity(0.3)], startPoint: .leading, endPoint: .trailing))
      poured(area(front, floor: 162 * u), [.init(color: p.tone(wa, p.dark ? 0.42 : 0.20), location: 0), .init(color: p.tone(wa, p.dark ? 0.20 : 0.30), location: 1)])
      line(front).stroke(glint, lineWidth: 4 * u).opacity(0.4).blur(radius: 3 * u)
      line(front).stroke(glint, lineWidth: 1.8 * u)
    }
    .accessibilityHidden(true)
  }
}

/// Ridge rule: the Live Activity's hairline ridge under the header, lit from the left as far as the day has come.
struct InsightRule: View {
  let width: CGFloat
  let share: Double
  let p: InsightPalette
  let u: CGFloat
  var body: some View {
    let span: Double = width > 200 ? 300 : 210
    let points: [CGPoint] = stride(from: CGFloat(-4), through: width + 4, by: 3).map { x in
      let t = Double(x) / span
      let a = 0.55 * LookShape.peak(t * 4.1 + 3.3, 1.6), b = 0.3 * LookShape.peak(t * 9.3 + 6.93, 2), c = 0.15 * (0.5 + 0.5 * sin(t * 21 + 2.31))
      return CGPoint(x: x * u, y: (44 - 10 * CGFloat(a + b + c)) * u)
    }
    let ridge = line(points), lit = Window(rect: CGRect(x: -4 * u, y: 0, width: (4 + width * CGFloat(min(1, max(0, share)))) * u, height: 80 * u))
    let colors = LinearGradient(colors: [p.solid(p.c.training), p.solid(p.c.food), p.solid(p.c.sleep)], startPoint: .leading, endPoint: .trailing)
    ZStack(alignment: .topLeading) {
      ridge.stroke(p.text.opacity(0.14), lineWidth: 1.2 * u)
      if share > 0 {
        ridge.stroke(colors, lineWidth: 3 * u).opacity(0.35).blur(radius: 2.5 * u).clipShape(lit)
        ridge.stroke(colors, lineWidth: 1.5 * u).clipShape(lit)
      }
    }
    .accessibilityHidden(true)
  }
}

/// The app's mark on a signed-out widget: the Lit Peaks icon, drawn small.
struct InsightMark: View {
  let p: InsightPalette
  let size: CGFloat
  var body: some View {
    let k = size / 32
    func peak(_ x: CGFloat, _ top: CGFloat, _ w: CGFloat, _ base: CGFloat) -> Path {
      Path { q in
        q.move(to: CGPoint(x: (x - w) * k, y: base * k))
        q.addCurve(to: CGPoint(x: x * k, y: top * k), control1: CGPoint(x: (x - w * 0.45) * k, y: base * k), control2: CGPoint(x: (x - w * 0.32) * k, y: top * k))
        q.addCurve(to: CGPoint(x: (x + w) * k, y: base * k), control1: CGPoint(x: (x + w * 0.32) * k, y: top * k), control2: CGPoint(x: (x + w * 0.45) * k, y: base * k))
        q.closeSubpath()
      }
    }
    return ZStack(alignment: .topLeading) {
      RoundedRectangle(cornerRadius: 7.5 * k, style: .continuous).fill(p.tinted ? Color.white.opacity(0.14) : Color(workoutHex: "#14283A"))
      peak(9.5, 16, 7, 25).fill(p.tinted ? Color.white.opacity(0.35) : Color(workoutHex: "#C98AA0"))
      peak(22.5, 17, 7, 25).fill(p.tinted ? Color.white.opacity(0.35) : Color(workoutHex: "#C98AA0"))
      peak(16, 10.5, 9, 26).fill(p.tinted ? Color.white.opacity(0.75) : Color(workoutHex: "#EBC3F1"))
      Circle().fill(.white).frame(width: 3.6 * k, height: 3.6 * k).position(x: 16 * k, y: 6.5 * k)
    }
    .frame(width: size, height: size)
    .clipShape(RoundedRectangle(cornerRadius: 7.5 * k, style: .continuous))
    .accessibilityHidden(true)
  }
}
