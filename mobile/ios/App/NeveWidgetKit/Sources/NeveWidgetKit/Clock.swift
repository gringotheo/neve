import Foundation

/// The network runs on Grenoble time, whatever the phone's zone.
public enum Clock {
    private static func formatter(_ format: String) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "Europe/Paris")
        f.dateFormat = format
        return f
    }

    private static let timeFormatter = formatter("HH:mm")
    private static let sortableFormatter = formatter("yyyyMMddHHmm")

    public static func time(_ date: Date) -> String { timeFormatter.string(from: date) }

    static func sortable(_ date: Date) -> String { sortableFormatter.string(from: date) }
}

public enum ShowAs: String, CaseIterable {
    case clock, minutes
}

public enum TimeLabel: Equatable {
    case soon
    case minutes(Int)
    case clock(String)
}

public func timeLabel(_ at: Date, now: Date, show: ShowAs) -> TimeLabel {
    if show == .clock { return .clock(Clock.time(at)) }
    let seconds = at.timeIntervalSince(now)
    if seconds < 60 { return .soon }
    let minutes = Int(seconds / 60)
    return minutes < 60 ? .minutes(minutes) : .clock(Clock.time(at))
}
