import Foundation

/// The widget's words, in French (default) or English.
public struct Words {
    private let bundle: Bundle

    public init(language: String) {
        let code = language.hasPrefix("en") ? "en" : "fr"
        if let path = Bundle.module.path(forResource: code, ofType: "lproj"), let found = Bundle(path: path) {
            bundle = found
        } else {
            bundle = .module
        }
    }

    /// The language the running app or widget is shown in.
    public static var current: Words { Words(language: Bundle.main.preferredLocalizations.first ?? "fr") }

    public func callAsFunction(_ key: String) -> String {
        bundle.localizedString(forKey: key, value: key, table: nil)
    }

    public func callAsFunction(_ key: String, _ value: String) -> String {
        String(format: callAsFunction(key), value)
    }
}
