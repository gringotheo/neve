import type { Route } from "../api/types";

/**
 * Itinéraire with no favourite and no recent shows the stops served by the most lines
 * . M sends no ridership, so "big" is counted from M's own data: the stops of the main
 * network's everyday lines (tram, Chrono, Proximo), one request per line (27 today, not all 560
 * lines, most of them school or regional).
 */
const MAIN_TYPES = new Set(["TRAM", "CHRONO", "CHRONO_PERI", "PROXIMO"]);

export function mainLines(routes: Route[]): Route[] {
  return routes.filter((r) => r.id.startsWith("SEM:") && MAIN_TYPES.has(r.type));
}

/**
 * Stop codes ranked by how many of the given lines stop there (each line's list once, a stop
 * listed twice by one line counts once). Ties keep the order they were first seen in.
 */
export function rankStopsByLines(stopsPerLine: string[][], count: number): string[] {
  const lines = new Map<string, number>();
  for (const codes of stopsPerLine) for (const code of new Set(codes)) lines.set(code, (lines.get(code) ?? 0) + 1);
  return [...lines]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([code]) => code);
}
