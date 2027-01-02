import SwiftUI

/// The widget's picture. The refresh button is handed in, as only the widget knows how to act.
public struct BoardView<Refresh: View>: View {
    let board: Board
    let size: BoardSize
    let words: Words
    let tinted: Bool
    let refresh: (CGFloat) -> Refresh
    @Environment(\.colorScheme) private var scheme

    public init(board: Board, size: BoardSize, words: Words = .current, tinted: Bool = false, @ViewBuilder refresh: @escaping (CGFloat) -> Refresh) {
        self.board = board
        self.size = size
        self.words = words
        self.tinted = tinted
        self.refresh = refresh
    }

    private var theme: Theme { Theme(scheme, tinted: tinted) }
    private var old: Bool { board.oldSince != nil }
    private var oldText: String? { board.oldSince.map { words("old", Clock.time($0)) } }

    public var body: some View {
        // Smaller phones have a widget 141 points high instead of 158.
        GeometryReader { space in
            content(space.size)
                .frame(width: space.size.width, height: space.size.height, alignment: .topLeading)
        }
        .foregroundColor(theme.text)
    }

    @ViewBuilder private func content(_ space: CGSize) -> some View {
        let compact = space.height < 150
        switch board.content {
        case .noFavorite: message("noFavorite", button: false)
        case .unavailable: message("unavailable", button: true)
        case .empty: message("empty", button: true)
        case .list(let rows):
            if size == .small { smallList(rows, space, compact) } else { mediumList(rows, compact) }
        case .single(let row):
            if size == .small { smallSingle(row, compact) } else { mediumSingle(row, compact) }
        case .both(let a, let b): mediumBoth(a, b)
        }
    }

    // MARK: pieces

    private func text(_ value: String, _ size: CGFloat, _ weight: Int, _ color: Color? = nil) -> some View {
        Text(value)
            .font(Fonts.manrope(size, weight).monospacedDigit())
            .foregroundColor(color ?? theme.text)
            .lineLimit(1)
    }

    private func label(_ at: Date) -> String {
        switch timeLabel(at, now: board.now, show: board.show) {
        case .soon: return words("now")
        case .minutes(let n): return "\(n) \(words("min"))"
        case .clock(let value): return value
        }
    }

    private func huge(_ time: Departure, _ fontSize: CGFloat) -> some View {
        var number: Text
        switch timeLabel(time.at, now: board.now, show: board.show) {
        case .soon: number = Text(words("now")).font(Fonts.manrope(fontSize * 0.6, 800))
        case .minutes(let n):
            number = Text("\(n)").font(Fonts.manrope(fontSize, 800).monospacedDigit())
                + Text(" " + words("min")).font(Fonts.manrope((fontSize * 0.42).rounded(), 800))
        case .clock(let value): number = Text(value).font(Fonts.manrope(fontSize, 800).monospacedDigit())
        }
        return HStack(spacing: 8) {
            number.lineLimit(1).minimumScaleFactor(0.5)
            if !old { LiveDot(on: time.realtime, size: 9, theme: theme) }
        }
        .frame(height: fontSize)
    }

    private func crowdText(_ level: Int?) -> some View {
        HStack(spacing: 6) {
            if let level = level {
                CrowdSign(level: level, theme: theme)
                text(words("crowd.\(level)"), 12, 500, theme.muted)
            }
        }
    }

    /// One sentence per row for VoiceOver.
    private func sentence(_ row: BoardRow) -> String {
        var parts = [words("line", row.style.name), row.headsign]
        if let first = row.times.first {
            parts.append(label(first.at))
            if !old && first.realtime { parts.append(words("realtime")) }
            if !old, let level = first.crowd { parts.append(words("crowd", words("crowd.\(level)").lowercased())) }
        }
        if row.disrupted { parts.append(words("disruption")) }
        return parts.joined(separator: ", ")
    }

    private func spoken<V: View>(_ row: BoardRow, _ view: V) -> some View {
        view.accessibilityElement(children: .ignore).accessibilityLabel(Text(sentence(row)))
    }

