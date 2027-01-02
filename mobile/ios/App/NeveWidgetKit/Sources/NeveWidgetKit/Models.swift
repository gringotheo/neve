import Foundation

/// What the site sends: the favourite stops and how each line's badge looks.
public struct Snapshot: Codable, Equatable {
    public struct Stop: Codable, Equatable {
        public var id: String
        public var name: String

        public init(id: String, name: String) {
            self.id = id
            self.name = name
        }
    }

    public var v: Int
    public var stops: [Stop]
    public var routes: [String: RouteStyle]

    public init(v: Int = 1, stops: [Stop] = [], routes: [String: RouteStyle] = [:]) {
        self.v = v
        self.stops = stops
        self.routes = routes
    }

    public static func decode(_ data: Data) -> Snapshot? {
        guard let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data), snapshot.v == 1 else { return nil }
        return snapshot
    }
}

/// A line badge: width, corner radius and font size are shares of its height.
public struct RouteStyle: Codable, Equatable {
    public var name: String
    public var color: String
    public var text: String
    public var w: Double
    public var r: Double
    public var f: Double

    public init(name: String, color: String, text: String, w: Double, r: Double, f: Double) {
        self.name = name
        self.color = color
        self.text = text
        self.w = w
        self.r = r
        self.f = f
    }

    /// For a line the site has not described yet: a grey round with its code.
    public static func unknown(_ routeId: String) -> RouteStyle {
        let name = routeId.split(separator: ":").last.map(String.init) ?? routeId
        return RouteStyle(name: name, color: "888888", text: "FFFFFF", w: 1, r: 0.5, f: name.count > 1 ? 0.46 : 0.58)
    }
}

/// One entry of M's stoptimes answer.
public struct PatternTimes: Decodable, Equatable {
    public struct Pattern: Decodable, Equatable {
        public var id: String
        public var desc: String?
        public var lastStopName: String?
        public var dir: Int?
    }

    public struct Time: Decodable, Equatable {
        public var serviceDay: Int
        public var realtimeDeparture: Int
        public var realtime: Bool?
        public var cancelled: Bool?
        public var occupancyId: Int?
    }

    public var pattern: Pattern
    public var times: [Time]

    /// `nil` for anything but the list of patterns, such as M's "Missing origin header".
    public static func decode(_ data: Data) -> [PatternTimes]? {
        try? JSONDecoder().decode([PatternTimes].self, from: data)
    }
}
