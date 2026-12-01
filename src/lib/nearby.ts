import type { Cluster, Route } from "../api/types";

/** Nearby stops further than this are not listed (outside the network, a stop 30 km away is no help). */
export const NEARBY_MAX_M = 1000;

/** Distance in metres between two points (haversine; plenty accurate at city scale). */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface NearbyStop {
  stop: Cluster;
  meters: number;
}

/**
 * The `count` nearest stops within `maxM`, closest first. Only stops drawn on the map
 * (`visible !== false`): the hidden ones are aliases of the same place in another network.
 * Computed on the device; the position never leaves it.
 */
export function nearestStops(
  stops: Cluster[],
  from: { lat: number; lon: number },
  count = 3,
  maxM = NEARBY_MAX_M
): NearbyStop[] {
  return stops
    .filter((s) => s.visible !== false && Number.isFinite(s.lat) && Number.isFinite(s.lon))
    .map((stop) => ({ stop, meters: distanceM(from, stop) }))
    .filter((n) => n.meters <= maxM)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, count);
}

/**
 * A stop served only by SNCF coaches "RE … / Grenoble" (E01, E02, E06…E09): M has **no times
 * at all** for them (stoptimes `[]`, ficheHoraires 204, checked live), so their card could
 * never show a departure (leave them out of "À proximité"). P64, the other SNCF coach,
 * has a timetable and stays. A stop with no known lines is kept.
 */
export function isDataLessStop(routes: Pick<Route, "id" | "mode" | "shortName">[]): boolean {
  return (
    routes.length > 0 &&
    routes.every((r) => r.id.startsWith("SNC:") && r.mode === "BUS" && /^E\d+$/.test(r.shortName))
  );
}

/**
 * The first `count` candidates (closest first) that are not data-less stops. Waits at the
 * first candidate whose lines are still loading, so a card never appears and is then pushed
 * down by a closer one. Empty stops are kept (a day of disruptions must
 * still show "your tram isn't running").
 */
export function pickNearby<T extends { stop: { code: string } }>(
  candidates: T[],
  routesByCode: ReadonlyMap<string, Pick<Route, "id" | "mode" | "shortName">[] | undefined>,
  count = 3
): T[] {
  const picked: T[] = [];
  for (const c of candidates) {
    if (picked.length === count) break;
    const routes = routesByCode.get(c.stop.code);
    if (!routes) break;
    if (!isDataLessStop(routes)) picked.push(c);
  }
  return picked;
}

/**
 * Whether `p` is within `maxM` of a line drawn as `parts` ([lon, lat] points). Checks the
 * points and the straight pieces between them (shapes can have long straight segments).
 */
export function isNearLine(parts: number[][][], p: { lat: number; lon: number }, maxM: number): boolean {
  // Flat projection around p: metres east / north. Exact enough within a few km.
  const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110_540;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      const ax = (part[i][0] - p.lon) * kx;
      const ay = (part[i][1] - p.lat) * ky;
      if (Math.hypot(ax, ay) <= maxM) return true;
      if (i === 0) continue;
      const bx = (part[i - 1][0] - p.lon) * kx;
      const by = (part[i - 1][1] - p.lat) * ky;
      const dx = ax - bx;
      const dy = ay - by;
      const len2 = dx * dx + dy * dy;
      if (!len2) continue;
      const t = Math.max(0, Math.min(1, -(bx * dx + by * dy) / len2));
      if (Math.hypot(bx + t * dx, by + t * dy) <= maxM) return true;
    }
  }
  return false;
}

/** "80 m" under 1 km (rounded to 10 m), then "1,2 km" (the locale's decimal sign). */
export function formatDistance(meters: number, locale: string): string {
  if (meters < 995) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  const km = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(meters / 1000);
  return `${km} km`;
}
