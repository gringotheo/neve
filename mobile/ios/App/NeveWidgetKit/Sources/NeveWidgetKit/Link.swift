import Foundation

/// The address a tap on the widget opens, and the stop waiting for the page to ask for it.
public enum WidgetLink {
    public static let arrived = Notification.Name("neve.widget.link")

    public static func url(stop: String) -> URL? {
        var parts = URLComponents()
        parts.scheme = "neve"
        parts.host = "stop"
        parts.queryItems = [URLQueryItem(name: "id", value: stop)]
        return parts.url
    }

    public static func stop(from url: URL) -> String? {
        guard url.scheme == "neve", url.host == "stop",
              let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "id" })?.value,
              id.range(of: "^[A-Za-z]+:[A-Za-z0-9_-]+$", options: .regularExpression) != nil
        else { return nil }
        return id
    }

    // Only touched on the main thread.
    private static var pending: String?

    public static func open(_ url: URL) {
        guard let id = stop(from: url) else { return }
        pending = id
        NotificationCenter.default.post(name: arrived, object: nil)
    }

    /// Given once.
    public static func take() -> String? {
        defer { pending = nil }
        return pending
    }
}
