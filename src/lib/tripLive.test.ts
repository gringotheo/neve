import { describe, expect, it } from "vitest";
import { CLUSTERS, PLAN, ROUTES, TRAM_B } from "../test/fixtures";
import { routesByGtfs, summarise } from "./trips";
import { firstRide, headsignOnly, leaveMinutes, leaveWhen, liveBoarding, liveGetOff, ownDelay, sameWay, stopFor } from "./tripLive";
import type { DepartureRow } from "./departures";

const tram = summarise(PLAN[1], routesByGtfs([...ROUTES, TRAM_B]));
const ride = firstRide(tram)!;
const planned = ride.start / 1000;
const row = (headsign: string, times: [number, boolean][], routeId = "SEM:B"): DepartureRow => ({
  key: `${routeId}|${headsign}`,
  routeId,
  headsign,
  times: times.map(([at, realtime]) => ({ at, realtime })),
});

describe("trip distance", () => {
  it("is the sum of the planner's legs", () => {
    expect(tram.meters).toBe(118 + 4826 + 221);
  });
});

describe("stopFor", () => {
  it("finds our stop by the planner's name, nearby", () => {
    expect(stopFor(ride.from, CLUSTERS)?.code).toBe("SEM:GENVH");
    expect(stopFor({ ...ride.from, lat: 45.3 }, CLUSTERS)).toBeNull();
    expect(stopFor({ ...ride.from, name: null }, CLUSTERS)).toBeNull();
  });
});

describe("liveBoarding", () => {
  it("takes the live time of this line closest to the planned one, its direction first", () => {
    const rows = [
      row("Gières, Plaine des Sports", [[planned + 60, true], [planned + 600, true]]),
      row("Grenoble, Presqu'île", [[planned + 10, true]]),
    ];
    expect(liveBoarding(ride, rows)).toBe(planned + 60);
  });
  it("ignores timetable times, other lines and passages too far off", () => {
    expect(liveBoarding(ride, [row("Gières, Plaine des Sports", [[planned, false]])])).toBeNull();
    expect(liveBoarding(ride, [row("Gières", [[planned, true]], "SEM:A")])).toBeNull();
    expect(liveBoarding(ride, [row("Gières, Plaine des Sports", [[planned + 900, true]])])).toBeNull();
  });
});

// A real ride: M listed his tram as timetable, the next one as live.
const withTrips = (headsign: string, times: [number, boolean, string][], routeId = "SEM:B"): DepartureRow => ({
  key: `${routeId}|${headsign}`,
  routeId,
  headsign,
  times: times.map(([at, realtime, tripId]) => ({ at, realtime, tripId })),
});
const mine = { ...ride, tripId: "SEM:1" };

describe("liveBoarding by M's trip id", () => {
  it("is this very vehicle's live time, never the next one's", () => {
    expect(liveBoarding(mine, [withTrips("Plaine des Sports", [[planned + 90, true, "SEM:1"], [planned + 240, true, "SEM:2"]])])).toBe(planned + 90);
    expect(liveBoarding(mine, [withTrips("Plaine des Sports", [[planned, false, "SEM:1"], [planned + 240, true, "SEM:2"]])])).toBeNull();
    // Gone from the list (it left): nothing, not the next tram.
    expect(liveBoarding(mine, [withTrips("Plaine des Sports", [[planned + 240, true, "SEM:2"]])])).toBeNull();
  });
});

describe("sameWay", () => {
  it("compares the stop list's direction with the planner's, without its town", () => {
    expect(sameWay("Oxford", "Grenoble, Oxford")).toBe(true);
    expect(sameWay("Plaine des Sports", "Gières, Plaine des Sports")).toBe(true);
    expect(sameWay("Plaine des Sports", "Grenoble, Oxford")).toBe(false);
    expect(sameWay("Oxford", "")).toBe(false);
  });
});

describe("liveGetOff (2A)", () => {
  const end = ride.end / 1000;
  it("your vehicle when it is near where you are", () => {
    const rows = [withTrips("Plaine des Sports", [[end + 60, true, "SEM:1"], [end + 120, true, "SEM:2"]])];
    expect(liveGetOff(mine, rows, end + 100)).toBe(end + 60);
  });
  it("after an incident, the line's passage nearest to where you are, its direction only", () => {
    const rows = [
      withTrips("Plaine des Sports", [[end + 2, false, "SEM:1"], [end + 840, true, "SEM:3"]]),
      withTrips("Oxford", [[end + 800, true, "SEM:9"]]),
    ];
    expect(liveGetOff(mine, rows, end + 780)).toBe(end + 840);
  });
  it("is null when M lists nothing near it", () => {
    expect(liveGetOff(mine, [withTrips("Plaine des Sports", [[end + 900, true, "SEM:3"]])], end)).toBeNull();
  });
});

