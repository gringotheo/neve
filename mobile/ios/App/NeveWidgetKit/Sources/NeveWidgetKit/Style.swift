import CoreText
import SwiftUI

extension Color {
    init(hex: String) {
        let value = UInt64(hex, radix: 16) ?? 0x888888
        self.init(.sRGB, red: Double((value >> 16) & 255) / 255, green: Double((value >> 8) & 255) / 255, blue: Double(value & 255) / 255, opacity: 1)
    }
}

public struct Theme {
    public let surface, text, muted, line, accent, soft, live, warn: Color

    /// Tinted and clear Home Screens keep only opacity: one ink, told apart by how strong it is.
    public let tinted: Bool

    public init(_ scheme: ColorScheme, tinted: Bool = false) {
        self.tinted = tinted
        let dark = scheme == .dark
        let ink = Color(hex: dark ? "e4eded" : "16323a")
        surface = Color(hex: dark ? "172425" : "ffffff")
        text = ink
        muted = tinted ? ink.opacity(0.7) : Color(hex: dark ? "8fa3a7" : "55696e")
        line = tinted ? ink.opacity(0.25) : Color(hex: dark ? "243536" : "e2eaea")
        accent = tinted ? ink : Color(hex: dark ? "3db5b2" : "1f7573")
        soft = tinted ? ink.opacity(0.18) : Color(hex: dark ? "1d3536" : "e6f0ef")
        live = tinted ? ink : Color(hex: dark ? "3fb984" : "1f8a62")
        warn = tinted ? ink : Color(hex: dark ? "ff8a5c" : "c0461b")
    }
}

/// Manrope from the package; the system font if it can't be registered.
enum Fonts {
    private static let styles = [500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold"]

    private static let registered: Bool = {
        var ok = true
        for style in styles.values {
            guard let url = Bundle.module.url(forResource: "Manrope-" + style, withExtension: "ttf") else { return false }
            var error: Unmanaged<CFError>?
            if !CTFontManagerRegisterFontsForURL(url as CFURL, .process, &error) {
                // Already registered counts as success.
                let code = error.map { CFErrorGetCode($0.takeRetainedValue()) }
                if code != CTFontManagerError.alreadyRegistered.rawValue { ok = false }
            }
        }
        return ok
    }()

    static func manrope(_ size: CGFloat, _ weight: Int) -> Font {
        if registered, let style = styles[weight] { return Font.custom("Manrope-" + style, fixedSize: size) }
        let system: Font.Weight = weight >= 800 ? .heavy : weight >= 700 ? .bold : weight >= 600 ? .semibold : .medium
        return Font.system(size: size, weight: system)
    }

    /// Badge text, as in the app.
    static func badge(_ size: CGFloat) -> Font { Font.custom("Arial-BoldMT", fixedSize: size) }
}
