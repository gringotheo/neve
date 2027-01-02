import SwiftUI

// The app's own signs: line badge, real-time dot, crowd, disruption triangle.

struct Triangle: Shape {
    func path(in rect: CGRect) -> Path {
        let s = rect.width / 24
        var path = Path()
        path.move(to: CGPoint(x: 12 * s, y: 2 * s))
        path.addLine(to: CGPoint(x: 1 * s, y: 21 * s))
        path.addLine(to: CGPoint(x: 23 * s, y: 21 * s))
        path.closeSubpath()
        return path
    }
}

struct WarnSign: View {
    let size: CGFloat
    let theme: Theme

    var body: some View {
        let s = size / 24
        // Tinted: an outline, or the mark inside would melt into the fill.
        let mark = theme.tinted ? theme.warn : theme.surface
        ZStack {
            if theme.tinted {
                Triangle().stroke(theme.warn, style: StrokeStyle(lineWidth: 2.5 * s, lineJoin: .round))
            } else {
                Triangle().stroke(theme.surface, style: StrokeStyle(lineWidth: 2.5 * s, lineJoin: .round))
                Triangle().fill(theme.warn)
            }
            Path { p in
                p.move(to: CGPoint(x: 12 * s, y: 9 * s))
                p.addLine(to: CGPoint(x: 12 * s, y: 14 * s))
                p.move(to: CGPoint(x: 12 * s, y: 17 * s))
                p.addLine(to: CGPoint(x: 12.01 * s, y: 17 * s))
            }
            .stroke(mark, style: StrokeStyle(lineWidth: 2.6 * s, lineCap: .round))
        }
        .frame(width: size, height: size)
    }
}

struct Badge: View {
    let style: RouteStyle
    let height: CGFloat
    var disrupted = false
    let theme: Theme

    var body: some View {
        Text(style.name)
            .font(Fonts.badge(height * CGFloat(style.f)))
            .foregroundColor(theme.tinted ? theme.text : Color(hex: style.text))
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(width: height * CGFloat(style.w), height: height)
            .background(plate)
            .overlay(mark, alignment: .topTrailing)
    }

    // A solid badge with its text on it would be a blank shape when tinted.
    @ViewBuilder private var plate: some View {
        let shape = RoundedRectangle(cornerRadius: height * CGFloat(style.r), style: .circular)
        if theme.tinted {
            shape.strokeBorder(theme.text, lineWidth: 1.5)
        } else {
            shape.fill(Color(hex: style.color))
        }
    }

    @ViewBuilder private var mark: some View {
        if disrupted {
            WarnSign(size: 15, theme: theme).offset(x: 7, y: -7)
        }
    }
}

/// Keeps its place when the passage is not real time, so times stay in line.
struct LiveDot: View {
    let on: Bool
    var size: CGFloat = 7
    let theme: Theme

    var body: some View {
        Circle().fill(theme.live).frame(width: size, height: size).opacity(on ? 1 : 0)
    }
}

struct Person: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.addEllipse(in: CGRect(x: 1.6, y: 0.8, width: 4.8, height: 4.8))
        path.move(to: CGPoint(x: 0, y: 12))
        path.addCurve(to: CGPoint(x: 4, y: 8), control1: CGPoint(x: 0, y: 9.8), control2: CGPoint(x: 1.8, y: 8))
        path.addCurve(to: CGPoint(x: 8, y: 12), control1: CGPoint(x: 6.2, y: 8), control2: CGPoint(x: 8, y: 9.8))
        path.closeSubpath()
        return path
    }
}

/// Three little people, as many filled as M's level. Empty, but as wide, without one.
struct CrowdSign: View {
    let level: Int?
    let theme: Theme

    var body: some View {
        HStack(spacing: 1) {
            ForEach(0..<3, id: \.self) { i in
                Person().fill(i < (level ?? 0) ? theme.text : theme.line).frame(width: 8, height: 12)
            }
        }
        .opacity(level == nil ? 0 : 1)
    }
}

/// The round refresh button's picture; the widget makes it a button.
public struct RefreshIcon: View {
    let size: CGFloat
    let tinted: Bool
    @Environment(\.colorScheme) private var scheme

    public init(size: CGFloat, tinted: Bool = false) {
        self.size = size
        self.tinted = tinted
    }

    public var body: some View {
        let theme = Theme(scheme, tinted: tinted)
        ZStack {
            Circle().fill(theme.soft)
            Image(systemName: "arrow.clockwise")
                .font(.system(size: 12, weight: .bold))
                .foregroundColor(theme.accent)
        }
        .frame(width: size, height: size)
        .accessibilityLabel(Text(Words.current("refresh")))
    }
}
