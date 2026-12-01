import { describe, expect, it } from "vitest";
import { PLAN, ROUTES, TRAM_B } from "../test/fixtures";
import { routesByGtfs, summarise } from "./trips";
import { currentStep, dotOnLine, followMoment, liveShift, offPlan, passedStops, progressAlong, shiftTrip, speedOf, type Moment } from "./follow";
import type { TripLeg } from "./trips";

// Walk 2 min → tram B (10 stops, 9 passed) → walk 3 min.
const trip = summarise(PLAN[1], routesByGtfs([...ROUTES, TRAM_B]));
const [walk1, ride, walk2] = trip.legs;
const min = 60_000;

describe("followMoment (follow mode)", () => {
  it("walks to the stop, waits there, rides, walks to the end, arrives (clock only)", () => {
    expect(followMoment(trip, walk1.start + 30_000, null)).toMatchObject({ kind: "walk", leg: 0, minutesLeft: 2 });
    // The planner's walk ends as the tram leaves: no wait in between by the clock alone.
    expect(followMoment(trip, walk1.end + 1000, null)).toMatchObject({ kind: "ride", leg: 1, passed: 0, left: 10 });
    const half = ride.start + (ride.end - ride.start) / 2;
    expect(followMoment(trip, half, null)).toMatchObject({ kind: "ride", leg: 1, passed: 5, left: 5, fraction: 0.5 });
    expect(followMoment(trip, ride.end - 1000, null)).toMatchObject({ kind: "ride", left: 1 });
    expect(followMoment(trip, walk2.start + 1000, null)).toMatchObject({ kind: "walk", leg: 2 });
    expect(followMoment(trip, walk2.end + 1000, null)).toEqual({ kind: "arrived" });
  });

  it("the live departure moves every leg: a tram 2 min late is still awaited", () => {
    expect(followMoment(trip, ride.start + min, null, ride.start + 2 * min)).toEqual({ kind: "wait", leg: 1 });
  });

  it("at the stop early: waiting, not walking", () => {
    expect(followMoment(trip, walk1.start, ride.from)).toEqual({ kind: "wait", leg: 1 });
  });

  it("on board, the position counts the stops passed; at the destination, arrived", () => {
    // 95 % of the way (the fixture's path is the two stops).
    const lat = ride.from.lat + 0.95 * (ride.to.lat - ride.from.lat);
    const lon = ride.from.lon + 0.95 * (ride.to.lon - ride.from.lon);
    expect(followMoment(trip, ride.start + min, { lat, lon })).toMatchObject({ kind: "ride", left: 1 });
    expect(followMoment(trip, walk2.start, walk2.to)).toEqual({ kind: "arrived" });
  });

  // A real ride: on the tram, the screen said "Tram B dans 3 min" (the next tram).
  const along = (k: number) => ({
    lat: ride.from.lat + k * (ride.to.lat - ride.from.lat),
    lon: ride.from.lon + k * (ride.to.lon - ride.from.lon),
  });
  const fast = { fast: true, latched: -1 };
  const slow = { fast: false, latched: -1 };
  it("on the line past the stop, faster than walking = on board, whatever the clock and the live time say", () => {
    expect(followMoment(trip, ride.start - min, along(0.3), ride.start + 4 * min, fast)).toMatchObject({ kind: "ride", leg: 1, passed: 3 });
    // Still at the boarding stop (GPS a little off): waiting.
    expect(followMoment(trip, ride.start - min, along(0.01), ride.start + 4 * min, fast)).toEqual({ kind: "wait", leg: 1 });
  });
  it('an earlier tram than planned counts', () => {
    expect(followMoment(trip, ride.start - 9 * min, along(0.3), null, fast)).toMatchObject({ kind: "ride", leg: 1 });
  });
  it("walking along the tracks is not on board", () => {
    expect(followMoment(trip, ride.start - 9 * min, along(0.3), null, slow)).not.toMatchObject({ kind: "ride" });
  });
  it("once on board, a standstill (a station, an incident) stays on board", () => {
    expect(followMoment(trip, ride.start - 9 * min, along(0.3), null, { fast: false, latched: 1 })).toMatchObject({ kind: "ride", leg: 1 });
  });

  it("names the current step of the trip's steps", () => {
    expect(currentStep(trip, { kind: "walk", leg: 0, metersLeft: 1, minutesLeft: 1 })).toBe("walk-0");
    expect(currentStep(trip, { kind: "wait", leg: 1 })).toBe("ride-1");
    expect(currentStep(trip, { kind: "arrived" })).toBe("end");
  });
});

describe("progressAlong", () => {
  it("is 0 at the start of a path, 1 at its end", () => {
    const path: [number, number][] = [[5.7, 45.1], [5.8, 45.1]];
    expect(progressAlong(path, { lon: 5.7, lat: 45.1 })).toBe(0);
    expect(progressAlong(path, { lon: 5.75, lat: 45.1001 })).toBeCloseTo(0.5, 2);
    expect(progressAlong(path, { lon: 5.9, lat: 45.1 })).toBe(1);
  });
});

