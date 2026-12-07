import type { PatternStopTimes, StopTime, TimetableDirection } from "../api/types";
import { addDays, fromWallMs, timeAt, wallAt, wallMs } from "./timetable";

/**
 * A whole day's timetable per line, saved once while online, so the timetable, a line's stops
 * and a stop's departures still show planned times without network. One timetable request with
 * this many trips holds the whole day (tram A, the busiest: about 230 per direction).
 */
export const DAY_TRIPS = 500;

/** Minutes after midnight from which M's ficheHoraires serves the new day (03:00 still the old one). */
export const DAY_STARTS_AT = 4 * 60;

/** The `time=` that asks for `date`'s whole day: fixed, so the saved answer is found again offline. */
export function dayPageTime(date: string): number {
  return wallMs({ date, minutes: DAY_STARTS_AT });
}

/**
 * Which service day a `time=` belongs to, and its seconds in that day: before 04:00 it is still
 * the previous day's service (M counts past midnight as 86400 + …).
 */
export function serviceDayOf(time: number): { date: string; seconds: number } {
  const w = fromWallMs(time);
  const seconds = Math.floor((time % 60_000) / 1000) + w.minutes * 60;
  return w.minutes < DAY_STARTS_AT ? { date: addDays(w.date, -1), seconds: seconds + 86_400 } : { date: w.date, seconds };
}

/** A trip's first time (when it leaves its first stop), or null when it serves none. */
function tripStart(dir: TimetableDirection, i: number): number | null {
  let start: number | null = null;
  for (const a of dir.arrets) {
    const t = timeAt(a.trips[i]);
    if (t !== null && (start === null || t < start)) start = t;
  }
  return start;
}

/**
 * The page M would send for `time=` and `nbTrips`, cut from the saved day: the next `nbTrips`
 * trips leaving from that time, with ‹ › times pointing into the same day.
 */
export function sliceDay(day: TimetableDirection[], date: string, fromSeconds: number, nbTrips: number): TimetableDirection[] {
  const midnight = wallMs({ date, minutes: 0 });
  return day.map((dir) => {
    const order = dir.trips
      .map((_, i) => ({ i, start: tripStart(dir, i) }))
      .filter((x): x is { i: number; start: number } => x.start !== null)
      .sort((a, b) => a.start - b.start);
    const first = order.findIndex((x) => x.start >= fromSeconds);
    const from = first === -1 ? order.length : first;
    const picked = order.slice(from, from + nbTrips);
    const prev = order[Math.max(0, from - nbTrips)];
    const next = order[from + nbTrips];
    return {
      arrets: dir.arrets.map((a) => ({ ...a, trips: picked.map((x) => a.trips[x.i] ?? "|") })),
      trips: picked.map((x) => dir.trips[x.i]),
      prevTime: from > 0 && prev ? midnight + prev.start * 1000 : undefined,
      nextTime: next ? midnight + next.start * 1000 : undefined,
    };
  });
}

/** Unix seconds of `date`'s midnight in Grenoble (what M's real-time answers call `serviceDay`). */
export function parisMidnight(date: string): number {
  const utc = wallMs({ date, minutes: 0 });
  // Grenoble is 1 or 2 h ahead: UTC midnight reads 01:00 or 02:00 there.
  return (utc - wallAt(utc).minutes * 60_000) / 1000;
}

/**
 * A stop's departures for one line, built from its saved day, in the shape of M's real-time
 * answer: one pattern per direction and terminus, every time planned (never live).
 */
export function stopTimesFromDay(
  routeId: string,
  day: TimetableDirection[],
  date: string,
  clusterCode: string
): PatternStopTimes[] {
  const serviceDay = parisMidnight(date);
  const patterns = new Map<string, PatternStopTimes>();
  day.forEach((dir, d) => {
    const here = dir.arrets.findIndex((a) => a.parentStation?.code === clusterCode);
    if (here === -1) return;
    const stop = dir.arrets[here];
    dir.trips.forEach((trip, i) => {
      const at = timeAt(stop.trips[i]);
      if (at === null) return;
      // The trip's last stop: nobody boards there, and it names the row.
      let last = -1;
      dir.arrets.forEach((a, k) => {
        if (timeAt(a.trips[i]) !== null) last = k;
      });
      if (last <= here) return;
      const end = dir.arrets[last];
      const id = `${routeId}:${d}:${end.parentStation?.code ?? end.stopId}`;
      let p = patterns.get(id);
      if (!p) {
        p = {
          pattern: { id, desc: end.name, dir: d, shortDesc: end.name, lastStop: end.stopId, lastStopName: end.city ? `${end.city}, ${end.name}` : end.name },
          times: [],
        };
        patterns.set(id, p);
      }
      const time: StopTime = {
        stopId: stop.stopId,
        stopName: stop.name,
        scheduledArrival: at,
        scheduledDeparture: at,
        realtimeArrival: at,
        realtimeDeparture: at,
        arrivalDelay: 0,
        departureDelay: 0,
        realtime: false,
        realtimeState: "SCHEDULED",
        serviceDay,
        tripId: trip.tripId,
      };
      p.times.push(time);
    });
  });
  return [...patterns.values()];
}
