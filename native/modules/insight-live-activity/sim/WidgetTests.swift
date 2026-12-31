import XCTest

// The real widgets on a simulator's Home Screen: added from Apple's widget gallery, pictured, and pressed with the app
// open, in the background and closed. Not part of the app. Uses the app's sample data and a guest, never an account.
// Pictures and notes go to the folder in SHOTS (a folder on the Mac; a simulator's test can write there).

final class WidgetTests: XCTestCase {
  let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let app = XCUIApplication(bundleIdentifier: "com.insightwellness.app")
  let out = URL(fileURLWithPath: ProcessInfo.processInfo.environment["SHOTS"] ?? "/tmp/insight-widget-shots", isDirectory: true)

  override func setUp() {
    continueAfterFailure = false
    try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
  }
  override func record(_ issue: XCTIssue) {
    shot("failed-\(name.filter(\.isLetter))"); dump("failed-\(name.filter(\.isLetter))")
    super.record(issue)
  }

  func shot(_ name: String) { try? XCUIScreen.main.screenshot().pngRepresentation.write(to: out.appendingPathComponent("\(name).png")) }
  func dump(_ name: String) {
    try? (board.debugDescription + "\n\n---- app\n" + (app.state == .notRunning ? "not running" : app.debugDescription)).write(to: out.appendingPathComponent("\(name).txt"), atomically: true, encoding: .utf8)
  }
  func rest(_ seconds: Double) { RunLoop.current.run(until: Date().addingTimeInterval(seconds)) }
  /// Out of the app to the page last shown. (Pressed on the Home Screen itself it would jump to the first page.)
  func home() { XCUIDevice.shared.press(.home); rest(1.5) }

  // MARK: the widget gallery

