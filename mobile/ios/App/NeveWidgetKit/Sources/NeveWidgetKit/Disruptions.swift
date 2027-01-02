import Foundation

/// A disruption of some lines between two Grenoble dates, kept as comparable text.
public struct Disruption: Codable, Equatable {
    public var routeIds: [String]
    public var from: String?
    public var to: String?
}

private struct Event: Decodable {
    var visibleTC: Bool?
    var listeLigne: String?
    var dateDebut: String?
    var dateFin: String?
}

/// Lets one odd event be skipped without losing the others.
private struct Lenient<Value: Decodable>: Decodable {
    var value: Value?
    init(from decoder: Decoder) throws {
        value = try? Value(from: decoder)
    }
}

/// "16/11/2026 16:12" → "202611161612".
private func sortable(_ date: String?) -> String? {
    guard let date = date, date.count >= 16 else { return nil }
    let c = Array(date.prefix(16))
    guard c[2] == "/", c[5] == "/", c[10] == " ", c[13] == ":" else { return nil }
    let parts: [ArraySlice<Character>] = [c[6...9], c[3...4], c[0...1], c[11...12], c[14...15]]
    let text = parts.map { String($0) }.joined()
    return text.allSatisfy { $0.isNumber } ? text : nil
}

/// The transit events of M's answer that name lines. `nil` when it isn't that answer.
public func decodeDisruptions(_ data: Data) -> [Disruption]? {
    guard let events = try? JSONDecoder().decode([String: Lenient<Event>].self, from: data) else { return nil }
    return events.values.compactMap { item -> Disruption? in
        guard let e = item.value, e.visibleTC == true, let lines = e.listeLigne else { return nil }
        let ids = lines.split(separator: ",").compactMap { line -> String? in
            let text = line.trimmingCharacters(in: .whitespaces)
            if text.isEmpty { return nil }
            guard let i = text.firstIndex(of: "_") else { return text }
            return String(text[..<i]) + ":" + String(text[text.index(after: i)...])
        }
        return ids.isEmpty ? nil : Disruption(routeIds: ids, from: sortable(e.dateDebut), to: sortable(e.dateFin))
    }
}

/// The lines disrupted at that moment.
public func disruptedRoutes(_ list: [Disruption], at date: Date) -> Set<String> {
    let now = Clock.sortable(date)
    var ids = Set<String>()
    for d in list {
        if let from = d.from, from > now { continue }
        if let to = d.to, to < now { continue }
        ids.formUnion(d.routeIds)
    }
    return ids
}
