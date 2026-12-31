import ActivityKit
import Foundation
import UserNotifications
import WidgetKit

/// The changes widget buttons made that the app has not saved yet. Kept in the app's own defaults: the buttons run
/// in the app's process (LiveActivityIntent), even when the app is in the background.
public enum WorkoutActivityQueue {
  static let key = "insight.workoutActivity.events"
  private static let lock = NSLock()

  static func add(_ events: [WorkoutActivityEvent]) {
    lock.lock(); defer { lock.unlock() }
    let all = read() + events
    UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: key)
  }

  /// Every waiting change, oldest first. They stay queued until the app has saved them (`drop`).
  public static func peek() -> [WorkoutActivityEvent] {
    lock.lock(); defer { lock.unlock() }
    return read()
  }

  /// Forgets the oldest `count` changes, once the app has saved them. Presses made since stay queued.
  public static func drop(_ count: Int) {
    lock.lock(); defer { lock.unlock() }
    let rest = Array(read().dropFirst(max(0, count)))
    if rest.isEmpty { UserDefaults.standard.removeObject(forKey: key) }
    else { UserDefaults.standard.set(try? JSONEncoder().encode(rest), forKey: key) }
  }

  public static var isEmpty: Bool {
    lock.lock(); defer { lock.unlock() }
    return read().isEmpty
  }

  private static func read() -> [WorkoutActivityEvent] {
    guard let data = UserDefaults.standard.data(forKey: key) else { return [] }
    return (try? JSONDecoder().decode([WorkoutActivityEvent].self, from: data)) ?? []
  }
}

/// Starts, updates and ends the one workout activity, one change at a time.
public actor WorkoutActivityStore {
  public static let shared = WorkoutActivityStore()
  /// Posted after a widget button changed the activity, so the app saves the change.
  public static let changed = Notification.Name("InsightWorkoutActivityChanged")

  typealias Content = ActivityContent<WorkoutActivityAttributes.ContentState>

  private var activity: Activity<WorkoutActivityAttributes>? {
    Activity<WorkoutActivityAttributes>.activities.first { $0.activityState == .active || $0.activityState == .stale }
  }

  private static func now() -> Double { Date().timeIntervalSince1970 * 1000 }

  private static func content(_ state: WorkoutActivityAttributes.ContentState) -> Content {
    ActivityContent(state: state, staleDate: state.staleAt.map { Date(timeIntervalSince1970: $0 / 1000) }, relevanceScore: 100)
  }

  /// The workout as the buttons last left it. The kept copy is read first: it is written before the activity is asked to
  /// change, so two presses in a row never both start from the set before.
  private func current() -> InsightWidgetWorkout? {
    let kept = InsightWidgetStore.workout() ?? inMemory
    guard let activity else {
      // No activity (Live Activities are off, or it was swiped away): the Home Screen widget still has its workout.
      guard let kept, kept.state.phase != .fin, Self.now() < kept.until else { return nil }
      return kept
    }
    if let kept, kept.sessionId == activity.attributes.sessionId { return kept }
    return InsightWidgetWorkout(sessionId: activity.attributes.sessionId, labels: activity.attributes.labels, state: activity.content.state, logged: [], at: Self.now())
  }
  /// For a build without the shared storage.
  private var inMemory: InsightWidgetWorkout?

  /// Keeps the workout for the widgets and has them draw it. Nil: none is going.
  private func keep(_ workout: InsightWidgetWorkout?) {
    inMemory = workout
    InsightWidgetStore.write(workout: workout)
    WidgetCenter.shared.reloadTimelines(ofKind: InsightWidgetKind.workout)
  }

  /// A widget button: change the workout now, and leave the change for the app. `seen` is the set a Home Screen widget
  /// drew the button for.
  public func handle(_ command: WorkoutActivityCommand, seen: InsightWidgetSeen? = nil) async {
    guard var workout = current() else { WidgetCenter.shared.reloadTimelines(ofKind: InsightWidgetKind.workout); return }
    let now = Self.now()
    let events = workout.apply(command, seen: seen, now: now)
    guard !events.isEmpty else { WidgetCenter.shared.reloadTimelines(ofKind: InsightWidgetKind.workout); return }
    WorkoutActivityQueue.add(events)
    keep(workout)
    if let activity, activity.attributes.sessionId == workout.sessionId { await activity.update(Self.content(workout.state)) }
    Self.alert(workout.state, now: now)
    await MainActor.run { NotificationCenter.default.post(name: Self.changed, object: nil) }
  }

  public enum SyncResult: String { case shown, updated, ended, pending, off }

  /// Shows `state` for this workout, starting the activity when none is open. Leaves the activity alone while
  /// button changes wait to be saved (the app saves them first, then syncs again).
  public func sync(attributes: WorkoutActivityAttributes, state: WorkoutActivityAttributes.ContentState?) async -> SyncResult {
    // No workout: end one a previous run left, but keep a finished workout's summary for its time on screen.
    guard let state else { keep(nil); await endAll(keepSummary: true); return .ended }
    if !WorkoutActivityQueue.isEmpty {
      await MainActor.run { NotificationCenter.default.post(name: Self.changed, object: nil) }
      return .pending
    }
    let workout = InsightWidgetWorkout(sessionId: attributes.sessionId, labels: attributes.labels, state: state, logged: [], at: Self.now())
    if current().map({ $0.sessionId != workout.sessionId || $0.state != state || !$0.logged.isEmpty }) ?? true { keep(workout) }
    if let activity, activity.attributes == attributes {
      if activity.content.state != state { await activity.update(Self.content(state)) }
      return .updated
    }
    await endAll()
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return .off }
    do {
      _ = try Activity.request(attributes: attributes, content: Self.content(state), pushType: nil)
      return .shown
    } catch {
      return .off
    }
  }

  /// Ends the workout's activity with its summary, which stays on the Lock Screen for `seconds`.
  public func finish(state: WorkoutActivityAttributes.ContentState, after seconds: Double) async {
    keep(nil)
    let until = Date().addingTimeInterval(max(0, seconds))
    for activity in Activity<WorkoutActivityAttributes>.activities {
      await activity.end(Self.content(state), dismissalPolicy: seconds > 0 ? .after(until) : .immediate)
    }
  }

  /// No workout is going. A finished one's summary stays on the Lock Screen for its time.
  public func none() async {
    keep(nil)
    await endAll(keepSummary: true)
  }

  /// Nothing of the workout stays on a widget or the Lock Screen (signing out).
  public func forget() async {
    keep(nil)
    await endAll()
  }

  public func endAll(keepSummary: Bool = false) async {
    for activity in Activity<WorkoutActivityAttributes>.activities {
      if keepSummary, activity.activityState == .ended { continue }
      await activity.end(nil, dismissalPolicy: .immediate)
    }
  }

  /// Takes back a waiting rest alert, as when the account that scheduled it signs out.
  public static func cancelAlert(_ id: String) {
    UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
  }

  /// The rest alert the app keeps (REMINDER_ID_PREFIX + "rest"): moved with the rest the widget started, moved or skipped.
  private static func alert(_ state: WorkoutActivityAttributes.ContentState, now: Double) {
    guard let alert = state.alert else { return }
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: [alert.id])
    guard state.resting(now), let end = state.restEnd else { return }
    let body = UNMutableNotificationContent()
    body.title = alert.title
    body.body = alert.body
    body.sound = .default
    let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, (end - now) / 1000), repeats: false)
    center.add(UNNotificationRequest(identifier: alert.id, content: body, trigger: trigger))
  }
}
