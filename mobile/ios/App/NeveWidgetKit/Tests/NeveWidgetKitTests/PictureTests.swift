import ImageIO
import SwiftUI
import XCTest
@testable import NeveWidgetKit

/// Draws every view; the pictures are written to `$WIDGET_SHOTS` to be looked at.
final class PictureTests: XCTestCase {
    @MainActor
    func testDrawEveryView() throws {
        let data = StopData(patterns: try fixture(), fetched: fixtureNow)
        let stop = BoardSettings(stopId: "SEM:GENVH", stopName: "Victor Hugo")
        var line = stop
        line.line = "SEM:B"
        var way = line
        way.headsign = "Oxford"
        var minutes = way
        minutes.show = .minutes
        var none = stop
        none.stopId = nil
        none.stopName = ""
        var gone = line
        gone.line = "SEM:E"
        var allMinutes = stop
        allMinutes.show = .minutes
        // The soonest line, given the wide badge some lines have.
        let first = try XCTUnwrap(departureRows(data.patterns ?? [], now: fixtureNow).first)
        var wide = styles[first.routeId] ?? RouteStyle.unknown(first.routeId)
        wide.w = 1.5
        wide.r = 0.2
        var wideStyles = styles
        wideStyles[first.routeId] = wide
        let disruption = [Disruption(routeIds: ["SEM:B", "SEM:C1"], from: nil, to: nil)]

        let cases: [(String, BoardSettings, StopData?, [Disruption])] = [
            ("all", stop, data, []),
            ("all-minutes", allMinutes, data, []),
            ("all-wide-badge", stop, data, []),
            ("one-clock", way, data, []),
            ("one-minutes", minutes, data, []),
            ("both", line, data, []),
            ("disrupted-all", stop, data, disruption),
            ("disrupted-one", way, data, disruption),
            ("old", stop, StopData(patterns: data.patterns, fetched: fixtureNow, failed: true), []),
            ("no-favorite", none, nil, []),
            ("nothing-left", gone, data, []),
            ("unavailable", stop, nil, [])
        ]
        let folder = ProcessInfo.processInfo.environment["WIDGET_SHOTS"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        if let folder = folder { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }

        // The fullest views, also drawn on smaller phones.
        let fullest: Set<String> = ["all", "all-minutes", "all-wide-badge", "one-minutes", "both", "disrupted-all", "disrupted-one", "old"]

        for (name, settings, stopData, disruptions) in cases {
            for size in [BoardSize.small, BoardSize.medium] {
                for scheme in [ColorScheme.light, ColorScheme.dark] {
                    let routes = name == "all-wide-badge" ? wideStyles : styles
                    // Half a minute before the first departure, to show the word for a bus about to arrive.
                    let now = name == "all-minutes" ? first.times[0].at.addingTimeInterval(-30) : fixtureNow
                    let board = Board.make(settings: settings, size: size, data: stopData, routes: routes, disruptions: disruptions, now: now)
                    let base = "\(name)-\(size == .small ? "small" : "medium")-\(scheme == .dark ? "dark" : "light")"
                    let width: CGFloat = size == .small ? 158 : 338
                    try draw(board, size, scheme, width: width, height: 158, tinted: false, name: base, folder: folder)
                    if fullest.contains(name) {
                        for (small, medium, height, suffix) in [(141, 292, 141, "-smaller-phone"), (148, 321, 148, "-in-between-phone")] as [(CGFloat, CGFloat, CGFloat, String)] {
                            try draw(board, size, scheme, width: size == .small ? small : medium, height: height, tinted: false, name: base + suffix, folder: folder)
                        }
                    }
                    // Tinted Home Screens: one light ink on a dark ground.
                    if name == "disrupted-all" && scheme == .dark {
                        try draw(board, size, scheme, width: width, height: 158, tinted: true, name: base + "-tinted", folder: folder)
                    }
                }
            }
        }
    }

    @MainActor
    private func draw(_ board: Board, _ size: BoardSize, _ scheme: ColorScheme, width: CGFloat, height: CGFloat, tinted: Bool, name: String, folder: URL?) throws {
        let view = BoardView(board: board, size: size, words: Words(language: "fr"), tinted: tinted) { RefreshIcon(size: $0, tinted: tinted) }
            .frame(width: width, height: height)
            .background(tinted ? Color.black : Theme(scheme).surface)
            .environment(\.colorScheme, scheme)
        let renderer = ImageRenderer(content: view)
        renderer.scale = 3
        let image = try XCTUnwrap(renderer.cgImage, name)
        guard let folder = folder else { return }
        let file = folder.appendingPathComponent(name + ".png")
        let target = try XCTUnwrap(CGImageDestinationCreateWithURL(file as CFURL, "public.png" as CFString, 1, nil))
        CGImageDestinationAddImage(target, image, nil)
        XCTAssertTrue(CGImageDestinationFinalize(target))
    }
}
