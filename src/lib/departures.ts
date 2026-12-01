import type { PatternStopTimes, Route } from "../api/types";
import { compareRoutes } from "./lineGroups";

/** One passage, as an absolute time so the minutes can tick without refetching. */
export interface DepartureTime {
  /** Unix seconds (service day + real-time departure). */
  at: number;
  realtime: boolean;
  /** How full the vehicle is, when M says: 1 Faible, 2 Modérée, 3 Forte (`occupancyId`). */
  crowd?: 1 | 2 | 3;
  /** M's trip: the same vehicle run as the planner's ride leg (follow mode). */
  tripId?: string;
  /** Unix seconds it arrives, when M says it differs from `at` (it waits at the stop). */
  arriveAt?: number;
  /** Seconds late (< 0 early) by M's real time; only on real-time passages. */
  delay?: number;
}

/** One row of the stop screen: a line going to one destination. */
export interface DepartureRow {
  key: string;
  routeId: string;
  route?: Route;
  headsign: string;
  /** Town of the last stop ("Fontaine" from "Fontaine, La Poya"), when M gives one. */
  town?: string;
  times: DepartureTime[];
}

/** "Le Pont-de-Claix, L'Étoile" → "Le Pont-de-Claix". */
export function townOf(lastStopName: string): string | undefined {
  const i = lastStopName.indexOf(", ");
  return i > 0 ? lastStopName.slice(0, i) : undefined;
}

function crowdOf(id: number | undefined): DepartureTime["crowd"] {
  return id === 1 || id === 2 || id === 3 ? id : undefined;
}

/** "SEM:A:1:972246520" → "SEM:A" */
export function routeIdOfPattern(patternId: string): string {
  return patternId.split(":").slice(0, 2).join(":");
}

/**
 * Turn the stoptimes answer into rows "line + destination", soonest first.
 * Patterns of the same line with the same destination (the API splits them by
 * route variant) become one row. Cancelled and already-gone passages are dropped.
 */
export function buildDepartureRows(
  patterns: PatternStopTimes[],
  routes: ReadonlyMap<string, Route>,
  nowSec: number,
  perRow = 3
): DepartureRow[] {
  const rows = new Map<string, DepartureRow>();
  for (const p of patterns) {
    const routeId = routeIdOfPattern(p.pattern.id);
    const headsign = p.pattern.desc || p.pattern.lastStopName;
    const key = `${routeId}|${headsign}`;
    let row = rows.get(key);
    if (!row) {
      row = { key, routeId, route: routes.get(routeId), headsign, town: townOf(p.pattern.lastStopName), times: [] };
      rows.set(key, row);
    }
    for (const t of p.times) {
      if (t.cancelled) continue;
      const at = t.serviceDay + t.realtimeDeparture;
      // M keeps a passage listed a few seconds after it left (seen -9 s): drop it.
      if (at < nowSec) continue;
      const crowd = crowdOf(t.occupancyId);
      const time: DepartureTime = crowd ? { at, realtime: t.realtime, crowd } : { at, realtime: t.realtime };
      if (t.tripId) time.tripId = t.tripId;
      const arrive = t.serviceDay + t.realtimeArrival;
      if (t.realtimeArrival && arrive !== at) time.arriveAt = arrive;
      if (t.realtime) time.delay = t.realtimeDeparture - t.scheduledDeparture;
      row.times.push(time);
    }
  }
  return [...rows.values()]
    .filter((r) => r.times.length > 0)
    .map((r) => ({ ...r, times: r.times.sort((a, b) => a.at - b.at).slice(0, perRow) }))
    .sort((a, b) => a.times[0].at - b.times[0].at || a.headsign.localeCompare(b.headsign));
}

/** A line at a stop with each of its directions (rows), for the grouped stop screen. */
export interface LineGroup {
  routeId: string;
  route?: Route;
  directions: DepartureRow[];
}

/**
 * Group rows by line: the user's ★ lines first, then trams, Chrono, buses
 * (M's order, as on the map legend); inside a line, the direction leaving soonest first.
 */
export function groupByLine(rows: DepartureRow[], starred: ReadonlySet<string> = new Set()): LineGroup[] {
  const groups = new Map<string, LineGroup>();
  for (const row of rows) {
    const g = groups.get(row.routeId) ?? { routeId: row.routeId, route: row.route, directions: [] };
    g.directions.push(row); // rows arrive soonest first
    groups.set(row.routeId, g);
  }
  return [...groups.values()].sort((a, b) => {
    const star = Number(starred.has(b.routeId)) - Number(starred.has(a.routeId));
    if (star) return star;
    if (a.route && b.route) return compareRoutes(a.route, b.route);
    if (a.route || b.route) return a.route ? -1 : 1;
    return a.routeId.localeCompare(b.routeId);
  });
}

export type TimeLabel =
  | { kind: "now" }
  | { kind: "min"; minutes: number }
  | { kind: "clock"; text: string };

// The network runs on Grenoble time, whatever the device's time zone.
const clock = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/Paris",
});

/** Under 1 min "à l'approche", then minutes, then the clock time from 60 min. */
export function timeLabel(at: number, nowSec: number): TimeLabel {
  const seconds = at - nowSec;
  if (seconds < 60) return { kind: "now" };
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return { kind: "min", minutes };
  return { kind: "clock", text: clock.format(new Date(at * 1000)) };
}
