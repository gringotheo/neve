import Foundation

/// M's open API. Every call names our site: without it M answers 200 with an error.
public struct MClient {
    private static let base = "https://data.mobilites-m.fr/api"
    private let store: SharedStore

    public init(store: SharedStore) {
        self.store = store
    }

    private func get(_ path: String) async -> Data? {
        guard let url = URL(string: MClient.base + path) else { return nil }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        request.setValue("https://gringotheo.github.io", forHTTPHeaderField: "Origin")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }

    /// A new answer, else the saved one marked as failed.
    public func stop(_ id: String) async -> StopData {
        let code = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? id
        if let body = await get("/routers/default/index/clusters/\(code)/stoptimes"), let patterns = PatternTimes.decode(body) {
            let now = Date()
            store.save(answer: body, stop: id, fetched: now)
            return StopData(patterns: patterns, fetched: now)
        }
        var saved = store.answer(stop: id) ?? StopData(patterns: nil, fetched: Date())
        saved.failed = true
        return saved
    }

    /// A failure keeps the last list: disruptions never hide the departures.
    public func disruptions() async -> [Disruption] {
        if let body = await get("/dyn/evt/json"), let list = decodeDisruptions(body) {
            store.save(disruptions: list)
            return list
        }
        return store.disruptions()
    }
}
