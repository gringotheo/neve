// The trip sheet's "Partez dans N min ●": the trip's start minus now,
// moved by as much as the boarding stop's live departure differs from the planner's timetable
// (M's planner only knows timetables). Same wording as the home cards (`home.leaveIn`).

import type { Cluster } from "../api/types";
import type { DepartureRow } from "./departures";
import { distanceM } from "./nearby";
import { fold } from "./search";
import { wallAt } from "./timetable";
import type { LegEnd, TripLeg, TripSummary } from "./trips";

type Ride = Extract<TripLeg, { kind: "ride" }>;

/** The first ride of the trip (where you board), or null for a walk or bike trip. */
export function firstRide(trip: TripSummary): Ride | null {
  return (trip.legs.find((l) => l.kind === "ride") as Ride | undefined) ?? null;
}

const key = (s: string) => fold(s).replace(/[^a-z0-9]+/g, "");

/** Our stop for a planner's stop: the same name, the nearest one within 300 m (M lists a name once per network). */
export function stopFor(end: LegEnd, stops: Cluster[]): Cluster | null {
  if (!end.name) return null;
  const name = key(end.name);
  let best: Cluster | null = null;
  let bestM = 300;
  for (const s of stops) {
    if (key(s.name) !== name) continue;
    const m = distanceM(end, s);
    if (m <= bestM) {
      best = s;
      bestM = m;
    }
  }
  return best;
}

/**
 * The stop list's direction ("Oxford", M's `desc`) is the planner's headsign ("Grenoble, Oxford",
 * town first) without its town.
 */
export function sameWay(rowHeadsign: string, rideHeadsign: string): boolean {
  if (!rideHeadsign) return false;
  const i = rideHeadsign.indexOf(", ");
  const dest = key(i > 0 ? rideHeadsign.slice(i + 2) : rideHeadsign);
  const row = key(rowHeadsign);
  return !!dest && !!row && (row.includes(dest) || dest.includes(row));
}

/** Further than this from the timetable, a live passage is another vehicle. */
const MATCH_S = 10 * 60;

/**
 * The live passage (unix s) of this ride's vehicle at its boarding stop: the line's real-time
 * time closest to the planned one, its direction first; null when M has no real time for it.
 */
export function liveBoarding(ride: Ride, rows: DepartureRow[]): number | null {
  if (!ride.route) return null;
  // M's trip id names this very vehicle: its live time, or none. Never the next
  // vehicle's: M listed the tram at the stop as timetable while the next one was live, so "the
  // closest live time" jumped to the next tram.
  if (ride.tripId) {
    for (const r of rows) for (const t of r.times) if (t.tripId === ride.tripId) return t.realtime ? t.at : null;
    if (rows.some((r) => r.times.some((t) => t.tripId))) return null;
  }
  const planned = ride.start / 1000;
  const mine = rows.filter((r) => r.routeId === ride.route!.id);
  const same = mine.filter((r) => sameWay(r.headsign, ride.headsign));
  for (const list of [same, mine]) {
    let best: number | null = null;
    for (const r of list)
      for (const t of r.times)
        if (t.realtime && Math.abs(t.at - planned) <= MATCH_S && (best === null || Math.abs(t.at - planned) < Math.abs(best - planned)))
          best = t.at;
    if (best !== null) return best;
  }
  return null;
}

/** How far from the expected hour a passage at the get-off stop can be and still be your vehicle. */
const GET_OFF_MATCH_S = 4 * 60;

/** This ride's own vehicle in a stop's times (M's trip id), or null. */
function ownTime(ride: Ride, rows: DepartureRow[]) {
  if (!ride.tripId) return null;
  for (const r of rows) for (const t of r.times) if (t.tripId === ride.tripId) return t;
  return null;
}

/**
 * Your vehicle's real-time delay (s) read at a stop ahead of you: the freshest reading of it
 * (its next stop, idea from Greline's `delays.ts`). Null when M has none there.
 */
export function ownDelay(ride: Ride, rows: DepartureRow[]): number | null {
  const t = ownTime(ride, rows);
  return t?.realtime && t.delay !== undefined ? t.delay : null;
}

/**
 * On board (3 + 2A): when you reach the get-off stop (unix s), from M's times there.
 * `expected` (unix s) is where you are on the line plus the timetable's time left; nothing further
 * than 4 min from it is your vehicle. In order: your vehicle's real time there; its real-time
 * delay at its next stop (`nextDelay`, s) on the timetable's hour; its timetable time there; else
 * the line's passage nearest to `expected` (you took another vehicle, e.g. after an incident).
 * Arrival times when M gives them (3), else departures. Null when M lists none near it.
 */
export function liveGetOff(ride: Ride, rows: DepartureRow[], expected: number, nextDelay: number | null = null): number | null {
  if (!ride.route) return null;
  const near = (at: number) => Math.abs(at - expected) <= GET_OFF_MATCH_S;
  const arrival = (t: DepartureRow["times"][number]) => t.arriveAt ?? t.at;
  const own = ownTime(ride, rows);
  if (own?.realtime && near(arrival(own))) return arrival(own);
  if (nextDelay !== null && near(ride.end / 1000 + nextDelay)) return ride.end / 1000 + nextDelay;
  if (own && near(arrival(own))) return arrival(own);
  const mine = rows.filter((r) => r.routeId === ride.route!.id);
  const same = mine.filter((r) => sameWay(r.headsign, ride.headsign));
  let best: number | null = null;
  for (const r of same.length ? same : mine)
    for (const t of r.times) {
      const at = arrival(t);
      if (near(at) && (best === null || Math.abs(at - expected) < Math.abs(best - expected))) best = at;
    }
  return best;
}

/**
 * Whole minutes before leaving (0 = now), or null once the trip is gone. `live` (unix s) moves
 * the start by as much as the vehicle is early or late.
 */
export function leaveMinutes(trip: TripSummary, nowSec: number, live: number | null = null): number | null {
  const ride = firstRide(trip);
  const shift = live !== null && ride ? live - ride.start / 1000 : 0;
  const min = Math.floor((trip.start / 1000 + shift - nowSec) / 60);
  if (min < -1) return null;
  return Math.max(0, min);
}

/**
 * From this far ahead the header says the day and hour, not a count ("Partez dans 24 h 2 min" for a trip tomorrow was hard to read).
 */
export const LEAVE_FAR_MIN = 12 * 60;

export type LeaveWhen =
  | { kind: "in"; minutes: number }
  /** `days`: 0 today, 1 tomorrow, more = another day (Grenoble calendar days). */
  | { kind: "at"; days: number; atMs: number };

/** What the trip header says: "Partez dans …" up to 12 h, else the day and hour; null once gone. */
export function leaveWhen(trip: TripSummary, nowSec: number, live: number | null = null): LeaveWhen | null {
  const minutes = leaveMinutes(trip, nowSec, live);
  if (minutes === null) return null;
  if (minutes < LEAVE_FAR_MIN) return { kind: "in", minutes };
  const ride = firstRide(trip);
  const atMs = trip.start + (live !== null && ride ? live * 1000 - ride.start : 0);
  const day = (ms: number) => Date.parse(wallAt(ms).date) / 86_400_000;
  return { kind: "at", days: Math.round(day(atMs) - day(nowSec * 1000)), atMs };
}

/** "Gières, Plaine des Sports" → "Plaine des Sports": the direction without its town, as M's stop
 * list names it (the follow header keeps only useful words). */
export function headsignOnly(headsign: string): string {
  const i = headsign.indexOf(", ");
  return i > 0 ? headsign.slice(i + 2) : headsign;
}