  func startEditing() {
    if board.buttons["Edit"].exists || board.buttons["Done"].exists { return }
    // An empty spot above the dock.
    board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2.2)
    if !board.buttons["Edit"].waitForExistence(timeout: 4), board.buttons["Edit Home Screen"].exists { board.buttons["Edit Home Screen"].tap() }
    XCTAssert(board.buttons["Edit"].waitForExistence(timeout: 5), "the Home Screen can be edited")
  }
  func add(_ page: Int, _ name: String) {
    startEditing()
    board.buttons["Edit"].tap()
    let add = board.buttons["Add Widget"]
    XCTAssert(add.waitForExistence(timeout: 5), "Add Widget is offered")
    add.tap()
    let search = board.searchFields.firstMatch
    XCTAssert(search.waitForExistence(timeout: 15), "the gallery opens")
    rest(1); search.tap(); search.typeText("Insight")
    rest(2); dump("gallery-search")
    let hit = board.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Insight Wellness' AND NOT (elementType == %d)", XCUIElement.ElementType.icon.rawValue)).allElementsBoundByIndex.last { $0.isHittable }
    XCTAssertNotNil(hit, "Insight is in the gallery")
    hit!.tap(); rest(2.5)
    if page == 0 { dump("gallery-insight"); shot("gallery-0") }
    for _ in 0..<page { board.swipeLeft(velocity: .slow); rest(0.8) }
    shot("gallery-\(name)")
    let place = board.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).allElementsBoundByIndex.last { $0.isHittable }
    XCTAssertNotNil(place, "it can be added")
    place!.tap(); rest(2)
  }
  func doneEditing() { if board.buttons["Done"].waitForExistence(timeout: 3) { board.buttons["Done"].tap() }; rest(1.5) }

  // MARK: reading and pressing the widgets on the page that shows

  func showing(_ q: XCUIElementQuery) -> [XCUIElement] {
    q.allElementsBoundByIndex.filter { $0.exists && $0.frame.width > 1 && $0.frame.minX >= 0 && $0.frame.maxX <= 440 && $0.frame.minY > 40 }
  }
  func text(_ format: String, _ args: CVarArg...) -> String? { showing(board.staticTexts.matching(NSPredicate(format: format, argumentArray: args))).first?.label }
  func button(_ label: String) -> XCUIElement? { showing(board.buttons.matching(NSPredicate(format: "label == %@", label))).first }
  func press(_ label: String, _ line: UInt = #line) {
    guard let b = button(label) else { XCTFail("no \(label) button on the widgets", line: line); return }
    b.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
  }
  /// The page with water and food in the medium size (the other widgets are on the one before).
  let trackers = 3, training = 2
  func page(_ want: Int) {
    for _ in 0..<5 {
      let at = (board.descendants(matching: .any).matching(identifier: "Page control").firstMatch.value as? String).flatMap { v in Int(v.split(separator: " ").dropFirst().first ?? "") }
      if at == want { rest(0.6); return }
      if let at, at < want { board.swipeLeft() } else { board.swipeRight() }
      rest(1.2)
    }
    XCTFail("page \(want) of the Home Screen"); shot("no-page-\(want)"); dump("no-page-\(want)")
  }
  /// The day's total, "32 / 100 oz", and never the "8 oz added" line beside it.
  var water: Int? { text("label MATCHES '[0-9]+ / [0-9]+ oz'").flatMap { Int($0.prefix { $0.isNumber }) } }
  /// The sets logged: "8 of 16 sets", also after the workout's name while a rest runs.
  var sets: Int? {
    text("label MATCHES '(.*, )?[0-9]+ of [0-9]+ sets'").flatMap { l in l.components(separatedBy: ", ").last.flatMap { Int($0.prefix { $0.isNumber }) } }
  }
  func expect(_ what: String, _ read: () -> Int?, _ want: Int, within: Double = 12, _ line: UInt = #line) {
    let end = Date().addingTimeInterval(within)
    while read() != want && Date() < end { rest(0.5) }
    let got = read()
    note("\(got == want ? "ok" : "WRONG")  \(what): \(got.map(String.init) ?? "nothing"), expected \(want)")
    XCTAssertEqual(got, want, what, line: line)
  }
  func note(_ s: String) {
    print("NOTE \(s)")
    let f = out.appendingPathComponent("notes.txt"), line = Data((s + "\n").utf8)
    if let h = try? FileHandle(forWritingTo: f) { h.seekToEndOfFile(); h.write(line); try? h.close() } else { try? line.write(to: f) }
  }
  /// Taps still waiting for the app, in the folder the app shares with its widgets.
  var waiting: Int? {
    guard let shared = ProcessInfo.processInfo.environment["SHARED"] else { return nil }
    return ((try? FileManager.default.contentsOfDirectory(atPath: shared + "/widgets/taps")) ?? []).filter { $0.hasSuffix(".json") }.count
  }

  /// The first run: nobody signed in.
  func test1AddWidgets() {
    app.launch(); rest(8); shot("app-welcome")
    home()
    // The last three added are on the first page, the others on the next.
    add(3, "food-medium"); add(5, "water-medium"); add(0, "workout-small")
    add(1, "workout-medium"); add(2, "food-small"); add(4, "water-small")
    doneEditing(); rest(3)
    shot("home-signed-out")
    board.swipeLeft(); rest(1.5); shot("home-signed-out-2"); dump("home-signed-out-2")
    board.swipeRight(); rest(1)
  }

  func skip(_ choice: String) {
    let skip = app.descendants(matching: .any)["Skip for now"].firstMatch
    XCTAssert(skip.waitForExistence(timeout: 25), "the welcome screen"); skip.tap(); rest(1.5)
    let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", choice)).allElementsBoundByIndex.last { $0.isHittable }
    guard let row else { XCTFail(choice); return }
    row.tap(); rest(6)
  }
  func pages(_ name: String) { page(training); shot(name); page(trackers); shot("\(name)-2") }

  // MARK: the app's sample data, with a workout under way and the app in the background

  func test2SampleData() {
    continueAfterFailure = true
    app.launch(); rest(4); skip("sample")
    home(); rest(4)
    pages("landscape")

    // A set, logged from the widget.
    page(training)
    let before = sets ?? -100
    note("sets before: \(before)")
    press("Log set")
    expect("a set logged from the widget", { sets }, before + 1)
    rest(1); shot("landscape-rest")
    app.activate(); rest(4); shot("app-after-set"); home(); page(training)
    expect("the same after the app has it", { sets }, before + 1)
    press("Skip"); rest(3)
    // Two quick taps on one check.
    if let check = button("Log set") {
      let c = check.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)); c.tap(); c.tap()
    } else { XCTFail("the check is back after Skip"); dump("after-skip"); shot("after-skip") }
    rest(3)
    expect("a double tap logs one set", { sets }, before + 2)
    app.activate(); rest(3); shot("app-after-double"); home(); page(training)
    expect("and one in the app", { sets }, before + 2)

    // A glass, and Undo.
    page(trackers)
    let oz = water ?? -100
    press("Glass, 8 oz")
    expect("a glass", { water }, oz + 8)
    shot("landscape-added")
    press("Undo")
    expect("taken back", { water }, oz)

    // Ridge rule, chosen on each widget.
    dump("before-edit")
    for i in 0..<2 { ridgeRule(i) }
    page(training)
    for i in 0..<4 { ridgeRule(i) }
    rest(2); pages("ridge"); page(training)
    if button("Skip") != nil { press("Skip"); rest(4); shot("ridge-lift") }
  }

  /// Hold the widget, Edit Widget, Look, Ridge rule.
  func ridgeRule(_ i: Int) {
    let widgets = showing(board.icons.matching(NSPredicate(format: "label == 'Insight Wellness' AND value == 'Widget'")))
    guard i < widgets.count else { return }
    widgets[i].coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.12)).press(forDuration: 1.3)
    let edit = board.buttons["Edit Widget"]
    XCTAssert(edit.waitForExistence(timeout: 5), "Edit Widget"); edit.tap(); rest(2)
    if i == 0 { dump("edit-widget"); shot("edit-widget") }
    let look = board.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Landscape'")).allElementsBoundByIndex.last { $0.isHittable }
    guard let look else { XCTFail("Look"); dump("no-look"); shot("no-look"); board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.96)).tap(); rest(2); return }
    look.tap(); rest(1.5)
    if i == 0 { dump("edit-look"); shot("edit-look") }
    let ridge = board.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Ridge rule'")).allElementsBoundByIndex.last { $0.isHittable }
    if let ridge { ridge.tap() } else { XCTFail("Ridge rule"); dump("no-ridge"); shot("no-ridge") }
    rest(1.5)
    board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.96)).tap(); rest(2)
  }

  // MARK: exactly once, on a guest's own log, with the app closed

  func test3ExactlyOnce() {
    continueAfterFailure = true
    app.terminate(); app.launch(); rest(4); skip("guest")
    shot("app-guest")
    home(); rest(3)
    func total() -> Int? { water }
    page(trackers)
    expect("a new guest starts empty", total, 0)

    app.terminate(); rest(2)
    press("Glass, 8 oz")
    expect("a glass with the app closed", total, 8)
    XCTAssertEqual(app.state, .notRunning, "the app stayed closed")
    expect("the tap waits for the app", { waiting }, 1)
    shot("closed-tap")
    app.launch(); rest(6)
    expect("the app has taken it in", { waiting }, 0)
    home(); page(trackers)
    expect("and it counted once", total, 8)

    // Pressed with the app in the background, and opened in the same moment.
    rest(62)
    press("Glass, 8 oz"); app.activate(); rest(4); home(); page(trackers)
    expect("a glass as the app opens", total, 16)
    rest(62)
    press("Glass, 8 oz")
    expect("a glass with the app in the background", total, 24)
    // Closed for good, opened again: nothing comes in twice.
    app.terminate(); rest(1); app.launch(); rest(6); app.terminate(); app.launch(); rest(6); home(); page(trackers)
    expect("after closing and opening twice", total, 24)
    expect("nothing left waiting", { waiting }, 0)
    // Undo with the app closed, then the app opens: the drink is gone for good.
    app.terminate(); rest(62)
    press("Glass, 8 oz")
    expect("one more, with the app closed", total, 32)
    press("Undo")
    expect("taken back before the app opened", total, 24)
    app.launch(); rest(6); home(); page(trackers)
    expect("and it stays taken back", total, 24)
    expect("nothing left waiting at the end", { waiting }, 0)
  }

  /// Light, for its pictures.
  func test4Light() { home(); rest(3); pages("light") }
}
