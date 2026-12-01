// "Partez dans N min" on the favourite cards: the walk to the
// stop is estimated on the device from the position the user gave; nothing is
// sent anywhere. A departure you can't reach on foot is left out.

import type { DepartureRow, DepartureTime } from "./departures";

/** Streets aren't straight: the walk is about 1.3 × the straight line. */
export const DETOUR = 1.3;
/** 4.5 km/h, in metres per minute. */
export const WALK_M_PER_MIN = 75;
/** Minutes kept in hand: real-time minutes move. */
export const LEAVE_MARGIN_MIN = 1;
/** Beyond this the walk isn't the plan (≈ 26 min on foot): the card stays as it is. */
export const LEAVE_MAX_M = 1500;

/** Minutes on foot to a stop `meters` away in a straight line (at least 1); null when too far. */
export function walkMinutes(meters: number): number | null {
  if (!Number.isFinite(meters) || meters < 0 || meters > LEAVE_MAX_M) return null;
  return Math.max(1, Math.ceil((meters * DETOUR) / WALK_M_PER_MIN));
}

/** Whole minutes before you must leave for a departure at `at` (s); < 0 = can't make it. */
export function leaveIn(at: number, now: number, walk: number): number {
  return Math.floor((at - now) / 60) - walk - LEAVE_MARGIN_MIN;
}

export interface Reachable {
  row: DepartureRow;
  time: DepartureTime;
  /** 0 = "Partez maintenant". */
  leave: number;
}

/**
 * The first `count` departures still reachable on foot, one per line + direction (the card's
 * rows), soonest first: for each row, its first time you can catch.
 */
export function reachable(rows: DepartureRow[], now: number, walk: number, count = 2): Reachable[] {
  const out: Reachable[] = [];
  for (const row of rows) {
    const time = row.times.find((t) => leaveIn(t.at, now, walk) >= 0);
    if (time) out.push({ row, time, leave: leaveIn(time.at, now, walk) });
  }
  return out.sort((a, b) => a.time.at - b.time.at).slice(0, count);
}