    /// With one line, the stop and the following time are part of the sentence.
    private func fullSentence(_ row: BoardRow) -> String {
        var parts = [board.stopName, sentence(row)]
        if row.times.count > 1 { parts.append(words("then", label(row.times[1].at))) }
        if let value = oldText { parts.append(value) }
        return parts.joined(separator: ", ")
    }

    private func message(_ key: String, button: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                text(board.stopName, 14, 800)
                Spacer(minLength: 0)
                if button { refresh(26) }
            }
            Spacer(minLength: 0)
            Text(words(key))
                .font(Fonts.manrope(14, 600))
                .foregroundColor(theme.muted)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(14)
    }

    // MARK: all lines

    private func smallList(_ rows: [BoardRow], _ space: CGSize, _ compact: Bool) -> some View {
        // The "Horaires de" line and smaller phones need the room.
        let tight = old || compact
        // The gap under the stop name gives way first, so both rows keep their full height.
        let firstGap: CGFloat = old ? 0 : (compact ? 2 : min(10, space.height - 148))
        let margin: CGFloat = compact ? (old ? 8 : 9) : 12
        // One size for both rows, so that the widest time fits beside the widest badge. The width of
        // "00:00" or "59 min" in Manrope ExtraBold, for a size of 1.
        let badge = 30 * CGFloat(rows.map(\.style.w).max() ?? 1)
        let room: CGFloat = space.width - 14 - 12 - badge - 10 - (old ? 0 : 13)
        let widest: CGFloat = board.show == .minutes ? 3.3 : 2.85
        let timeSize: CGFloat = min(old ? 18 : (compact ? 19 : 22), (room / widest * 2).rounded(.down) / 2)
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                text(board.stopName, 14, 800)
                Spacer(minLength: 0)
                refresh(26)
            }
            .frame(height: 26)
            ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                if index > 0 { Spacer(minLength: 0) }
                spoken(row, HStack(spacing: 10) {
                    Badge(style: row.style, height: 30, disrupted: row.disrupted, theme: theme)
                    VStack(alignment: .leading, spacing: tight ? 0 : 2) {
                        text(row.headsign, 12, 600, theme.muted)
                        if let time = row.times.first {
                            // The word for a bus about to arrive is long: smaller, as in the one-line views, and it may still shrink a little.
                            let soon = timeLabel(time.at, now: board.now, show: board.show) == .soon
                            HStack(spacing: 6) {
                                text(label(time.at), soon ? timeSize * 0.6 : timeSize, 800).minimumScaleFactor(0.5)
                                if !old { LiveDot(on: time.realtime, theme: theme) }
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                // Never squeezed in height, which would shrink one time and not the other.
                .fixedSize(horizontal: false, vertical: true))
                .padding(.top, index == 0 ? firstGap : 0)
            }
            if let value = oldText {
                Spacer(minLength: 0)
                text(value, 11, 500, theme.muted)
            } else if rows.count < 2 {
                Spacer(minLength: 0)
            }
        }
        .padding(EdgeInsets(top: margin, leading: 14, bottom: margin, trailing: 12))
    }

    private func mediumList(_ rows: [BoardRow], _ compact: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                text(board.stopName, 16, 800)
                Spacer(minLength: 0)
                if let value = oldText { text(value, 12, 500, theme.muted) }
                refresh(28)
            }
            .frame(height: 28)
            .padding(.bottom, compact ? 2 : 8)
            ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                if index > 0 { Spacer(minLength: 0) }
                spoken(row, listRow(row))
            }
            if rows.count < 3 { Spacer(minLength: 0) }
        }
        .padding(EdgeInsets(top: compact ? 9 : 13, leading: 14, bottom: compact ? 9 : 13, trailing: 14))
    }

    private func listRow(_ row: BoardRow) -> some View {
        HStack(spacing: 0) {
            Badge(style: row.style, height: 26, disrupted: row.disrupted, theme: theme)
            text(row.headsign, 14, 600).padding(.leading, 10)
            Spacer(minLength: 4)
            if !old { CrowdSign(level: row.times.first?.crowd, theme: theme) }
            HStack(spacing: 5) {
                if let time = row.times.first {
                    if !old { LiveDot(on: time.realtime, theme: theme) }
                    text(label(time.at), 18, 800).minimumScaleFactor(0.6)
                }
            }
            .frame(width: board.show == .minutes ? 80 : 70, alignment: .trailing)
            text(row.times.count > 1 ? label(row.times[1].at) : "", 12, 500, theme.muted)
                .minimumScaleFactor(0.7)
                .frame(width: 42, alignment: .trailing)
        }
        .frame(height: 28)
    }

    // MARK: one line

    private func who(_ row: BoardRow, _ height: CGFloat) -> some View {
        HStack(spacing: 9) {
            Badge(style: row.style, height: height, disrupted: row.disrupted, theme: theme)
            VStack(alignment: .leading, spacing: 1) {
                text(row.headsign, 15, 800)
                text(board.stopName, 12, 500, theme.muted)
            }
        }
    }

    private func smallSingle(_ row: BoardRow, _ compact: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                who(row, 30)
                Spacer(minLength: 0)
                if let time = row.times.first { huge(time, compact ? 34 : 42) }
                text(row.times.count > 1 ? words("then", label(row.times[1].at)) : " ", 12, 500, theme.muted).padding(.top, compact ? 2 : 4)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(fullSentence(row)))
            HStack {
                if let value = oldText {
                    text(value, 12, 500, theme.muted).accessibilityHidden(true)
                } else {
                    crowdText(row.times.first?.crowd).accessibilityHidden(true)
                }
                Spacer(minLength: 0)
                refresh(26)
            }
            .frame(height: 26)
        }
        .padding(EdgeInsets(top: compact ? 10 : 13, leading: 14, bottom: compact ? 8 : 10, trailing: 12))
    }

    private func mediumSingle(_ row: BoardRow, _ compact: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                who(row, 34).accessibilityHidden(true)
                Spacer(minLength: 0)
                refresh(28)
            }
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    if let time = row.times.first { huge(time, compact ? 46 : 52) }
                    Spacer(minLength: 0)
                    if let value = oldText {
                        text(value, 12, 500, theme.muted)
                    } else if row.disrupted {
                        HStack(spacing: 6) {
                            WarnSign(size: 14, theme: theme)
                            text(words("disruption"), 12, 700, theme.warn)
                        }
                    } else {
                        crowdText(row.times.first?.crowd)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(fullSentence(row)))
                Rectangle().fill(theme.line).frame(width: 1)
                VStack(spacing: 0) {
                    ForEach(Array(row.times.dropFirst().prefix(2).enumerated()), id: \.offset) { _, time in
                        Spacer(minLength: 0)
                        HStack {
                            text(label(time.at), 15, 600, theme.muted)
                            Spacer(minLength: 0)
                            if !old { CrowdSign(level: time.crowd, theme: theme) }
                        }
                        .frame(height: 18)
                        Spacer(minLength: 0)
                    }
                }
                .frame(width: 97)
                .padding(.leading, 14)
            }
            .padding(.top, compact ? 8 : 12)
        }
        .padding(EdgeInsets(top: compact ? 10 : 13, leading: 14, bottom: compact ? 10 : 14, trailing: 14))
    }

    private func way(_ row: BoardRow) -> some View {
        spoken(row, VStack(alignment: .leading, spacing: 0) {
            text(row.headsign, 13, 700)
            Spacer(minLength: 0)
            if let time = row.times.first { huge(time, 36) }
            Spacer(minLength: 0)
            HStack(spacing: 6) {
                text(row.times.count > 1 ? words("then", label(row.times[1].at)) : " ", 12, 500, theme.muted)
                Spacer(minLength: 0)
                if !old { CrowdSign(level: row.times.first?.crowd, theme: theme) }
            }
        })
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func mediumBoth(_ a: BoardRow, _ b: BoardRow) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 9) {
                Badge(style: a.style, height: 28, disrupted: a.disrupted, theme: theme)
                    .accessibilityHidden(true)
                text(board.stopName, 15, 800)
                Spacer(minLength: 0)
                if let value = oldText { text(value, 12, 500, theme.muted) }
                refresh(28)
            }
            .frame(height: 28)
            HStack(spacing: 14) {
                way(a)
                Rectangle().fill(theme.line).frame(width: 1)
                way(b)
            }
            .padding(.top, 11)
        }
        .padding(EdgeInsets(top: 12, leading: 14, bottom: 14, trailing: 14))
    }
}
