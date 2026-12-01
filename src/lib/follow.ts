// The follow mode after "Démarrer": where the rider is in the trip, from the
// clock, the boarding stop's live departure and (when given on the Démarrer tap) the position.
// Computed on the device; the position never leaves it.

import { distanceM } from "./nearby";
import { DETOUR, WALK_M_PER_MIN } from "./leave";
import type { TripLeg, TripSummary } from "./trips";

type Pos = { lat: number; lon: number };

export type Moment =
  /** Walking (or cycling) leg `leg`: to the next ride's stop, or to the end. */
  | { kind: "walk"; leg: number; metersLeft: number; minutesLeft: number }
  /** At ride `leg`'s stop, its vehicle not there yet. */
  | { kind: "wait"; leg: number }
  /** On board ride `leg`: `passed` of its stops passed (`via` index), `left` to go, the last one
   * yours; `fraction` (0–1) of its path behind you. */
  | { kind: "ride"; leg: number; passed: number; left: number; fraction: number }
  | { kind: "arrived" };

/** Close enough to a stop to be at it, or to the destination to have arrived. */
export const AT_STOP_M = 40;

const walkMin = (m: number) => Math.max(1, Math.ceil(m / WALK_M_PER_MIN));

/** The point of a path ([lon, lat] points) nearest to `p`: how far along (0–1), how far off it (m), where. */
export function nearestOnPath(path: [number, number][], p: Pos): { fraction: number; offM: number; at: Pos } {
  if (path.length < 2) return { fraction: 0, offM: path.length ? distanceM(p, { lon: path[0][0], lat: path[0][1] }) : Infinity, at: p };
  const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110_540;
  const xy = path.map(([lon, lat]) => [(lon - p.lon) * kx, (lat - p.lat) * ky]);
  let total = 0;
  let best = { d: Infinity, at: 0, x: 0, y: 0 };
  for (let i = 1; i < xy.length; i++) {
    const [ax, ay] = xy[i - 1];
    const [bx, by] = xy[i];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len))) : 0;
    const x = ax + t * dx;
    const y = ay + t * dy;
    const d = Math.hypot(x, y);
    if (d < best.d) best = { d, at: total + t * len, x, y };
    total += len;
  }
  return { fraction: total ? best.at / total : 0, offM: best.d, at: { lon: p.lon + best.x / kx, lat: p.lat + best.y / ky } };
}

/** The fraction (0–1) of a path ([lon, lat] points) behind the point nearest to `p`. */
export function progressAlong(path: [number, number][], p: Pos): number {
  return nearestOnPath(path, p).fraction;
}

/** On a ride's path: GPS in town is often 20–50 m off. */
export const ON_LINE_M = 60;
/** This far down the line from the boarding stop, you are on board (not waiting at it). */
export const BOARDED_M = 150;
/** Faster than walking (12 km/h; a tram runs ~20, a walk ~5). */
export const RIDING_MPS = 12 / 3.6;
/** Only a ride of this hour: an older or much later vehicle of the line is another trip. */
const AROUND_MS = 30 * 60_000;

/** What the device says about the rider's movement (`useFollowPosition`). */
export interface Motion {
  /** Moving faster than walking over the last fixes. */
  fast: boolean;
  /** The ride already found on board (index in `legs`), kept while the vehicle stops at stations. */
  latched: number;
}
const STILL: Motion = { fast: false, latched: -1 };

/**
 * The ride you are on according to the position alone (index in `legs`), or -1: on its path, past
 * its boarding stop, and moving faster than walking (an earlier tram counts,
 * walking along the tracks never does); once found, kept at a standstill (a station, an incident).
 */
export function aboardRide(trip: TripSummary, nowMs: number, position: Pos | null, motion: Motion = STILL): number {
  if (!position) return -1;
  for (let i = trip.legs.length - 1; i >= 0; i--) {
    const leg = trip.legs[i];
    if (leg.kind !== "ride" || nowMs < leg.start - AROUND_MS) continue;
    if (!motion.fast && i !== motion.latched) continue;
    const near = nearestOnPath(leg.path, position);
    if (near.offM <= ON_LINE_M && near.fraction < 1 && distanceM(position, leg.from) > BOARDED_M) return i;
  }
  return -1;
}

type RideLeg = Extract<TripLeg, { kind: "ride" }>;

/** A stop counts as passed this far behind you on the line (GPS in town is often 20–50 m off). */
const PASSED_M = 30;

