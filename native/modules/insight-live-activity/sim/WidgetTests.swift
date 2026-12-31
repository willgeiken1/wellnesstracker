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

  /// The first run: nobody signed in.
  func test1AddWidgets() {
    app.launch(); rest(8); shot("app-welcome")
    home()
    // Workout medium, then Food and Water small, all on the first page.
    add(1, "workout-medium"); add(2, "food-small"); add(4, "water-small")
    doneEditing(); rest(3)
    shot("home-signed-out"); dump("home-signed-out")
  }

  // MARK: the app's sample data

  func test2SampleData() {
    app.launch(); rest(4)
    let skip = app.descendants(matching: .any)["Skip for now"].firstMatch
    XCTAssert(skip.waitForExistence(timeout: 20)); skip.tap(); rest(1.5)
    shot("app-skip")
    let sample = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'sample'")).allElementsBoundByIndex.last { $0.isHittable }
    XCTAssertNotNil(sample); sample!.tap(); rest(6)
    shot("app-sample")
    home(); rest(4)
    shot("home-sample"); dump("home-sample")
  }
}
