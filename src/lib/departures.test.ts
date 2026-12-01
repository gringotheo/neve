import { describe, expect, it } from "vitest";
import { buildDepartureRows, routeIdOfPattern, timeLabel, townOf } from "./departures";
import { ROUTES, stopTimes } from "../test/fixtures";

const routes = new Map(ROUTES.map((r) => [r.id, r]));
// 2026-11-16 13:00 Grenoble time (12:00 UTC).
const NOW = Date.UTC(2026, 10, 16, 12, 0, 0) / 1000;

describe("routeIdOfPattern", () => {
  it("keeps network and line", () => {
    expect(routeIdOfPattern("SEM:A:1:972246520")).toBe("SEM:A");
    expect(routeIdOfPattern("SE2:C11:0:-812596337")).toBe("SE2:C11");
  });
});

describe("townOf", () => {
  it("takes the town before the comma, none without one", () => {
    expect(townOf("Le Pont-de-Claix, L'Étoile")).toBe("Le Pont-de-Claix");
    expect(townOf("Gares")).toBeUndefined();
  });
});

describe("buildDepartureRows", () => {
  it("makes one row per line + destination, soonest first, at most 3 times", () => {
    const rows = buildDepartureRows(stopTimes(NOW), routes, NOW);
    expect(rows.map((r) => `${r.route?.shortName} ${r.headsign}`)).toEqual([
      "A L'Étoile",
      "A La Poya",
      "C3 Centre du graphisme",
      "16 Les Alloves",
    ]);
    expect(rows[0].times.map((t) => t.at - NOW)).toEqual([20, 330, 750]);
  });

  it("keeps the destination's town and the crowding when M gives them", () => {
    const rows = buildDepartureRows(stopTimes(NOW), routes, NOW);
    expect(rows.map((r) => r.town)).toEqual(["Le Pont-de-Claix", "Fontaine", "Échirolles", "Saint-Martin-d'Hères"]);
    expect(rows[0].times.map((t) => t.crowd)).toEqual([2, 1, undefined]);
  });

  it("merges two patterns with the same destination into one row", () => {
    const rows = buildDepartureRows(stopTimes(NOW), routes, NOW);
    const poya = rows.find((r) => r.headsign === "La Poya")!;
    expect(poya.times.map((t) => t.at - NOW)).toEqual([90, 330, 570]);
  });

  it("drops cancelled and already-gone passages, and rows left empty", () => {
    const rows = buildDepartureRows(stopTimes(NOW), routes, NOW);
    const c3 = rows.find((r) => r.route?.shortName === "C3")!;
    expect(c3.times.map((t) => t.at - NOW)).toEqual([200, 1100]); // -120 gone, 560 cancelled
    expect(rows.some((r) => r.headsign === "Gares")).toBe(false); // only a past passage
  });

  it("drops a passage as soon as its time has passed", () => {
    const rows = buildDepartureRows(stopTimes(NOW), routes, NOW + 21);
    expect(rows.find((r) => r.headsign === "L'Étoile")!.times.map((t) => t.at - NOW)).toEqual([330, 750, 1230]);
  });

  it("keeps the real-time flag per passage", () => {
    const rows = buildDepartureRows(stopTimes(NOW), routes, NOW);
    expect(rows.find((r) => r.headsign === "Les Alloves")!.times[0].realtime).toBe(false);
  });
});

describe("timeLabel", () => {
  it("says 'now' under a minute", () => {
    expect(timeLabel(NOW + 59, NOW)).toEqual({ kind: "now" });
    expect(timeLabel(NOW - 20, NOW)).toEqual({ kind: "now" });
  });
  it("counts whole minutes up to 59", () => {
    expect(timeLabel(NOW + 60, NOW)).toEqual({ kind: "min", minutes: 1 });
    expect(timeLabel(NOW + 119, NOW)).toEqual({ kind: "min", minutes: 1 });
    expect(timeLabel(NOW + 59 * 60 + 59, NOW)).toEqual({ kind: "min", minutes: 59 });
  });
  it("shows Grenoble clock time from 60 minutes", () => {
    expect(timeLabel(NOW + 60 * 60, NOW)).toEqual({ kind: "clock", text: "14:00" });
    expect(timeLabel(NOW + 9 * 3600 + 58 * 60, NOW)).toEqual({ kind: "clock", text: "22:58" });
  });
});

describe("buildDepartureRows: follow mode fields", () => {
  it("keeps M's trip id, the arrival when it differs, and the delay of real-time passages", () => {
    const pts = stopTimes(NOW);
    const last = pts[0].times.length - 1;
    const t0 = pts[0].times[last];
    pts[0].times[last] = { ...t0, realtime: true, scheduledDeparture: t0.realtimeDeparture - 90, realtimeArrival: t0.realtimeDeparture - 30, tripId: "SEM:7" };
    const time = buildDepartureRows(pts, routes, NOW, 10).flatMap((r) => r.times).find((t) => t.tripId === "SEM:7")!;
    expect(time.delay).toBe(90);
    expect(time.arriveAt).toBe(time.at - 30);
  });
});
