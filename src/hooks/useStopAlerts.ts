import { useMemo } from "react";
import { useStopRoutes, useStops } from "./useNetwork";
import { useDisruptionsFor } from "./useDisruptions";
import { rankForStop, type Disruption } from "../lib/disruptions";
import { compareRoutes } from "../lib/lineGroups";
import type { Route } from "../api/types";

/**
 * Current disruptions on the lines of this stop (§1i). Victor Hugo had 11 at once,
 * most far from it: the ones naming the stop come first. With the stop's lines, sorted.
 */
export function useStopAlerts(code: string, onlyLine?: string | null): { ranked: Disruption[]; sorted: Route[] } {
  const routes = useStopRoutes(code);
  const sorted = useMemo(
    () =>
      [...new Map((routes.data ?? []).map((r) => [r.id, r])).values()]
        .filter((r) => !onlyLine || r.id === onlyLine)
        .sort(compareRoutes),
    [routes.data, onlyLine]
  );
  const all = useDisruptionsFor(sorted.map((r) => r.id));
  const stops = useStops();
  const name = stops.data?.find((s) => s.code === code)?.name ?? "";
  const ranked = useMemo(() => {
    const { near, other } = rankForStop(all, name);
    return [...near, ...other];
  }, [all, name]);
  return { ranked, sorted };
}

