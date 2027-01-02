import XCTest
@testable import NeveWidgetKit

/// Just before the first departure of the saved answer.
let fixtureNow = Date(timeIntervalSince1970: 1_798_894_400)

func fixtureData() throws -> Data {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Fixtures/stoptimes.json")
    return try Data(contentsOf: url)
}

func fixture() throws -> [PatternTimes] {
    try XCTUnwrap(PatternTimes.decode(try fixtureData()))
}

let styles: [String: RouteStyle] = [
    "SEM:A": RouteStyle(name: "A", color: "3376B8", text: "FFFFFF", w: 1, r: 0.5, f: 0.616),
    "SEM:B": RouteStyle(name: "B", color: "479A45", text: "FFFFFF", w: 1, r: 0.5, f: 0.616),
    "SEM:C1": RouteStyle(name: "C1", color: "F5D24D", text: "000000", w: 1, r: 0.5, f: 0.46)
]

final class LogicTests: XCTestCase {
    private func board(_ settings: BoardSettings, _ size: BoardSize = .medium, now: Date = fixtureNow, failed: Bool = false) throws -> Board {
        let data = StopData(patterns: try fixture(), fetched: fixtureNow, failed: failed)
        return Board.make(settings: settings, size: size, data: data, routes: styles, disruptions: [], now: now)
    }

    private let all = BoardSettings(stopId: "SEM:GENVH", stopName: "Victor Hugo")

    func testSnapshot() {
        let json = #"{"v":1,"stops":[{"id":"SEM:GENVH","name":"Victor Hugo"}],"routes":{"SEM:B":{"name":"B","color":"479a45","text":"ffffff","w":1,"r":0.5,"f":0.616}}}"#
        XCTAssertEqual(Snapshot.decode(Data(json.utf8))?.stops.first?.name, "Victor Hugo")
        XCTAssertNil(Snapshot.decode(Data("{}".utf8)))
    }

