import Foundation

/// One passage, as an absolute time so the minutes can go down without the network.
public struct Departure: Equatable {
    public var at: Date
    public var realtime: Bool
    /// 1 to 3, only when M says.
    public var crowd: Int?

    public init(at: Date, realtime: Bool, crowd: Int? = nil) {
        self.at = at
        self.realtime = realtime
        self.crowd = crowd
    }
}

/// A line going to one destination.
public struct DepartureRow: Equatable {
    public var routeId: String
    public var headsign: String
    public var dir: Int
    public var times: [Departure]

    public init(routeId: String, headsign: String, dir: Int, times: [Departure]) {
        self.routeId = routeId
        self.headsign = headsign
        self.dir = dir
        self.times = times
    }
}

public func routeId(ofPattern id: String) -> String {
    id.split(separator: ":", omittingEmptySubsequences: false).prefix(2).joined(separator: ":")
}

/// The same rows as the app's stop screen: one per line and destination, soonest first,
/// without cancelled and gone passages.
public func departureRows(_ patterns: [PatternTimes], now: Date) -> [DepartureRow] {
    var rows: [String: DepartureRow] = [:]
    for p in patterns {
        let route = routeId(ofPattern: p.pattern.id)
        var headsign = cleanName(p.pattern.desc ?? "")
        if headsign.isEmpty { headsign = cleanName(p.pattern.lastStopName ?? "") }
        let parts = p.pattern.id.split(separator: ":")
        let dir = p.pattern.dir ?? (parts.count > 2 ? Int(parts[2]) ?? 0 : 0)
        let key = route + "|" + headsign
        var row = rows[key] ?? DepartureRow(routeId: route, headsign: headsign, dir: dir, times: [])
        for t in p.times {
            if t.cancelled == true { continue }
            let at = Date(timeIntervalSince1970: TimeInterval(t.serviceDay + t.realtimeDeparture))
            if at < now { continue }
            var crowd: Int?
            if let level = t.occupancyId, (1...3).contains(level) { crowd = level }
            row.times.append(Departure(at: at, realtime: t.realtime ?? false, crowd: crowd))
        }
        rows[key] = row
    }
    return rows.values
        .filter { !$0.times.isEmpty }
        .map { row -> DepartureRow in
            var sorted = row
            sorted.times.sort { $0.at < $1.at }
            return sorted
        }
        .sorted { a, b in
            if a.times[0].at != b.times[0].at { return a.times[0].at < b.times[0].at }
            if a.headsign != b.headsign { return a.headsign.localizedStandardCompare(b.headsign) == .orderedAscending }
            return a.routeId < b.routeId
        }
}
