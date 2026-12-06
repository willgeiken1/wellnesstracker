import ActivityKit
import ExpoModulesCore

/// The JavaScript side of the workout activity (src/features/workout/live-activity.ts). State goes in as JSON.
public class InsightLiveActivityModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("InsightLiveActivity")

    /// A widget button changed the workout: call peekActions, save what it returns, then ackActions.
    Events("onAction")

    OnStartObserving {
      self.observer = NotificationCenter.default.addObserver(forName: WorkoutActivityStore.changed, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onAction", [:])
      }
    }

    OnStopObserving {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }

    /// Live Activities are on for Insight (Settings › Insight › Live Activities).
    Function("isEnabled") { () -> Bool in
      ActivityAuthorizationInfo().areActivitiesEnabled
    }

    /// Shows the workout, or ends the activity when `state` is null. Returns shown, updated, ended, pending or off.
    AsyncFunction("sync") { (attributes: String, state: String?) async throws -> String in
      // No workout: nothing to decode, end what a previous run left (a finished workout's summary stays).
      guard let state else { await WorkoutActivityStore.shared.endAll(keepSummary: true); return "ended" }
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
      await WorkoutActivityStore.shared.endAll()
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
  }

  private static func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
  }
}
