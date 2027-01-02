import Foundation

extension Board {
    /// Shown in the widget gallery before anything is known.
    public static func sample(now: Date) -> Board {
        func row(_ name: String, _ color: String, _ headsign: String, _ minutes: Int) -> BoardRow {
            BoardRow(
                style: RouteStyle(name: name, color: color, text: "ffffff", w: 1, r: 0.5, f: 0.58),
                headsign: headsign,
                times: [minutes, minutes + 12].map { Departure(at: now.addingTimeInterval(TimeInterval($0 * 60)), realtime: true, crowd: 1) },
                disrupted: false
            )
        }
        return Board(
            content: .list([row("B", "479a45", "Oxford", 4), row("A", "3376b8", "L'Étoile", 5), row("D", "de9917", "Gares", 7)]),
            stopId: nil, stopName: "Victor Hugo", show: .clock, now: now
        )
    }
}
