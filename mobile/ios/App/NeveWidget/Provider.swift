import Foundation
import NeveWidgetKit
import WidgetKit

struct BoardEntry: TimelineEntry {
    let date: Date
    let small: Board
    let medium: Board
}

struct Provider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BoardEntry {
        let sample = Board.sample(now: Date())
        return BoardEntry(date: sample.now, small: sample, medium: sample)
    }

    func snapshot(for configuration: BoardIntent, in context: Context) async -> BoardEntry {
        let store = SharedStore()
        let settings = resolve(configuration, store)
        // The gallery must answer at once: saved data, else an example.
        var data = settings.stopId.flatMap { store.answer(stop: $0) }
        if data == nil {
            if context.isPreview { return placeholder(in: context) }
            if let stop = settings.stopId { data = await MClient(store: store).stop(stop) }
        }
        let result = entry(at: Date(), settings, data, store.snapshot(), store.disruptions())
        if context.isPreview && result.medium.rows.isEmpty { return placeholder(in: context) }
        return result
    }

    func timeline(for configuration: BoardIntent, in context: Context) async -> Timeline<BoardEntry> {
        let store = SharedStore()
        let client = MClient(store: store)
        let settings = resolve(configuration, store)
        let snapshot = store.snapshot()
        var data: StopData?
        var disruptions: [Disruption] = []
        if let stop = settings.stopId {
            async let answer = client.stop(stop)
            async let events = client.disruptions()
            data = await answer
            disruptions = await events
        }
        let now = Date()
        let first = entry(at: now, settings, data, snapshot, disruptions)
        let entries = Plan.entryDates(data: data, shown: first.medium.rows, now: now).map { entry(at: $0, settings, data, snapshot, disruptions) }
        let next = Plan.nextFetch(board: first.medium, failed: data?.failed ?? false, now: now)
        return Timeline(entries: entries, policy: .after(next))
    }

    private func resolve(_ configuration: BoardIntent, _ store: SharedStore) -> BoardSettings {
        let favourite = store.snapshot().stops.first
        let id = configuration.stop?.id ?? favourite?.id
        let name = id.flatMap { store.stopName($0) } ?? configuration.stop?.name ?? ""
        var line = configuration.line?.id
        if line == LineEntity.all.id { line = nil }
        let headsign = line.flatMap { configuration.direction?.headsign(of: $0) }
        let show: ShowAs = configuration.show == .minutes ? .minutes : .clock
        return BoardSettings(stopId: id, stopName: name, line: line, headsign: headsign, show: show)
    }

    private func entry(at date: Date, _ settings: BoardSettings, _ data: StopData?, _ snapshot: Snapshot, _ disruptions: [Disruption]) -> BoardEntry {
        func board(_ size: BoardSize) -> Board {
            Board.make(settings: settings, size: size, data: data, routes: snapshot.routes, disruptions: disruptions, now: date)
        }
        return BoardEntry(date: date, small: board(.small), medium: board(.medium))
    }
}
