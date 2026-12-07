import { describe, expect, it } from "vitest";
import type { TimetableDirection } from "../api/types";
import { dayPageTime, parisMidnight, serviceDayOf, sliceDay, stopTimesFromDay } from "./dayTimetable";
import { wallMs } from "./timetable";

const stop = (code: string, name: string, trips: (number | string)[]) => ({
  stopId: `SEM:${code}1`,
  name,
  city: "Grenoble",
  trips,
  parentStation: { code: `SEM:${code}`, name, city: "Grenoble" },
});

const H = 3600;
// Three trips listed out of order; the last one turns short at Chavant.
const day: TimetableDirection[] = [
  {
    arrets: [
      stop("A", "Alpha", [8 * H, 6 * H, 7 * H]),
      stop("CHV", "Chavant", [8 * H + 300, 6 * H + 300, 7 * H + 300]),
      stop("Z", "Zeta", [8 * H + 600, 6 * H + 600, "|"]),
    ],
    trips: [{ tripId: "t8" }, { tripId: "t6" }, { tripId: "t7" }],
  },
];

describe("a line's saved day", () => {
  it("asks for the day at 04:00, and counts the night after midnight in the day before", () => {
    expect(dayPageTime("2026-12-07")).toBe(Date.UTC(2026, 11, 7, 4, 0));
    expect(serviceDayOf(wallMs({ date: "2026-12-07", minutes: 14 * 60 + 5 }))).toEqual({ date: "2026-12-07", seconds: 14 * H + 300 });
    expect(serviceDayOf(wallMs({ date: "2026-12-08", minutes: 30 }))).toEqual({ date: "2026-12-07", seconds: 86_400 + 1800 });
  });

  it("cuts the page M would send: the next trips from that time, in order, with ‹ › times", () => {
    const [page] = sliceDay(day, "2026-12-07", 6 * H + 60, 1);
    expect(page.trips).toEqual([{ tripId: "t7" }]);
    expect(page.arrets.map((a) => a.trips)).toEqual([[7 * H], [7 * H + 300], ["|"]]);
    const midnight = Date.UTC(2026, 11, 7);
    expect(page.prevTime).toBe(midnight + 6 * H * 1000);
    expect(page.nextTime).toBe(midnight + 8 * H * 1000);
  });

  it("gives an empty page after the day's last trip (no time from another day)", () => {
    const [page] = sliceDay(day, "2026-12-07", 23 * H, 3);
    expect(page.trips).toEqual([]);
    expect(page.nextTime).toBeUndefined();
  });

  it("finds Grenoble's midnight in winter and summer", () => {
    expect(parisMidnight("2026-12-07")).toBe(Date.UTC(2026, 11, 6, 23) / 1000);
    expect(parisMidnight("2026-07-01")).toBe(Date.UTC(2026, 5, 30, 22) / 1000);
  });

  it("builds a stop's planned departures, one row per terminus, never live", () => {
    const patterns = stopTimesFromDay("SEM:A", day, "2026-12-07", "SEM:CHV");
    expect(patterns.map((p) => [p.pattern.id, p.pattern.lastStopName, p.times.map((t) => t.tripId)])).toEqual([
      ["SEM:A:0:SEM:Z", "Grenoble, Zeta", ["t8", "t6"]],
    ]);
    const t = patterns[0].times[1];
    expect(t).toMatchObject({ realtime: false, scheduledDeparture: 6 * H + 300, serviceDay: parisMidnight("2026-12-07") });
  });

  it("has no departure at a trip's last stop, nor at a stop the line skips", () => {
    expect(stopTimesFromDay("SEM:A", day, "2026-12-07", "SEM:Z")).toEqual([]);
    expect(stopTimesFromDay("SEM:A", day, "2026-12-07", "SEM:NOPE")).toEqual([]);
  });
});
