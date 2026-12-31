import AppIntents
import SwiftUI
import WidgetKit

// The Home Screen and Lock Screen widgets, in the same extension as the workout Live Activity. The app writes what they
// draw (InsightWidgetShared.swift); they ask iOS to draw again only when a day turns over, a rest ends or Undo goes.

// MARK: what a person can choose (hold the widget, Edit Widget)

enum InsightLookOption: String, AppEnum {
  case landscape, ridgeRule
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Look"
  static let caseDisplayRepresentations: [InsightLookOption: DisplayRepresentation] = [
    .landscape: DisplayRepresentation(title: "Landscape", subtitle: "The picture fills up as your day does"),
    .ridgeRule: DisplayRepresentation(title: "Ridge rule", subtitle: "Matches your Live Activity"),
  ]
  var look: InsightLook { self == .landscape ? .landscape : .ridgeRule }
}

struct InsightWidgetOptions: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Insight widget"
  static let isDiscoverable = false
  @Parameter(title: "Look", default: .landscape) var look: InsightLookOption
  @Parameter(title: "Hide when locked", default: true) var hideWhenLocked: Bool
  init() {}
}

struct InsightLockOptions: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Insight on the Lock Screen"
  static let isDiscoverable = false
  @Parameter(title: "Show numbers", default: false) var showNumbers: Bool
  init() {}
}

// MARK: the Water buttons. They run here, in the widget's own process: the app need not be open, and is not opened.

struct AddWidgetWaterIntent: AppIntent {
  static let title: LocalizedStringResource = "Add water"
  static let isDiscoverable = false
  @Parameter(title: "Container") var container: String
  @Parameter(title: "Name") var name: String
  @Parameter(title: "Ounces") var oz: Double
  @Parameter(title: "Icon") var icon: String
  @Parameter(title: "Account") var account: String
  init() {}
  init(_ c: InsightWidgetContainer, account: String) {
    container = c.id; name = c.name; oz = c.oz; icon = c.icon
    self.account = account
  }
  func perform() async throws -> some IntentResult {
    InsightWidgetStore.drink(InsightWidgetContainer(id: container, name: name, oz: oz, icon: icon), account: account)
    InsightWidgetSignal.pressed()
    return .result()
  }
}

struct UndoWidgetWaterIntent: AppIntent {
  static let title: LocalizedStringResource = "Undo water"
  static let isDiscoverable = false
  @Parameter(title: "Drink") var drink: String
  init() {}
  init(_ drink: String) { self.drink = drink }
  func perform() async throws -> some IntentResult {
    InsightWidgetStore.undo(drink)
    InsightWidgetSignal.pressed()
    return .result()
  }
}

enum InsightWidgetSignal {
  /// Tells the app, if it is running, and has every Water widget draw the new total.
  static func pressed() {
    CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(InsightWidgetStore.pressed as CFString), nil, nil, true)
    WidgetCenter.shared.reloadTimelines(ofKind: InsightWidgetKind.water)
    WidgetCenter.shared.reloadTimelines(ofKind: InsightWidgetKind.waterLock)
  }
}

/// A control on a widget, backed by its intent or link.
struct InsightWidgetButton<Label: View>: View {
  let action: InsightAction
  @ViewBuilder let label: () -> Label
  var body: some View {
    switch action {
    case .drink(let c, let account): Button(intent: AddWidgetWaterIntent(c, account: account)) { label() }.buttonStyle(.plain)
    case .undo(let id): Button(intent: UndoWidgetWaterIntent(id)) { label() }.buttonStyle(.plain)
    case .workout(let command, let seen): Button(intent: WorkoutWidgetIntent(command, seen)) { label() }.buttonStyle(.plain)
    case .open(let url): Link(destination: url) { label() }
    }
  }
}

// MARK: timelines

struct InsightEntry<Options: WidgetConfigurationIntent>: TimelineEntry {
  let date: Date
  let world: InsightWidgetWorld
  let options: Options
}

struct InsightProvider<Options: WidgetConfigurationIntent>: AppIntentTimelineProvider {
  typealias Entry = InsightEntry<Options>
  typealias Intent = Options

  func placeholder(in context: Context) -> Entry { Entry(date: .now, world: InsightWidgetStore.world(), options: Options()) }
  func snapshot(for options: Options, in context: Context) async -> Entry { Entry(date: .now, world: InsightWidgetStore.world(), options: options) }
  func timeline(for options: Options, in context: Context) async -> Timeline<Entry> {
    let world = InsightWidgetStore.world(), now = Date()
    let moments = [now] + world.moments(after: now.timeIntervalSince1970 * 1000).prefix(20).map { Date(timeIntervalSince1970: $0 / 1000) }
    // The app reloads the widgets after every change, so nothing here needs polling.
    return Timeline(entries: moments.map { Entry(date: $0, world: world, options: options) }, policy: .atEnd)
  }
}

// MARK: Home Screen

struct InsightHomeView: View {
  enum Which { case workout, food, water }
  let which: Which
  let entry: InsightEntry<InsightWidgetOptions>
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    GeometryReader { g in
      let scene = scene(g.size)
      Group {
        switch which {
        case .workout: InsightWorkoutWidget(scene: scene).widgetURL(InsightWorkoutWidget.link(scene))
        case .food: InsightFoodWidget(scene: scene).widgetURL(InsightLink.food)
        case .water: InsightWaterWidget(scene: scene).widgetURL(InsightLink.water)
        }
      }
    }
    .containerBackground(for: .widget) { InsightBackground(scene: scene(CGSize(width: 158, height: 158))) }
  }
  private func scene(_ size: CGSize) -> InsightScene {
    InsightScene(world: entry.world, look: entry.options.look.look, size: size, now: entry.date, dark: scheme == .dark, tinted: mode != .fullColor, hideLocked: entry.options.hideWhenLocked)
  }
}