    func testMissingOriginIsAFailure() {
        XCTAssertNil(PatternTimes.decode(Data(#"{"error":"Missing origin header"}"#.utf8)))
    }

    func testAllLinesSoonestFirst() throws {
        XCTAssertEqual(try board(all).rows.map { $0.headsign }, ["Cité Jean Macé", "Victor Hugo – Belgrade", "Oxford"])
        XCTAssertEqual(try board(all, .small).rows.count, 2)
    }

    func testGoneDeparturesDisappear() throws {
        let later = try board(all, now: fixtureNow.addingTimeInterval(100))
        XCTAssertEqual(later.rows.first?.headsign, "Oxford")
    }

    func testOneLine() throws {
        var settings = all
        settings.line = "SEM:B"
        guard case .both(let first, let second) = try board(settings).content else { return XCTFail("two directions") }
        XCTAssertEqual([first.headsign, second.headsign], ["Oxford", "Plaine des Sports"])
        XCTAssertEqual(try board(settings, .small).rows.count, 2)
        settings.headsign = "Oxford"
        guard case .single = try board(settings).content else { return XCTFail("one direction") }
        settings.line = "SEM:E"
        XCTAssertEqual(try board(settings).content, .empty)
    }

    func testOldTimes() throws {
        XCTAssertNil(try board(all).oldSince)
        XCTAssertEqual(try board(all, failed: true).oldSince, fixtureNow)
        XCTAssertEqual(try board(all, now: fixtureNow.addingTimeInterval(601)).oldSince, fixtureNow)
    }

    func testFailedAnswerThatRanOutIsUnavailable() throws {
        XCTAssertEqual(try board(all, now: fixtureNow.addingTimeInterval(7200), failed: true).content, .unavailable)
    }

    func testOldAnswerThatRanOutIsUnavailable() throws {
        XCTAssertEqual(try board(all, now: fixtureNow.addingTimeInterval(7200)).content, .unavailable)
    }

    func testLineThatWasNotRunningStaysEmpty() throws {
        var settings = all
        settings.line = "SEM:E"
        XCTAssertEqual(try board(settings, now: fixtureNow.addingTimeInterval(7200)).content, .empty)
    }

    func testEmptyCases() {
        let none = BoardSettings(stopId: nil, stopName: "")
        XCTAssertEqual(Board.make(settings: none, size: .small, data: nil, routes: [:], disruptions: [], now: fixtureNow).content, .noFavorite)
        XCTAssertEqual(Board.make(settings: all, size: .small, data: nil, routes: [:], disruptions: [], now: fixtureNow).content, .unavailable)
    }

    func testTimeLabels() {
        let at = fixtureNow.addingTimeInterval(250)
        XCTAssertEqual(timeLabel(at, now: fixtureNow, show: .minutes), .minutes(4))
        XCTAssertEqual(timeLabel(at, now: at.addingTimeInterval(-59), show: .minutes), .soon)
        XCTAssertEqual(timeLabel(Date(timeIntervalSince1970: 1_798_894_655), now: fixtureNow, show: .clock), .clock("13:57"))
    }

    func testDisruptionDates() {
        let json = #"{"a":{"visibleTC":true,"listeLigne":"SEM_C3,SEM_B","dateDebut":"01/01/2027 00:00","dateFin":"31/01/2027 23:59"},"b":{"visibleTC":false,"listeLigne":"SEM_A"},"c":{"visibleTC":true,"listeLigne":"SEM_A","dateDebut":"01/01/2030 00:00","dateFin":"02/01/2030 00:00"},"d":7}"#
        let list = decodeDisruptions(Data(json.utf8)) ?? []
        XCTAssertEqual(disruptedRoutes(list, at: fixtureNow), ["SEM:C3", "SEM:B"])
    }

    func testPlan() throws {
        let data = StopData(patterns: try fixture(), fetched: fixtureNow)
        let shown = try board(all)
        let dates = Plan.entryDates(data: data, shown: shown.rows, now: fixtureNow)
        XCTAssertEqual(dates.first, fixtureNow)
        // The first departure leaves 5 s after: the minutes change 1 s later, then each minute.
        XCTAssertTrue(dates.contains(fixtureNow.addingTimeInterval(6)))
        XCTAssertTrue(dates.contains(fixtureNow.addingTimeInterval(66)))
        XCTAssertTrue(dates.contains(fixtureNow.addingTimeInterval(601)))
        XCTAssertLessThanOrEqual(dates.count, 80)
        XCTAssertEqual(Plan.nextFetch(board: shown, failed: true, now: fixtureNow), fixtureNow.addingTimeInterval(300))
        XCTAssertLessThanOrEqual(Plan.nextFetch(board: shown, failed: false, now: fixtureNow), fixtureNow.addingTimeInterval(1200))
    }

    func testNamesInCapitals() {
        XCTAssertEqual(cleanName("GRENOBLE  PONT DE CLAIX"), "Grenoble Pont de Claix")
        XCTAssertEqual(cleanName("Oxford"), "Oxford")
    }

    func testLink() throws {
        let url = try XCTUnwrap(WidgetLink.url(stop: "SEM:GENVH"))
        XCTAssertEqual(WidgetLink.stop(from: url), "SEM:GENVH")
        XCTAssertNil(WidgetLink.stop(from: try XCTUnwrap(URL(string: "neve://stop?id=a%20b"))))
    }

    func testStore() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = SharedStore(folder: folder)
        let first = Data(#"{"v":1,"stops":[{"id":"SEM:GENVH","name":"Victor Hugo"}],"routes":{}}"#.utf8)
        XCTAssertTrue(store.save(snapshot: first))
        XCTAssertFalse(store.save(snapshot: first))
        XCTAssertTrue(store.save(snapshot: Data(#"{"v":1,"stops":[],"routes":{}}"#.utf8)))
        XCTAssertEqual(store.stopName("SEM:GENVH"), "Victor Hugo")
        store.save(answer: try fixtureData(), stop: "SEM:GENVH", fetched: fixtureNow)
        XCTAssertEqual(store.answer(stop: "SEM:GENVH")?.fetched, fixtureNow)
    }
}