describe("liveShift + shiftTrip (3 + 2A: the hours shown follow the live times)", () => {
  const riding = (fraction: number): Moment => ({ kind: "ride", leg: 1, passed: 0, left: 10, fraction });
  it("before boarding: the boarding stop's delay, from the ride on", () => {
    expect(liveShift(trip, { kind: "wait", leg: 1 }, ride.start - min, ride.start + 2 * min, null)).toEqual({ from: 1, ms: 2 * min });
    expect(liveShift(trip, { kind: "wait", leg: 1 }, ride.start - min, null, null)).toEqual({ from: 1, ms: 0 });
  });
  it("on board: M's time at the get-off stop wins", () => {
    expect(liveShift(trip, riding(0.5), ride.start + 8 * min, ride.start, ride.end + 14 * min)).toEqual({ from: 1, ms: 14 * min });
  });
  it("on board without it: the timetable's time left from where you are", () => {
    const half = (ride.end - ride.start) / 2;
    // Stuck halfway after an incident, 5 min after the tram should have arrived: later.
    const now = ride.end + 5 * min;
    expect(liveShift(trip, riding(0.5), now, null, null).ms).toBe(now + half - ride.end);
    // An earlier tram, halfway 6 min before the planned one would be: earlier.
    expect(liveShift(trip, riding(0.5), ride.start + half - 6 * min, ride.start, null).ms).toBe(-6 * min);
  });
  it("after the ride: the delay is carried to the end", () => {
    const m = followMoment(trip, walk2.start + 1000, null);
    expect(liveShift(trip, m, walk2.start + 1000, null, null, 14 * min)).toEqual({ from: 1, ms: 14 * min });
  });
  it("moves the shifted legs and the end, not the ones before", () => {
    const shown = shiftTrip(trip, 1, 14 * min);
    expect(shown.end).toBe(trip.end + 14 * min);
    expect(shown.legs[0].end).toBe(walk1.end);
    expect(shown.legs[1].end).toBe(ride.end + 14 * min);
    expect(shiftTrip(trip, 1, 0)).toBe(trip);
  });
});

describe("dotOnLine (4: the dot sits on the line on board)", () => {
  it("puts a position near the ride's path on it; elsewhere leaves it", () => {
    const mid = { lat: (ride.from.lat + ride.to.lat) / 2 + 0.0003, lon: (ride.from.lon + ride.to.lon) / 2 };
    const m: Moment = { kind: "ride", leg: 1, passed: 5, left: 5, fraction: 0.5 };
    const on = dotOnLine(trip, m, mid)!;
    expect(progressAlong(ride.path, on)).toBeCloseTo(0.5, 1);
    expect(on).not.toEqual(mid);
    expect(dotOnLine(trip, { kind: "wait", leg: 1 }, mid)).toBe(mid);
    expect(dotOnLine(trip, m, null)).toBeNull();
  });
});

describe("speedOf", () => {
  const at = (s: number, lat: number) => ({ at: s * 1000, lat, lon: 5.72 });
  it("takes the device's speed when it gives one", () => {
    expect(speedOf([at(0, 45.19)], 5.5)).toBe(5.5);
  });
  it("else the distance over at least 15 s", () => {
    // 0.0018° of latitude ≈ 200 m in 20 s = 10 m/s.
    expect(speedOf([at(0, 45.19), at(10, 45.1909), at(20, 45.1918)])).toBeCloseTo(10, 0);
    expect(speedOf([at(0, 45.19), at(10, 45.1909)])).toBeNull();
    expect(speedOf([at(0, 45.19)])).toBeNull();
  });
});

describe("passedStops (1: from where the stops really are)", () => {
  // The ride's 9 stops passed, all bunched in its first fifth: "evenly spaced" was wrong there.
  type Ride = Extract<TripLeg, { kind: "ride" }>;
  const r = ride as Ride;
  const at = (k: number) => ({ lat: r.from.lat + k * (r.to.lat - r.from.lat), lon: r.from.lon + k * (r.to.lon - r.from.lon) });
  const bunched: Ride = {
    ...r,
    viaStops: r.via.map((name, i) => ({ name, town: null, ...at((i + 1) / 50), at: r.start + (i + 1) * min })),
  };
  it("counts the stops behind you on the line", () => {
    expect(passedStops(bunched, 0.5, true, 0)).toBe(9);
    // Stops at 2, 4, 6 % of the way; at 7 % (6 % + 30 m behind you): 3 passed.
    expect(passedStops(bunched, 0.07, true, 0)).toBe(3);
    expect(passedStops(bunched, 0.061, true, 0)).toBe(2);
    expect(passedStops(r, 0.5, true, 0)).toBe(5); // no places from M: evenly spaced, as before
  });
  it("without a position, from each stop's timetable time", () => {
    expect(passedStops(bunched, 0.5, false, r.start + 3 * min)).toBe(3);
    expect(passedStops(bunched, 0.5, false, r.start)).toBe(0);
  });
});

describe("offPlan (5A)", () => {
  it("is true only further than 150 m from every part of the trip", () => {
    const mid = { lat: (ride.from.lat + ride.to.lat) / 2, lon: (ride.from.lon + ride.to.lon) / 2 };
    expect(offPlan(trip, mid)).toBe(false);
    expect(offPlan(trip, { lat: mid.lat + 0.001, lon: mid.lon })).toBe(false); // ~110 m off
    expect(offPlan(trip, { lat: mid.lat + 0.003, lon: mid.lon })).toBe(true); // ~330 m off
    expect(offPlan(trip, null)).toBe(false);
  });
});
