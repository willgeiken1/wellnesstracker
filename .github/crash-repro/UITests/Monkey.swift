import ObjectiveC
import XCTest

struct Seeded: RandomNumberGenerator {
  var s: UInt64
  mutating func next() -> UInt64 { s = s &* 6364136223846793005 &+ 1442695040888963407; var x = s; x ^= x >> 33; x = x &* 0xff51afd7ed558ccd; x ^= x >> 33; return x }
}
struct Hit { let id: String, label: String, frame: CGRect, type: XCUIElement.ElementType }

final class Monkey: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "com.insightwellness.app")
  let env = ProcessInfo.processInfo.environment
  var trail: [String] = [], rng = Seeded(s: 1), crashes = 0
  let t0 = Date()
  func say(_ s: String) { print("REPRO \(String(format: "%.1f", Date().timeIntervalSince(t0))) \(s)") }

  /** XCTest otherwise waits for every running animation before each tap, which a person never does. */
  static func neverWait() {
    guard let c: AnyClass = NSClassFromString("XCUIApplicationProcess") else { return }
    for name in ["waitForQuiescenceIncludingAnimationsIdle:", "waitForQuiescenceIncludingAnimationsIdle:isPreEvent:"] {
      let sel = NSSelectorFromString(name)
      guard let m = class_getInstanceMethod(c, sel) else { continue }
      if name.hasSuffix("isPreEvent:") { let b: @convention(block) (AnyObject, Bool, Bool) -> Void = { _, _, _ in }; method_setImplementation(m, imp_implementationWithBlock(b)) }
      else { let b: @convention(block) (AnyObject, Bool) -> Void = { _, _ in }; method_setImplementation(m, imp_implementationWithBlock(b)) }
    }
  }
  override func setUp() { continueAfterFailure = true; Monkey.neverWait() }

  func hits() -> [Hit] {
    guard let root = try? app.snapshot() else { return [] }
    let win = root.frame; var out: [Hit] = []
    func walk(_ n: XCUIElementSnapshot) {
      let f = n.frame, c = CGPoint(x: f.midX, y: f.midY)
      if !f.isEmpty, win.contains(c), !n.identifier.isEmpty || [.button, .switch, .cell, .link, .menuItem, .tab, .textField].contains(n.elementType) {
        out.append(Hit(id: n.identifier, label: n.label, frame: f, type: n.elementType))
      }
      n.children.forEach(walk)
    }
    walk(root); return out
  }
  func at(_ p: CGPoint) -> XCUICoordinate { app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: p.x, dy: p.y)) }
  func mid(_ h: Hit) -> CGPoint { CGPoint(x: h.frame.midX, y: h.frame.midY) }
  func note(_ s: String) { trail.append(s); if trail.count > 25 { trail.removeFirst() }; say(s) }
  func alive(_ after: String) -> Bool {
    if app.state == .runningForeground { return true }
    if app.state == .notRunning {
      crashes += 1; say("CRASH #\(crashes) after \(after)\nREPRO TRAIL " + trail.joined(separator: " | "))
      sleep(2); app.launch(); sleep(6); trail = ["relaunch"]
      return false
    }
    app.activate(); sleep(1); return false
  }
  func tapId(_ id: String, wait: UInt32 = 1) -> Bool {
    guard let h = hits().last(where: { $0.id == id }) else { return false }
    note("tap #\(id)"); at(mid(h)).tap(); sleep(wait); return alive("tap #\(id)")
  }
  let never = ["sign", "account", "apple health", "connect", "share", "export", "privacy policy", "terms", "delete", "erase", "photo", "camera", "scan", "feedback", "import", "support", "rate", "reset", "notification", "leave", "restore", "icon"]
  func allowed(_ h: Hit) -> Bool { let s = (h.id + " " + h.label).lowercased(); return !never.contains { s.contains($0) } }

  func enter() {
    app.launch(); sleep(8)
    for _ in 0..<40 {
      let ids = Set(hits().map(\.id))
      if ids.contains("dock-plus") { break }
      if let id = ["skip-demo", "onboarding-finish", "onboarding-skip", "onboarding-continue", "welcome-skip"].first(where: ids.contains) { _ = tapId(id, wait: 2) }
      else { say("waiting; on screen: \(ids.sorted().prefix(30))"); sleep(2) }
    }
    say("in: \(hits().map(\.id).filter { !$0.isEmpty }.prefix(60))")
  }

  /** Waits for a control whose identifier or name passes, then taps it. */
  func tapWhen(_ what: String, _ ok: (Hit) -> Bool) -> Bool {
    for _ in 0..<12 { if let h = hits().last(where: ok) { note("tap \(h.id) \(h.label.prefix(50))"); at(mid(h)).tap(); sleep(2); return true }; sleep(1) }
    say("MISSING \(what); on screen: \(hits().map { $0.id + ":" + $0.label.prefix(24) }.prefix(50))"); return false
  }
  func holdAndDrag(_ what: String, _ ok: (Hit) -> Bool) {
    guard let h = hits().first(where: ok) else { say("MISSING \(what); on screen: \(hits().map { $0.id + ":" + $0.label.prefix(24) }.prefix(60))"); return }
    let was = crashes; note("hold and drag \(what) \(h.id) at \(h.frame)")
    at(CGPoint(x: h.frame.midX, y: h.frame.minY + 24)).press(forDuration: 0.8, thenDragTo: at(CGPoint(x: h.frame.midX, y: h.frame.minY + 150)), withVelocity: .slow, thenHoldForDuration: 0.6)
    sleep(2); _ = alive("drag \(what)"); say("RESULT \(what): \(crashes > was ? "CRASHED" : "fine")")
  }
  func picture(_ name: String) {
    let full = XCUIScreen.main.screenshot().image, w: CGFloat = 300, h = w * full.size.height / full.size.width
    let f = UIGraphicsImageRendererFormat(); f.scale = 1
    let small = UIGraphicsImageRenderer(size: CGSize(width: w, height: h), format: f).image { _ in full.draw(in: CGRect(x: 0, y: 0, width: w, height: h)) }
    say("PICTURE \(name) \(small.jpegData(compressionQuality: 0.45)?.base64EncodedString() ?? "none")")
  }
  /** The app opens Edit split 5 s after launch and a workout at 45 s (seed.cjs). Here rows are held and dragged on each. */
  func testDrag() {
    app.launch(); let opened = Date()
    func waitUntil(_ s: Double) { let left = s - Date().timeIntervalSince(opened); if left > 0 { usleep(UInt32(left * 1_000_000)) } }
    func drags(_ place: String) {
      picture("before-\(place)"); let w = CGSize(width: 402, height: 874), was = crashes
      let rows = hits().filter { $0.id.hasPrefix("split-day-") && !$0.id.hasSuffix("-today") && !$0.id.hasSuffix("-grip") || $0.id.hasPrefix("logger-held-") || $0.id.hasPrefix("split-ex-") }
      say("rows in \(place): \(rows.map { "\($0.id) \($0.frame)" }.prefix(8)); on screen \(hits().map(\.id).filter { !$0.isEmpty }.prefix(25))")
      let ys: [CGFloat] = rows.isEmpty ? [0.42, 0.52, 0.62, 0.34] : rows.prefix(4).map { ($0.frame.minY + 26) / w.height }
      for y in ys {
        say("hold and drag at \(y) in \(place)")
        at(CGPoint(x: w.width * 0.5, y: w.height * y)).press(forDuration: 0.8, thenDragTo: at(CGPoint(x: w.width * 0.5, y: w.height * y + 90)), withVelocity: .slow, thenHoldForDuration: 0.5)
        usleep(700_000)
        if app.state != .runningForeground { crashes += 1; say("CRASH in \(place), app state \(app.state.rawValue)"); break }
      }
      picture("after-\(place)"); say("RESULT \(place): \(crashes > was ? "CRASHED" : "fine")")
    }
    waitUntil(16); drags("Edit split")
    if crashes > 0 { say("DONE drag crashes \(crashes)"); return }
    waitUntil(54); drags("a workout")
    waitUntil(95); picture("end")
    say("DONE drag crashes \(crashes)")
  }
  /** Edit split only: hold the row, then its handle, down and up, slowly and quickly, with the order after each. */
  func testMoves() {
    app.launch(); sleep(14)
    func order() -> String { hits().filter { $0.id.hasPrefix("split-day-") && $0.type != .button || $0.id.range(of: "^split-day-[0-9]+$", options: .regularExpression) != nil }.sorted { $0.frame.minY < $1.frame.minY }.map { "\($0.id)=\($0.label.prefix(16))@\(Int($0.frame.minY))" }.joined(separator: " ") }
    say("start \(order())"); picture("start")
    let y0: CGFloat = 350, tries: [(String, CGFloat, CGFloat, CGFloat, XCUIGestureVelocity)] = [
      ("row down", 201, y0, 90, .slow), ("row down far", 201, y0, 170, .slow), ("handle down", 37, y0, 90, .slow), ("handle down far", 37, y0, 170, .default), ("row up", 201, 560, -100, .slow), ("handle up", 37, 560, -100, .slow)]
    for (name, x, y, d, v) in tries {
      say("TRY \(name)")
      at(CGPoint(x: x, y: y)).press(forDuration: 0.8, thenDragTo: at(CGPoint(x: x, y: y + d)), withVelocity: v, thenHoldForDuration: 0.6)
      sleep(2); say("after \(name): state \(app.state.rawValue) \(order())"); picture(name)
    }
    say("DONE moves")
  }
  /** Every kind of list that reorders: held by the row, by its handle, up, and down to the bottom edge where the page scrolls. */
  func testLists() {
    app.launch(); let opened = Date()
    let places: [(String, Double, String, Bool)] = [("Edit split", 14, "^split-day-[0-9]+$", true), ("day exercises", 58, "^split-ex-[0-9]+$", true), ("workout", 104, "^logger-held-", true), ("water containers", 150, "^container-row-", false)]
    for (place, t, id, body) in places {
      let left = t - Date().timeIntervalSince(opened); if left > 0 { usleep(UInt32(left * 1_000_000)) } else { say("LATE \(place) \(left)") }
      func rows() -> [Hit] { hits().filter { $0.id.range(of: id, options: .regularExpression) != nil }.sorted { $0.frame.minY < $1.frame.minY } }
      let r = rows(); say("PLACE \(place) rows \(r.map { "\($0.id.prefix(20))@\(Int($0.frame.minY))+\(Int($0.frame.height))" })")
      if r.count < 2 { say("NO ROWS; on screen \(hits().map(\.id).filter { !$0.isEmpty }.prefix(30))"); picture(place); continue }
      func go(_ how: String, _ row: Hit, _ x: CGFloat, _ to: CGFloat) {
        say("TRY \(place): \(how)"); let y = row.frame.minY + 24
        at(CGPoint(x: x, y: y)).press(forDuration: 0.7, thenDragTo: at(CGPoint(x: x, y: to)), withVelocity: .default, thenHoldForDuration: 0.8)
        usleep(1_200_000); say("state \(app.state.rawValue)")
      }
      let short = r.dropFirst().first!
      if body { go("row down", short, 180, short.frame.minY + 24 + 80) }
      let x: CGFloat = 38
      go("handle down", short, x, short.frame.minY + 24 + 80)
      go("handle up", r.last!, x, r.last!.frame.minY + 24 - 90)
      go("handle to the bottom edge", short, x, 845)
      picture(place)
    }
    say("DONE lists")
  }
  func testMonkey() {
    let seed = UInt64(env["SEED"] ?? "1") ?? 1, minutes = Double(env["MINUTES"] ?? "10") ?? 10, focus = env["FOCUS"] ?? ""
    rng = Seeded(s: seed &* 7919); say("seed \(seed) focus \(focus)")
    enter()
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    let end = Date().addingTimeInterval(minutes * 60); var n = 0, stuck = 0
    while Date() < end {
      n += 1
      if n % 12 == 0, springboard.alerts.count > 0 { springboard.alerts.buttons.firstMatch.tap() }
      let all = hits(), w = app.frame
      let tabs = all.filter { $0.id.hasPrefix("tab-") && $0.id != "tab-pill" && $0.id != "tab-bubble" }
      let btn = all.filter { [.button, .switch, .cell, .menuItem, .tab, .textField].contains($0.type) && allowed($0) }
      if btn.isEmpty { stuck += 1; if stuck > 5 { note("swipe down (stuck)"); at(CGPoint(x: w.midX, y: 90)).press(forDuration: 0.02, thenDragTo: at(CGPoint(x: w.midX, y: w.maxY - 60))); stuck = 0 }; usleep(300000); _ = alive("wait"); continue }
      stuck = 0
      let r = Int.random(in: 0..<100, using: &rng); var did = ""
      if !focus.isEmpty, r < 6, let t = tabs.first(where: { $0.id == "tab-\(focus)" }) { did = "tab \(t.id)"; note(did); at(mid(t)).tap() }
      else if r < 14, let t = tabs.randomElement(using: &rng) { did = "tab \(t.id)"; note(did); at(mid(t)).tap() }
      else if r < 18, let p = all.last(where: { $0.id == "dock-plus" }) { did = "plus"; note(did); at(mid(p)).tap(); if Bool.random(using: &rng) { at(mid(p)).tap() } }
      else if r < 32 { let up = Bool.random(using: &rng); did = up ? "swipe up" : "swipe down"; note(did); let a = CGPoint(x: w.midX, y: w.height * 0.7), b = CGPoint(x: w.midX, y: w.height * 0.25)
        at(up ? a : b).press(forDuration: 0.01, thenDragTo: at(up ? b : a), withVelocity: .fast, thenHoldForDuration: 0) }
      else if r < 38, let h = btn.randomElement(using: &rng) { let l = Bool.random(using: &rng); did = "swipe \(l ? "left" : "right") on \(h.id) \(h.label.prefix(40))"; note(did)
        at(mid(h)).press(forDuration: 0.01, thenDragTo: at(CGPoint(x: h.frame.midX + (l ? -150 : 150), y: h.frame.midY)), withVelocity: .fast, thenHoldForDuration: 0) }
      else if r < 43, let h = btn.randomElement(using: &rng) { did = "hold and drag \(h.id) \(h.label.prefix(40))"; note(did)
        at(mid(h)).press(forDuration: 0.7, thenDragTo: at(CGPoint(x: h.frame.midX + CGFloat.random(in: -80...80, using: &rng), y: h.frame.midY + CGFloat.random(in: -200...200, using: &rng)))) }
      else if r < 55, let a = btn.randomElement(using: &rng), let b = btn.randomElement(using: &rng) { did = "quick \(a.id) \(a.label.prefix(40)) + \(b.id) \(b.label.prefix(40))"; note(did); at(mid(a)).tap(); at(mid(b)).tap() }
      else if let h = btn.randomElement(using: &rng) { did = "tap \(h.id) \(h.label.prefix(50))"; note(did); at(mid(h)).tap() }
      usleep(UInt32.random(in: 50_000...500_000, using: &rng))
      _ = alive(did)
    }
    say("DONE steps \(n) crashes \(crashes)")
    XCTAssertEqual(crashes, 0)
  }
}
