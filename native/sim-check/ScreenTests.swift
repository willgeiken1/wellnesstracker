import XCTest
import SQLite3
import ObjectiveC

// Routines, reminders and goals on a simulated iPhone, with made-up data only. Not part of the app.
// SHOTS is the folder for pictures and notes, LOOK the start of each picture's name.
final class ScreenTests: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "com.insightwellness.app")
  let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let env = ProcessInfo.processInfo.environment
  var out: URL { URL(fileURLWithPath: env["SHOTS"] ?? "/tmp/shots", isDirectory: true) }
  var look: String { env["LOOK"] ?? "x" }

  override func setUp() { continueAfterFailure = true; Self.hurry }
  /// Home's picture never stands still, and by default every step waits a minute for it to.
  static let hurry: Void = {
    guard let c = NSClassFromString("XCUIApplicationProcess") else { print("NOTE no process class"); return }
    let two: @convention(block) (AnyObject, Bool, Bool) -> Void = { _, _, _ in }, one: @convention(block) (AnyObject, Bool) -> Void = { _, _ in }
    var n = 0
    if let m = class_getInstanceMethod(c, NSSelectorFromString("waitForQuiescenceIncludingAnimationsIdle:isPreEvent:")) { method_setImplementation(m, imp_implementationWithBlock(two)); n += 1 }
    if let m = class_getInstanceMethod(c, NSSelectorFromString("waitForQuiescenceIncludingAnimationsIdle:")) { method_setImplementation(m, imp_implementationWithBlock(one)); n += 1 }
    print("NOTE quiescence waits off: \(n)")
  }()

  func rest(_ s: Double) { RunLoop.current.run(until: Date().addingTimeInterval(s)) }
  func shot(_ name: String) { try? XCUIScreen.main.screenshot().pngRepresentation.write(to: out.appendingPathComponent("\(look)-\(name).png")) }
  func dump(_ name: String) { try? app.debugDescription.write(to: out.appendingPathComponent("\(look)-\(name).txt"), atomically: true, encoding: .utf8) }
  func note(_ s: String) { print("NOTE \(look) \(s)") }

  /// By test ID or label, the last one that can be pressed.
  func find(_ key: String, wait: Double = 8) -> XCUIElement? {
    let one = app.descendants(matching: .any).matching(identifier: key).firstMatch
    let q = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ OR label == %@", key, key))
    let end = Date().addingTimeInterval(wait)
    repeat {
      if one.exists, one.identifier == key, one.isHittable { return one }
      let all = q.allElementsBoundByIndex
      if let e = all.last(where: { $0.identifier == key && $0.isHittable }) ?? all.last(where: { $0.isHittable }) { return e }
      rest(0.4)
    } while Date() < end
    return nil
  }
  func starting(_ key: String, wait: Double = 5) -> XCUIElement? {
    let q = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", key)), end = Date().addingTimeInterval(wait)
    repeat { if let e = q.allElementsBoundByIndex.last(where: { $0.isHittable }) { return e }; rest(0.4) } while Date() < end
    return nil
  }
  @discardableResult func press(_ e: XCUIElement?, _ what: String, then: Double = 1.2, _ line: UInt = #line) -> Bool {
    guard let e else { note("MISSING \(what)"); dump("missing-\(what.filter { $0.isLetter })"); shot("missing-\(what.filter { $0.isLetter })"); XCTFail("no \(what)", line: line); return false }
    e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); rest(then); return true
  }
  @discardableResult func tap(_ key: String, wait: Double = 8, then: Double = 1.2, _ line: UInt = #line) -> Bool { press(find(key, wait: wait), key, then: then, line) }
  func drag(_ from: Double, _ to: Double, _ wait: Double = 1) {
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.06, dy: from)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.06, dy: to)), withVelocity: .slow, thenHoldForDuration: 0.2); rest(wait)
  }
  /// Scrolls until it is between the header and the dock.
  func reach(_ key: String, tries: Int = 9) -> XCUIElement? {
    let floor: CGFloat = app.descendants(matching: .any).matching(identifier: "sheet-frame").firstMatch.exists ? 835 : 760
    for _ in 0..<tries {
      let quick = app.descendants(matching: .any).matching(identifier: key).firstMatch
      if quick.exists, quick.frame.midY < floor, quick.frame.midY > 130, quick.isHittable { return quick }
      let e = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ OR label == %@", key, key)).allElementsBoundByIndex.last { $0.frame.height > 0 }
      if let e, e.frame.midY < floor, e.frame.midY > 130, e.isHittable { return e }
      drag(0.7, (e?.frame.midY ?? 9999) < 130 ? 0.95 : 0.38, 0.8)
    }
    return nil
  }
  func type(_ key: String, _ text: String, enter: Bool = false) { if tap(key, then: 0.8) { app.typeText(text + (enter ? "\n" : "")); rest(0.8) } }
  /// What a field holds after typing, and again after a new try when letters are missing.
  func typed(_ key: String, _ text: String) {
    let v = { self.app.textFields.matching(identifier: key).firstMatch.value as? String ?? "" }
    let first = v(); note("typed \(text), the field holds \(first)"); if first == text { return }
    rest(3); note("3 s later it holds \(v())"); shot("typed-short")
    app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: first.count)); for c in text { app.typeText(String(c)); rest(0.3) }; note("typed letter by letter it holds \(v())")
  }
  func away() { if app.keyboards.count > 0 { drag(0.42, 0.14, 0.8) }; if app.keyboards.count > 0 { drag(0.3, 0.8, 0.8) } }
  func allow() { for b in ["Allow", "OK"] where board.buttons[b].waitForExistence(timeout: 2) { board.buttons[b].tap(); rest(1) } }
  /// Anything a first visit puts over the page.
  func clear() { for _ in 0..<7 { guard let b = ["Next", "Start exploring", "Got it"].lazy.compactMap({ self.find($0, wait: 0.3) }).first else { return }; b.tap(); rest(0.8) } }
  func start(_ choice: String?) {
    app.launch(); rest(5)
    if let choice, find("Skip for now", wait: 20) != nil { tap("Skip for now", then: 1.5); tap("skip-\(choice)", then: 5); if choice == "guest" { for _ in 0..<10 { guard let b = find("onboarding-skip", wait: 2) ?? find("Continue", wait: 2) ?? find("Open Insight", wait: 1) else { break }; b.tap(); rest(1.5) }; shot("setup-end"); rest(4); clear() } }
  }
  func tab(_ name: String) { press(app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name)).allElementsBoundByIndex.first { $0.frame.minY > 90 && $0.frame.minY < 260 && $0.frame.width > 0 }, "tab \(name)", then: 1.5) }
  func routines() { tap("tab-routines", then: 2.5) }

  // Today's main version.
  func test1Sample() { start("demo"); shot("start"); dump("start"); clear(); routines(); rest(3); shot("sample"); dump("sample") }
  func test2Guest() {
    start("guest"); shot("start"); clear(); routines(); shot("before-add"); dump("before-add")
    tap("Add item"); type("routines-add-name", "Made-up zinc without a count"); typed("routines-add-name", "Made-up zinc without a count"); app.typeText("\n"); away()
    if let m = reach("Morning") { m.tap(); rest(0.5) }
    press(reach("routines-add-save"), "Save the item", then: 3)
    tour("old")
  }
  /// The same pages before and after the update.
  func tour(_ name: String) {
    for t in ["Routines", "Supplements", "Peptides", "Medications", "Other"] { tab(t); shot("\(name)-\(t.lowercased())") }
    dump("\(name)-other"); tab("Routines")
    tap("Routine history", then: 2.5); shot("\(name)-history"); drag(0.8, 0.2); shot("\(name)-history-2"); dump("\(name)-history")
  }
  /// The same names in today's version and the new one, at a person's speed and at the machine's.
  func test9Typing() {
    start(nil); routines(); tap("Add item"); tap("routines-add-name", then: 1)
    let f = app.textFields.matching(identifier: "routines-add-name").firstMatch
    let empty = { let n = (f.value as? String ?? "").count; f.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap(); self.rest(0.5); self.app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: n)); self.rest(1) }
    for k in 1...4 {
      let name = "Peptide without a count"
      let t = Date(); for c in name { app.typeText(String(c)) }; let took = Date().timeIntervalSince(t); rest(1.5)
      note("\(look) person \(k), \(Int(took * 1000) / name.count) ms a letter: \(f.value as? String ?? "")"); empty()
      app.typeText(name); rest(1.5); note("\(look) machine \(k): \(f.value as? String ?? "")"); empty()
    }
  }
  func test3AfterUpdate() { start(nil); shot("home"); routines(); tour("new") }

  // The new screens.
  func test4Types() {
    start(nil); routines()
    tap("Add item"); shot("add")
    tap("routines-new-type-button"); type("routines-type-name", "Focus"); typed("routines-type-name", "Focus"); shot("new-type"); dump("new-type")
    tap("Add", then: 1.2); shot("new-type-added")
    type("routines-add-name", "Deep work block", enter: true); away()
    if let m = reach("Morning") { m.tap(); rest(0.5) }
    shot("add-lower"); press(reach("routines-add-save"), "Save", then: 1.2); shot("added"); rest(3)
    let strip = { (a: Double, b: Double) in let y = 0.195, app = self.app; app.coordinate(withNormalizedOffset: CGVector(dx: a, dy: y)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: b, dy: y)), withVelocity: .default, thenHoldForDuration: 0.1); self.rest(1) }
    strip(0.85, 0.15); strip(0.85, 0.15); tap("Focus", then: 1.5)
    shot("own-tab"); dump("own-tab")
    tap("routines-rename-button"); shot("rename")
  }
  func test5Library() {
    start(nil); routines()
    if let n = reach("New routine", tries: 7) { n.tap(); rest(2) } else {
      tap("dock-plus", then: 1.2); shot("fan"); tap("fan-order", then: 2); shot("edit-routines"); press(reach("New routine"), "New routine", then: 2)
    }
    press(reach("From the library"), "From the library", then: 2)
    for n in ["B12", "Electrolytes"] { press(find(n) ?? starting(n), n, then: 0.5) }
    tap("Save Ashwagandha to Supplements", then: 0.8); shot("library"); dump("library"); rest(3)
    type("routines-pick-search", "mag"); shot("library-search"); app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3)); app.typeText("\n"); rest(1)
    tap("Your tabs"); shot("your-tabs")
    if find("routines-pick-save", wait: 2) != nil { tap("routines-pick-save", then: 2) }
    drag(0.75, 0.4); shot("new-routine"); dump("new-routine")
  }
  func test6Edit() {
    start(nil); routines(); tab("Supplements"); shot("supplements")
    press(starting("Magnesium glycinate"), "Magnesium", then: 2); shot("edit"); dump("edit")
    drag(0.8, 0.2); drag(0.8, 0.2); shot("edit-lower")
    press(reach("routines-remove-item"), "Remove item", then: 1.5); shot("remove-asked")
    let b = app.sheets.buttons["Remove item"].firstMatch
    press(b.exists ? b : find("Remove item"), "the red Remove item", then: 1); shot("removed")
    tap("Undo", wait: 4, then: 1.5); shot("undone")
    note(starting("Magnesium glycinate") != nil ? "ok Undo brought the item back" : "WRONG the item did not come back")
    tab("Peptides"); shot("peptides"); dump("peptides")
    tap("Add a peptide", then: 2); type("routines-add-name", "Peptide without a count"); typed("routines-add-name", "Peptide without a count"); app.typeText("\n"); away()
    if let a = reach("routines-add-amount") { a.tap(); rest(0.5); app.typeText("2"); away() }
    if let u = reach("mg") { u.tap(); rest(0.4) }
    if let m = reach("Night") { m.tap(); rest(0.4) }
    press(reach("routines-add-save"), "Save the peptide", then: 4); drag(0.4, 0.7); shot("peptide-no-count")
  }
  func test7Settings() {
    start(nil); rest(1); app.coordinate(withNormalizedOffset: CGVector(dx: 0.905, dy: 0.118)).tap(); rest(3); shot("settings"); dump("settings")
    let open: (String) -> Void = { name in self.press(self.reach(name) ?? self.starting(name), name, then: 2) }
    open("Goals and targets"); shot("goals"); dump("goals"); drag(0.8, 0.3); shot("goals-lower")
    tap("Back to Settings", then: 2); open("Connections"); shot("connections"); drag(0.85, 0.15); drag(0.85, 0.15); shot("connections-lower"); dump("connections")
    tap("Back to Settings", then: 2); open("Reminders and notifications"); shot("reminders-off"); dump("reminders")
    for r in ["workout", "weekly"] { if let s = app.switches.allElementsBoundByIndex.first(where: { $0.label.hasPrefix(r == "workout" ? "Workout reminder" : "Weekly report") }) { if (s.value as? String) == "0" { s.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap(); rest(1.5); allow() } } else { note("no \(r) switch") } }
    shot("reminders-on"); tap("reminders-workoutTime", then: 1.5); shot("reminder-wheel"); dump("reminder-wheel")
    if let h = find("reminders-workoutTime-wheel-hour", wait: 2) { h.swipeUp(velocity: .slow); rest(1.5); shot("reminder-wheel-moved"); note("the time now reads \(find("reminders-workoutTime", wait: 2)?.label ?? "nothing")") }
    drag(0.8, 0.25)
    if let s = app.switches.allElementsBoundByIndex.first(where: { $0.label.hasPrefix("Food reminders") }) { if (s.value as? String) == "0" { s.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap(); rest(1.5) } }
    drag(0.8, 0.4); shot("reminders-food"); tap("reminders-breakfastTime", then: 1.5); shot("reminders-breakfast")
  }

  // Log set on the workout's Live Activity: one press, one set, whatever Insight is doing.

  /// Sets saved in the app's own database (a file on the Mac).
  var sets: Int {
    var db: OpaquePointer?, q: OpaquePointer?; defer { sqlite3_finalize(q); sqlite3_close(db) }
    guard sqlite3_open_v2(env["DB"] ?? "", &db, SQLITE_OPEN_READWRITE, nil) == SQLITE_OK,
      sqlite3_prepare_v2(db, "SELECT count(*) FROM sets WHERE owner_id='guest' AND deleted_at IS NULL", -1, &q, nil) == SQLITE_OK, sqlite3_step(q) == SQLITE_ROW else { return -1 }
    return Int(sqlite3_column_int(q, 0))
  }
  func lock() { XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")); rest(2) }
  /// The Lock Screen, awake, with the button on it.
  func logButton() -> XCUIElement? {
    var skipped: Date?
    lock(); lock(); var end = Date().addingTimeInterval(8)
    if let skip = board.buttons.matching(NSPredicate(format: "label == 'Skip'")).allElementsBoundByIndex.last(where: { $0.exists && $0.frame.height > 0 }) {
      note("a rest is running: Skip first"); skip.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); skipped = Date(); end = Date().addingTimeInterval(45); rest(2) }
    repeat { if let b = board.buttons.matching(NSPredicate(format: "label == 'Log set'")).allElementsBoundByIndex.last(where: { $0.exists && $0.frame.height > 0 }) { if let k = skipped { note("Log set back \(Int(Date().timeIntervalSince(k))) s after Skip") }; return b }; rest(0.5) } while Date() < end
    return nil
  }
  func unlock() { XCUIDevice.shared.press(.home); rest(1.5); if board.state == .runningForeground { XCUIDevice.shared.press(.home); rest(1) } }
  func pressLog(_ how: String, reopen: Bool) {
    let before = sets, state = app.state.rawValue
    note("\(how): \(before) sets saved, app state \(state)")
    guard let b = logButton() else {
      shot("log-\(how)-nobutton"); try? board.debugDescription.write(to: out.appendingPathComponent("\(look)-missing-log-\(how).txt"), atomically: true, encoding: .utf8)
      note("MISSING Log set button, \(how)"); XCTFail("no Log set, \(how)"); return
    }
    shot("log-\(how)-1")
    b.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); note("PRESS \(how)"); rest(6); shot("log-\(how)-2")
    note("\(how): \(sets) sets saved 6 s after the press, app state \(app.state.rawValue)")
    if reopen { app.activate(); rest(8); shot("log-\(how)-3"); note("\(how): \(sets) sets saved with the app opened again") }
    note("\(sets == before + 1 ? "ok   " : "WRONG") \(how): \(sets - before) sets logged by one press"); XCTAssertEqual(sets, before + 1, how)
  }
  func test8LogSet() {
    start(nil); allow(); tap("tab-workouts", then: 3)
    shot("workout"); dump("workout"); note("sets in the database \(sets)")
    pressLog("open", reopen: true)
    XCUIDevice.shared.press(.home); rest(3); pressLog("background", reopen: true)
    app.terminate(); rest(3); pressLog("closed", reopen: true)
    XCUIDevice.shared.press(.home); rest(3); pressLog("background-again", reopen: true)
  }
}
