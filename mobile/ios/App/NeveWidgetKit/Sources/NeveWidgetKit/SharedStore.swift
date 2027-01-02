import Foundation

/// Files shared by the app and the widget through the App Group. Without the group (an unsigned
/// build) each side falls back to its own folder and nothing breaks.
public struct SharedStore {
    private let folder: URL

    public init(folder: URL) {
        self.folder = folder
    }

    public init() {
        var base: URL?
        if let group = Bundle.main.object(forInfoDictionaryKey: "NeveAppGroup") as? String {
            base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        }
        let own = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        folder = (base ?? own ?? FileManager.default.temporaryDirectory).appendingPathComponent("widget", isDirectory: true)
    }

    private func file(_ name: String) -> URL { folder.appendingPathComponent(name) }

    private func read(_ name: String) -> Data? { try? Data(contentsOf: file(name)) }

    private func write(_ data: Data, _ name: String) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: file(name), options: .atomic)
    }

    public func snapshot() -> Snapshot {
        read("snapshot.json").flatMap(Snapshot.decode) ?? Snapshot()
    }

    /// `true` when something changed, so the widget has to be drawn again.
    @discardableResult
    public func save(snapshot data: Data) -> Bool {
        guard let new = Snapshot.decode(data), new != snapshot() else { return false }
        write(data, "snapshot.json")
        // Kept after a favourite is removed: a widget may still show that stop.
        var names = self.names()
        for stop in new.stops { names[stop.id] = stop.name }
        if let encoded = try? JSONEncoder().encode(names) { write(encoded, "names.json") }
        return true
    }

    private func names() -> [String: String] {
        read("names.json").flatMap { try? JSONDecoder().decode([String: String].self, from: $0) } ?? [:]
    }

    public func stopName(_ id: String) -> String? {
        snapshot().stops.first { $0.id == id }?.name ?? names()[id]
    }

    private struct Saved: Codable {
        var fetched: Date
        var body: Data
    }

    private func answerFile(_ stop: String) -> String {
        let safe = String(stop.map { (c: Character) -> Character in c.isLetter || c.isNumber ? c : "_" })
        return "stop-" + safe + ".json"
    }

    public func save(answer body: Data, stop: String, fetched: Date) {
        if let data = try? JSONEncoder().encode(Saved(fetched: fetched, body: body)) { write(data, answerFile(stop)) }
    }

    public func answer(stop: String) -> StopData? {
        guard let data = read(answerFile(stop)), let saved = try? JSONDecoder().decode(Saved.self, from: data),
              let patterns = PatternTimes.decode(saved.body) else { return nil }
        return StopData(patterns: patterns, fetched: saved.fetched)
    }

    public func save(disruptions: [Disruption]) {
        if let data = try? JSONEncoder().encode(disruptions) { write(data, "disruptions.json") }
    }

    public func disruptions() -> [Disruption] {
        read("disruptions.json").flatMap { try? JSONDecoder().decode([Disruption].self, from: $0) } ?? []
    }
}
