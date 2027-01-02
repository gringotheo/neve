import Foundation

/// When the widget's picture changes, and when to ask M again.
public enum Plan {
    public static let usual: TimeInterval = 20 * 60
    public static let afterFailure: TimeInterval = 5 * 60
    private static let shortest: TimeInterval = 2 * 60
    private static let horizon: TimeInterval = 60 * 60

    /// One picture a minute, plus the moments a shown departure goes or the times turn old, so
    /// the widget stays right even when iOS is late to ask for new data. `shown` are the rows on
    /// screen at `now`.
    public static func entryDates(data: StopData?, shown: [BoardRow], now: Date) -> [Date] {
        guard let data = data, data.patterns != nil else { return [now] }
        let end = now.addingTimeInterval(horizon)
        var dates = Set<Date>([now])
        // "4 min" becomes "3 min" just after a whole number of minutes before the departure.
        var offset: TimeInterval = 60
        if let first = shown.compactMap({ $0.times.first?.at }).min() {
            offset = first.timeIntervalSince(now).truncatingRemainder(dividingBy: 60) + 1
        }
        for i in 0..<60 { dates.insert(now.addingTimeInterval(offset + TimeInterval(i * 60))) }
        for row in shown {
            for time in row.times.prefix(4) { dates.insert(time.at.addingTimeInterval(1)) }
        }
        dates.insert(data.fetched.addingTimeInterval(Board.oldAfter + 1))
        return dates.filter { $0 >= now && $0 <= end }.sorted()
    }

    /// `board` is the picture at `now`.
    public static func nextFetch(board: Board, failed: Bool, now: Date) -> Date {
        if failed { return now.addingTimeInterval(afterFailure) }
        var next = now.addingTimeInterval(usual)
        // Sooner when a line on screen runs out of known departures.
        for row in board.rows {
            if let last = row.times.last?.at { next = min(next, last) }
        }
        return max(next, now.addingTimeInterval(shortest))
    }
}
