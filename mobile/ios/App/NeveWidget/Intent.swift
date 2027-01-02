import AppIntents
import NeveWidgetKit
import WidgetKit

// The four settings shown by "Modifier le widget".

struct StopEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "widget.stop"
    static var defaultQuery = StopQuery()

    var id: String
    var name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct StopQuery: EntityQuery {
    // Any id is answered: a stop removed from the favourites stays on the widget.
    func entities(for identifiers: [String]) async throws -> [StopEntity] {
        let store = SharedStore()
        return identifiers.map { StopEntity(id: $0, name: store.stopName($0) ?? $0) }
    }

    func suggestedEntities() async throws -> [StopEntity] {
        SharedStore().snapshot().stops.map { StopEntity(id: $0.id, name: $0.name) }
    }

    func defaultResult() async -> StopEntity? {
        SharedStore().snapshot().stops.first.map { StopEntity(id: $0.id, name: $0.name) }
    }
}

struct LineEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "widget.line"
    static var defaultQuery = LineQuery()
    static let all = LineEntity(id: "all", name: "")

    var id: String
    var name: String

    var displayRepresentation: DisplayRepresentation {
        if id == "all" { return DisplayRepresentation(title: "widget.allLines") }
        return DisplayRepresentation(title: "\(name)")
    }

    static func named(_ id: String, _ snapshot: Snapshot) -> LineEntity {
        if id == all.id { return all }
        return LineEntity(id: id, name: snapshot.routes[id]?.name ?? RouteStyle.unknown(id).name)
    }
}

/// M's answer for the stop, or the saved one: what serves it right now.
private func patterns(at stop: String) async -> [PatternTimes] {
    await MClient(store: SharedStore()).stop(stop).patterns ?? []
}

struct LineQuery: EntityQuery {
    @IntentParameterDependency<BoardIntent>(\.$stop)
    var board

    func entities(for identifiers: [String]) async throws -> [LineEntity] {
        let snapshot = SharedStore().snapshot()
        return identifiers.map { LineEntity.named($0, snapshot) }
    }

    func suggestedEntities() async throws -> [LineEntity] {
        let store = SharedStore()
        let snapshot = store.snapshot()
        let chosen: StopEntity? = board?.stop
        guard let stop = chosen?.id ?? snapshot.stops.first?.id else { return [LineEntity.all] }
        let answer = await patterns(at: stop)
        let ids = Set(answer.map { routeId(ofPattern: $0.pattern.id) })
        let lines = ids.map { LineEntity.named($0, snapshot) }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        return [LineEntity.all] + lines
    }

    func defaultResult() async -> LineEntity? { LineEntity.all }
}

/// The id is "line|destination", so a direction left over from another line counts as both.
struct DirectionEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "widget.direction"
    static var defaultQuery = DirectionQuery()
    static let both = DirectionEntity(id: "both")

    var id: String

    var headsign: String? {
        guard let i = id.firstIndex(of: "|") else { return nil }
        return String(id[id.index(after: i)...])
    }

    func headsign(of line: String) -> String? {
        id.hasPrefix(line + "|") ? headsign : nil
    }

    var displayRepresentation: DisplayRepresentation {
        if let headsign = headsign { return DisplayRepresentation(title: "\(headsign)") }
        return DisplayRepresentation(title: "widget.bothDirections")
    }
}

struct DirectionQuery: EntityQuery {
    // One each: a dependency is nil as soon as one of its parameters is unset.
    @IntentParameterDependency<BoardIntent>(\.$stop)
    var stopChoice

    @IntentParameterDependency<BoardIntent>(\.$line)
    var lineChoice

    func entities(for identifiers: [String]) async throws -> [DirectionEntity] {
        identifiers.map { DirectionEntity(id: $0) }
    }

    func suggestedEntities() async throws -> [DirectionEntity] {
        let chosenStop: StopEntity? = stopChoice?.stop
        let chosenLine: LineEntity? = lineChoice?.line
        guard let stop = chosenStop?.id ?? SharedStore().snapshot().stops.first?.id, let line = chosenLine?.id, line != LineEntity.all.id else { return [DirectionEntity.both] }
        var seen = Set<String>()
        var ways: [DirectionEntity] = []
        // Every destination listed, even one with no departure left today.
        let answer = await patterns(at: stop)
        for p in answer where routeId(ofPattern: p.pattern.id) == line {
            var headsign = cleanName(p.pattern.desc ?? "")
            if headsign.isEmpty { headsign = cleanName(p.pattern.lastStopName ?? "") }
            if seen.insert(headsign).inserted { ways.append(DirectionEntity(id: line + "|" + headsign)) }
        }
        return [DirectionEntity.both] + ways
    }

    func defaultResult() async -> DirectionEntity? { DirectionEntity.both }
}

enum ShowOption: String, AppEnum {
    case clock, minutes

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "widget.show"
    static var caseDisplayRepresentations: [ShowOption: DisplayRepresentation] = [
        .clock: "widget.show.clock",
        .minutes: "widget.show.minutes"
    ]
}

struct BoardIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "widget.title"
    static var description = IntentDescription("widget.description")

    @Parameter(title: "widget.stop")
    var stop: StopEntity?

    @Parameter(title: "widget.line")
    var line: LineEntity?

    @Parameter(title: "widget.direction")
    var direction: DirectionEntity?

    @Parameter(title: "widget.show", default: .clock)
    var show: ShowOption

    static var parameterSummary: some ParameterSummary {
        When(\.$line, identifier: .equalTo, "all") {
            Summary {
                \.$stop
                \.$line
                \.$show
            }
        } otherwise: {
            Summary {
                \.$stop
                \.$line
                \.$direction
                \.$show
            }
        }
    }
}

/// The refresh button: iOS draws the widget again once this has run.
struct RefreshIntent: AppIntent {
    static var title: LocalizedStringResource = "refresh"
    static var isDiscoverable: Bool = false

    func perform() async throws -> some IntentResult {
        .result()
    }
}
