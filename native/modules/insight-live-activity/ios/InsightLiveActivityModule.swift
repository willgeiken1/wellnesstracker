import ActivityKit
import ExpoModulesCore
import WidgetKit

/// The JavaScript side of the workout activity (src/features/workout/live-activity.ts). State goes in as JSON.
public class InsightLiveActivityModule: Module {
  private var observer: NSObjectProtocol?
  private var presses: InsightWidgetPresses?

  public func definition() -> ModuleDefinition {
    Name("InsightLiveActivity")

    /// A widget button changed the workout: call peekActions, save what it returns, then ackActions.
    /// A Water widget button left a tap: call peekWidgetPresses, save what it returns, then ackWidgetPresses.
    Events("onAction", "onWidgetPress")

    OnStartObserving {
      self.observer = NotificationCenter.default.addObserver(forName: WorkoutActivityStore.changed, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onAction", [:])
      }
      self.presses = InsightWidgetPresses { [weak self] in self?.sendEvent("onWidgetPress", [:]) }
    }

    OnStopObserving {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
      self.presses = nil
    }

    /// Live Activities are on for Insight (Settings › Insight › Live Activities).
    Function("isEnabled") { () -> Bool in
      ActivityAuthorizationInfo().areActivitiesEnabled
    }

    /// Shows the workout, or ends the activity when `state` is null. Returns shown, updated, ended, pending or off.
    AsyncFunction("sync") { (attributes: String, state: String?) async throws -> String in
      // No workout: nothing to decode, end what a previous run left (a finished workout's summary stays).
      guard let state else { await WorkoutActivityStore.shared.none(); return "ended" }
      let decoded = try Self.decode(WorkoutActivityAttributes.self, attributes)
      let content = try Self.decode(WorkoutActivityAttributes.ContentState.self, state)
      return await WorkoutActivityStore.shared.sync(attributes: decoded, state: content).rawValue
    }

    /// Ends the activity with the finished workout's summary, kept on the Lock Screen for `seconds`.
    AsyncFunction("finish") { (state: String, seconds: Double) async throws in
      let content = try Self.decode(WorkoutActivityAttributes.ContentState.self, state)
      await WorkoutActivityStore.shared.finish(state: content, after: seconds)
    }

    /// Ends every workout activity (signing out, another account) and takes back the rest alert it scheduled.
    AsyncFunction("end") { (alertId: String?) async in
      await WorkoutActivityStore.shared.forget()
      if let alertId { WorkoutActivityStore.cancelAlert(alertId) }
    }

    /// The button changes waiting to be saved, oldest first, as JSON. They stay queued until `ackActions`.
    Function("peekActions") { () -> String in
      let events = WorkoutActivityQueue.peek()
      guard let data = try? JSONEncoder().encode(events) else { return "[]" }
      return String(data: data, encoding: .utf8) ?? "[]"
    }

    /// The app saved the first `count` changes it was given: forget them.
    Function("ackActions") { (count: Int) in
      WorkoutActivityQueue.drop(count)
    }

    /// Hands the Home Screen and Lock Screen widgets what to draw. False when the shared storage isn't there.
    Function("setWidgets") { (snapshot: String) -> Bool in
      guard InsightWidgetStore.write(snapshot: snapshot) else { return false }
      WidgetCenter.shared.reloadAllTimelines()
      return true
    }

    /// The taps on the Water widget waiting to be saved, oldest first, as JSON. They stay until `ackWidgetPresses`.
    Function("peekWidgetPresses") { () -> String in
      guard let data = try? JSONEncoder().encode(InsightWidgetStore.presses()) else { return "[]" }
      return String(data: data, encoding: .utf8) ?? "[]"
    }

    /// The app saved these taps, and wrote a snapshot that counts them: forget them.
    Function("ackWidgetPresses") { (ids: [String]) in
      InsightWidgetStore.drop(ids)
    }
  }

  private static func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
  }
}

/// Hears a widget's tap from the widget's own process, while the app is running.
final class InsightWidgetPresses {
  private let heard: () -> Void

  init(_ heard: @escaping () -> Void) {
    self.heard = heard
    CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque(), { _, observer, _, _, _ in
      guard let observer else { return }
      let me = Unmanaged<InsightWidgetPresses>.fromOpaque(observer).takeUnretainedValue()
      DispatchQueue.main.async { [weak me] in me?.heard() }
    }, InsightWidgetStore.pressed as CFString, nil, .deliverImmediately)
  }

  deinit {
    CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque())
  }
}