struct InsightWorkoutHome: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: InsightWidgetKind.workout, intent: InsightWidgetOptions.self, provider: InsightProvider<InsightWidgetOptions>()) { InsightHomeView(which: .workout, entry: $0) }
      .configurationDisplayName("Workout").description("Today's workout, and your sets and rest while you train.")
      .supportedFamilies([.systemSmall, .systemMedium]).contentMarginsDisabled()
  }
}
struct InsightFoodHome: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: InsightWidgetKind.food, intent: InsightWidgetOptions.self, provider: InsightProvider<InsightWidgetOptions>()) { InsightHomeView(which: .food, entry: $0) }
      .configurationDisplayName("Food").description("What's left today, with protein, carbs and fat.")
      .supportedFamilies([.systemSmall, .systemMedium]).contentMarginsDisabled()
  }
}
struct InsightWaterHome: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: InsightWidgetKind.water, intent: InsightWidgetOptions.self, provider: InsightProvider<InsightWidgetOptions>()) { InsightHomeView(which: .water, entry: $0) }
      .configurationDisplayName("Water").description("Add a drink with one tap, without opening Insight.")
      .supportedFamilies([.systemSmall, .systemMedium]).contentMarginsDisabled()
  }
}

// MARK: Lock Screen

struct InsightFoodLock: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: InsightWidgetKind.foodLock, intent: InsightLockOptions.self, provider: InsightProvider<InsightLockOptions>()) { entry in
      let ms = entry.date.timeIntervalSince1970 * 1000, day = entry.world.account == nil ? nil : entry.world.foodDay(ms)
      let eaten = day.map { ms < $0.end ? $0.eaten ?? 0 : 0 } ?? 0, goal = day?.goal ?? 0
      let hidden = !entry.options.showNumbers || entry.world.snapshot?.hideFood == true || day == nil || (day?.logged == true && day?.eaten == nil)
      InsightLockRing(share: goal > 0 ? eaten / goal : 0, icon: .meal, number: hidden ? nil : WorkoutActivityMath.grouped(eaten >= goal ? eaten : goal - eaten))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(entry.world.snapshot?.words["food"] ?? "Food")
        .widgetURL(InsightLink.food).containerBackground(for: .widget) { AccessoryWidgetBackground() }
    }
    .configurationDisplayName("Food").description("How far your day has come. No numbers unless you turn them on.").supportedFamilies([.accessoryCircular])
  }
}
struct InsightWaterLock: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: InsightWidgetKind.waterLock, intent: InsightLockOptions.self, provider: InsightProvider<InsightLockOptions>()) { entry in
      let water = entry.world.snapshot?.water, oz = entry.world.water(entry.date.timeIntervalSince1970 * 1000), goal = water?.goalOz ?? 0
      InsightLockRing(share: goal > 0 ? oz / goal : 0, icon: .drop, number: entry.options.showNumbers && water != nil ? InsightWaterMath.total(oz, water!.unit) : nil)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(entry.world.snapshot?.words["water"] ?? "Water")
        .widgetURL(InsightLink.water).containerBackground(for: .widget) { AccessoryWidgetBackground() }
    }
    .configurationDisplayName("Water").description("How far your day has come. No numbers unless you turn them on.").supportedFamilies([.accessoryCircular])
  }
}
struct InsightWorkoutLock: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: InsightWidgetKind.workoutLock, provider: InsightLockWorkoutProvider()) { entry in
      let ms = entry.date.timeIntervalSince1970 * 1000, world = entry.world, words = world.snapshot?.words ?? [:]
      let day = world.account == nil ? nil : world.trainingDay(ms), run = world.running(ms)
      Group {
        if let run {
          InsightLockWorkout(title: words["workout"] ?? "Workout", name: run.state.title, sets: world.hills(run).map(\.sets), share: Double(run.state.sets) / Double(max(1, run.state.total)))
        } else {
          InsightLockWorkout(title: words["today"] ?? "Today", name: name(day, words), sets: day?.sets ?? [], share: day?.kind == .done ? 1 : 0)
        }
      }
      .widgetURL(InsightLink.workout).containerBackground(for: .widget) { Color.clear }
    }
    .configurationDisplayName("Workout").description("Today's workout.").supportedFamilies([.accessoryRectangular])
  }
  private func name(_ day: InsightWidgetTrainingDay?, _ words: [String: String]) -> String {
    switch day?.kind {
    case .plan, .done: day?.name ?? ""
    case .rest: words["restDay"] ?? "Rest day"
    default: words["openInsight"] ?? "Tap to open Insight"
    }
  }
}
struct InsightLockWorkoutEntry: TimelineEntry { let date: Date; let world: InsightWidgetWorld }
struct InsightLockWorkoutProvider: TimelineProvider {
  func placeholder(in context: Context) -> InsightLockWorkoutEntry { InsightLockWorkoutEntry(date: .now, world: InsightWidgetStore.world()) }
  func getSnapshot(in context: Context, completion: @escaping (InsightLockWorkoutEntry) -> Void) { completion(placeholder(in: context)) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<InsightLockWorkoutEntry>) -> Void) {
    let world = InsightWidgetStore.world(), now = Date()
    let moments = [now] + world.moments(after: now.timeIntervalSince1970 * 1000).prefix(20).map { Date(timeIntervalSince1970: $0 / 1000) }
    completion(Timeline(entries: moments.map { InsightLockWorkoutEntry(date: $0, world: world) }, policy: .atEnd))
  }
}