function pathLength(path: [number, number][]): number {
  let m = 0;
  for (let i = 1; i < path.length; i++) m += distanceM({ lon: path[i - 1][0], lat: path[i - 1][1] }, { lon: path[i][0], lat: path[i][1] });
  return m;
}

/**
 * The stops passed on board: from where each one really is on the line, with a
 * position; else from each one's timetable time (`timetableNow` = now minus the live delay).
 * Before, the stops were taken as evenly spaced, so "prochain" could be one stop off. Without M's
 * stop places (old answers), evenly spaced still.
 */
export function passedStops(leg: RideLeg, fraction: number, byPosition: boolean, timetableNow: number): number {
  const via = leg.viaStops;
  if (!via || via.length !== leg.via.length) return Math.max(0, Math.min(leg.via.length, Math.floor(fraction * leg.stops)));
  if (!byPosition) return via.filter((s) => s.at <= timetableNow).length;
  const length = pathLength(leg.path);
  const me = fraction * length;
  return via.filter((s) => nearestOnPath(leg.path, s).fraction * length + PASSED_M <= me).length;
}

/**
 * Where the rider is. `liveBoard` (ms) is the first ride's live departure when M has one: every
 * later leg moves by as much. Without a position, the clock decides; with one, being at a stop
 * or past part of a ride's path wins over the timetable.
 */
export function followMoment(
  trip: TripSummary,
  nowMs: number,
  position: Pos | null,
  liveBoard: number | null = null,
  motion: Motion = STILL
): Moment {
  const legs = trip.legs;
  const firstRide = legs.find((l) => l.kind === "ride");
  const shift = liveBoard !== null && firstRide ? liveBoard - firstRide.start : 0;
  // The live delay moves the first ride and what follows it, not the walk before it (you wait).
  const from = firstRide ? legs.indexOf(firstRide) : legs.length;
  const moved = (l: TripLeg) => (legs.indexOf(l) >= from ? shift : 0);
  const start = (l: TripLeg) => l.start + moved(l);
  const end = (l: TripLeg) => l.end + moved(l);
  const last = legs[legs.length - 1];
  if (!last) return { kind: "arrived" };
  if (position && last.kind !== "ride" && distanceM(position, last.to) <= AT_STOP_M) return { kind: "arrived" };

  // Moving along a ride's path wins over the clock and the earlier steps.
  const aboard = aboardRide(trip, nowMs, position, motion);
  for (let i = Math.max(0, aboard); i < legs.length; i++) {
    const leg = legs[i];
    const next = legs[i + 1];
    if (leg.kind === "ride") {
      // Not left yet: waiting at its stop.
      if (nowMs < start(leg) && i !== aboard) return { kind: "wait", leg: i };
      // Past its timetable end: done, unless the position is still well before its stop (late).
      const behind = !!position && progressAlong(leg.path, position) < 0.9 && distanceM(position, leg.to) > AT_STOP_M * 5;
      if (nowMs >= end(leg) && !behind) continue;
      const raw = position ? progressAlong(leg.path, position) : (nowMs - start(leg)) / Math.max(1, end(leg) - start(leg));
      const fraction = Math.max(0, Math.min(1, raw));
      const passed = passedStops(leg, fraction, !!position, nowMs - moved(leg));
      return { kind: "ride", leg: i, passed, left: leg.stops - passed, fraction };
    }
    // A walk (or a ride by bike): done once its end is past, or once at the next ride's stop.
    const atNextStop = !!position && next?.kind === "ride" && distanceM(position, next.from) <= AT_STOP_M;
    if (atNextStop) return { kind: "wait", leg: i + 1 };
    // The last walk lasts until the destination is reached, when the position is known.
    const onFoot = nowMs < end(leg) || (!!position && i === legs.length - 1 && distanceM(position, leg.to) > AT_STOP_M);
    if (!onFoot) continue;
    const meters = position
      ? Math.round(distanceM(position, leg.to) * DETOUR)
      : Math.round(leg.meters * Math.max(0, Math.min(1, (end(leg) - nowMs) / Math.max(1, end(leg) - start(leg)))));
    const minutes = position ? walkMin(meters) : Math.max(1, Math.ceil((end(leg) - Math.max(nowMs, start(leg))) / 60_000));
    return { kind: "walk", leg: i, metersLeft: meters, minutesLeft: minutes };
  }
  return { kind: "arrived" };
}

