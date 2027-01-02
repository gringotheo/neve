import Foundation

/// The widget's settings, once resolved.
public struct BoardSettings: Equatable {
    public var stopId: String?
    public var stopName: String
    /// `nil` for all lines.
    public var line: String?
    /// `nil` for both directions.
    public var headsign: String?
    public var show: ShowAs

    public init(stopId: String?, stopName: String, line: String? = nil, headsign: String? = nil, show: ShowAs = .clock) {
        self.stopId = stopId
        self.stopName = stopName
        self.line = line
        self.headsign = headsign
        self.show = show
    }
}

/// What is known about the stop: M's last good answer, and whether asking again just failed.
public struct StopData {
    public var patterns: [PatternTimes]?
    public var fetched: Date
    public var failed: Bool

    public init(patterns: [PatternTimes]?, fetched: Date, failed: Bool = false) {
        self.patterns = patterns
        self.fetched = fetched
        self.failed = failed
    }
}

public struct BoardRow: Equatable {
    public var style: RouteStyle
    public var headsign: String
    public var times: [Departure]
    public var disrupted: Bool
}

public enum BoardContent: Equatable {
    case noFavorite
    case unavailable
    case empty
    /// All lines, soonest first; also both directions on the small size.
    case list([BoardRow])
    /// One line, one direction.
    case single(BoardRow)
    /// One line, both directions (medium size).
    case both(BoardRow, BoardRow)
}

public enum BoardSize {
    case small, medium
}

/// Everything one picture of the widget shows.
public struct Board: Equatable {
    public var content: BoardContent
    public var stopId: String?
    public var stopName: String
    public var show: ShowAs
    public var now: Date
    /// Set when the times are getting old: the moment they were asked.
    public var oldSince: Date?

    public init(content: BoardContent, stopId: String?, stopName: String, show: ShowAs, now: Date, oldSince: Date? = nil) {
        self.content = content
        self.stopId = stopId
        self.stopName = stopName
        self.show = show
        self.now = now
        self.oldSince = oldSince
    }

    /// Opens the stop in the app.
    public var url: URL? { stopId.flatMap { WidgetLink.url(stop: $0) } }

    public static let oldAfter: TimeInterval = 10 * 60

    public static func make(settings: BoardSettings, size: BoardSize, data: StopData?, routes: [String: RouteStyle], disruptions: [Disruption], now: Date) -> Board {
        var board = Board(content: .noFavorite, stopId: settings.stopId, stopName: settings.stopName, show: settings.show, now: now)
        guard settings.stopId != nil else { return board }
        guard let data = data, let patterns = data.patterns else {
            board.content = .unavailable
            return board
        }
        if data.failed || now.timeIntervalSince(data.fetched) > oldAfter { board.oldSince = data.fetched }
        let disrupted = disruptedRoutes(disruptions, at: now)
        func make(_ row: DepartureRow) -> BoardRow {
            BoardRow(style: routes[row.routeId] ?? .unknown(row.routeId), headsign: row.headsign, times: row.times, disrupted: disrupted.contains(row.routeId))
        }

        func chosen(at date: Date) -> [DepartureRow] {
            let all = departureRows(patterns, now: date)
            guard let line = settings.line else { return all }
            return all.filter { $0.routeId == line && (settings.headsign == nil || $0.headsign == settings.headsign) }
        }

        let rows = chosen(at: now)
        if rows.isEmpty {
            // An old answer that has run out says nothing about the vehicles still running.
            let ranOut = board.oldSince != nil && !chosen(at: data.fetched).isEmpty
            board.content = data.failed || ranOut ? .unavailable : .empty
        } else if settings.line == nil {
            board.content = .list(rows.prefix(size == .small ? 2 : 3).map(make))
        } else if settings.headsign != nil {
            board.content = .single(make(rows[0]))
        } else {
            // The soonest destination of each direction, always in the same order.
            var ways: [DepartureRow] = []
            for row in rows where !ways.contains(where: { $0.dir == row.dir }) { ways.append(row) }
            ways.sort { $0.dir < $1.dir }
            if ways.count < 2 {
                board.content = .single(make(ways[0]))
            } else if size == .small {
                board.content = .list(ways.prefix(2).map(make))
            } else {
                board.content = .both(make(ways[0]), make(ways[1]))
            }
        }
        return board
    }

    /// The rows on screen.
    public var rows: [BoardRow] {
        switch content {
        case .list(let rows): return rows
        case .single(let row): return [row]
        case .both(let a, let b): return [a, b]
        case .noFavorite, .unavailable, .empty: return []
        }
    }
}