describe("liveGetOff: arrival times and the next stop's delay (3)", () => {
  const end = ride.end / 1000;
  const row1 = (t: Partial<DepartureRow["times"][number]>[]): DepartureRow => ({ key: "k", routeId: "SEM:B", headsign: "Plaine des Sports", times: t.map((x) => ({ at: 0, realtime: false, ...x })) });
  it("takes the arrival when M gives one", () => {
    expect(liveGetOff(mine, [row1([{ at: end + 90, arriveAt: end + 30, realtime: true, tripId: "SEM:1" }])], end)).toBe(end + 30);
  });
  it("your vehicle's live delay at its next stop beats its timetable time at the get-off stop", () => {
    const rows = [row1([{ at: end, realtime: false, tripId: "SEM:1" }])];
    expect(liveGetOff(mine, rows, end + 60, 120)).toBe(end + 120);
    expect(liveGetOff(mine, rows, end + 60, null)).toBe(end);
    // A delay that isn't you any more (another tram after an incident): ignored.
    expect(liveGetOff(mine, rows, end + 900, 60)).toBeNull();
  });
  it("reads your vehicle's delay only from a real-time passage", () => {
    expect(ownDelay(mine, [row1([{ at: 1, realtime: true, tripId: "SEM:1", delay: 75 }])])).toBe(75);
    expect(ownDelay(mine, [row1([{ at: 1, realtime: false, tripId: "SEM:1" }])])).toBeNull();
    expect(ownDelay(mine, [row1([{ at: 1, realtime: true, tripId: "SEM:2", delay: 75 }])])).toBeNull();
  });
});

describe("leaveMinutes", () => {
  const start = tram.start / 1000;
  it("counts down to the trip's start, moved by the live delay", () => {
    expect(leaveMinutes(tram, start - 4 * 60)).toBe(4);
    expect(leaveMinutes(tram, start - 4 * 60, planned + 120)).toBe(6);
    expect(leaveMinutes(tram, start - 30)).toBe(0);
  });
  it("is null once the trip is gone", () => {
    expect(leaveMinutes(tram, start + 5 * 60)).toBeNull();
  });
});

describe("leaveWhen", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  const trip = (iso: string) => ({ ...tram, start: Date.parse(iso) });
  it("counts in minutes and hours up to 12 h", () => {
    expect(leaveWhen(tram, tram.start / 1000 - 4 * 60)).toEqual({ kind: "in", minutes: 4 });
    expect(leaveWhen(tram, tram.start / 1000 - (12 * 60 - 1) * 60)).toEqual({ kind: "in", minutes: 719 });
  });
  it("from 12 h away gives the Grenoble day and the hour", () => {
    // 23:00 Grenoble, asked at 09:00 the same day: today.
    expect(leaveWhen(trip("2026-11-30T22:00:00Z"), at("2026-11-30T08:00:00Z"))).toEqual({ kind: "at", days: 0, atMs: Date.parse("2026-11-30T22:00:00Z") });
    // 07:00 Grenoble on the 1st, asked at 18:00 on the 30th: tomorrow (the "24 h 2 min" case too).
    expect(leaveWhen(trip("2026-12-01T06:00:00Z"), at("2026-11-30T17:00:00Z"))).toMatchObject({ days: 1 });
    expect(leaveWhen(trip("2026-12-01T06:02:00Z"), at("2026-11-30T06:00:00Z"))).toMatchObject({ days: 1 });
    // 00:30 Grenoble on the 3rd = 23:30 UTC on the 2nd: three days after the 30th.
    expect(leaveWhen(trip("2026-12-02T23:30:00Z"), at("2026-11-30T10:00:00Z"))).toMatchObject({ days: 3 });
  });
  it("moves the hour by the live delay", () => {
    const far = { ...tram, start: tram.start + 20 * 3600_000, legs: tram.legs };
    const w = leaveWhen(far, tram.start / 1000 - 60, planned + 120);
    expect(w).toMatchObject({ kind: "at", atMs: far.start + 120_000 - (ride.start - planned * 1000) });
  });
});

describe("headsignOnly (4A)", () => {
  it("drops the town, keeps M's stop name", () => {
    expect(headsignOnly("Gières, Plaine des Sports")).toBe("Plaine des Sports");
    expect(headsignOnly("Oxford")).toBe("Oxford");
  });
});