/** The trip steps' key of the current moment (see `TripSteps`): what is highlighted. */
export function currentStep(trip: TripSummary, m: Moment): string {
  if (m.kind === "arrived") return "end";
  if (m.kind === "walk") return `${trip.legs[m.leg].kind}-${m.leg}`;
  return `ride-${m.leg}`;
}

/**
 * On board: when you should reach the get-off stop (ms) by the timetable, from where you are on
 * the line (3 + 2A). Stuck at a stop after an incident, it moves with the clock.
 */
export function expectedGetOff(trip: TripSummary, m: Moment, nowMs: number): number | null {
  if (m.kind !== "ride") return null;
  const leg = trip.legs[m.leg];
  return nowMs + (1 - m.fraction) * (leg.end - leg.start);
}

/**
 * How late (ms, < 0 early) the trip runs from leg `from` on, for the hours shown (3 + 2A). Before boarding: the boarding stop's live time (`liveBoard`). On board: M's time at
 * the get-off stop (`getOff`), else the timetable's time left from where you are. After a ride:
 * `carried` (the last ride's delay).
 */
export function liveShift(
  trip: TripSummary,
  m: Moment,
  nowMs: number,
  liveBoard: number | null,
  getOff: number | null,
  carried: number | null = null
): { from: number; ms: number } {
  const legs = trip.legs;
  const first = legs.findIndex((l) => l.kind === "ride");
  if (first < 0) return { from: legs.length, ms: 0 };
  const board = liveBoard !== null ? liveBoard - legs[first].start : 0;
  if (m.kind === "ride") {
    const leg = legs[m.leg];
    if (getOff !== null) return { from: m.leg, ms: getOff - leg.end };
    // Where you are on the line: later after an incident, earlier on an earlier tram.
    return { from: m.leg, ms: expectedGetOff(trip, m, nowMs)! - leg.end };
  }
  if (carried !== null && (m.kind === "arrived" || m.leg > first)) return { from: first, ms: carried };
  return { from: first, ms: board };
}

/** The trip with leg `from` and the ones after it moved by `ms` (the hours shown while following). */
export function shiftTrip(trip: TripSummary, from: number, ms: number): TripSummary {
  if (!ms || from >= trip.legs.length) return trip;
  return {
    ...trip,
    end: trip.end + ms,
    legs: trip.legs.map((l, i) => (i < from ? l : { ...l, start: l.start + ms, end: l.end + ms })),
  };
}

/** Where the dot is drawn: on board and near the line, on the line; else as given. */
export function dotOnLine(trip: TripSummary, m: Moment, position: Pos | null): Pos | null {
  if (!position || m.kind !== "ride") return position;
  const near = nearestOnPath(trip.legs[m.leg].path, position);
  return near.offM <= ON_LINE_M * 2 ? near.at : position;
}

/** One GPS fix: when (ms) and where. */
export type Fix = { at: number; lat: number; lon: number };

/** Over at least this long, GPS noise in town (20–50 m jumps) no longer looks like a tram. */
const SPEED_WINDOW_MS = 15_000;

/**
 * Metres per second: the device's own speed when it gives one (iPhone: from the
 * GPS, steady), else the straight distance between the oldest and newest fix of the last 15–30 s;
 * null until there is enough.
 */
export function speedOf(fixes: Fix[], deviceSpeed: number | null = null): number | null {
  if (deviceSpeed !== null && Number.isFinite(deviceSpeed) && deviceSpeed >= 0) return deviceSpeed;
  if (fixes.length < 2) return null;
  const first = fixes[0];
  const last = fixes[fixes.length - 1];
  const dt = last.at - first.at;
  if (dt < SPEED_WINDOW_MS) return null;
  return distanceM(first, last) / (dt / 1000);
}

/** Further than this from every part of the trip, you have left it. */
export const OFF_PLAN_M = 150;
/** …for this long, so a GPS jump or a short detour never shows the band. */
export const OFF_PLAN_MS = 60_000;

/** True when the position is further than `OFF_PLAN_M` from every leg's path and both ends. */
export function offPlan(trip: TripSummary, position: Pos | null): boolean {
  if (!position || !trip.legs.length) return false;
  for (const leg of trip.legs) {
    if (nearestOnPath(leg.path, position).offM <= OFF_PLAN_M) return false;
    if (distanceM(position, leg.from) <= OFF_PLAN_M || distanceM(position, leg.to) <= OFF_PLAN_M) return false;
  }
  return true;
}
