import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { Route } from "../api/types";
import { fetchAllClusters, fetchClusterRoutes, fetchLineShapes, fetchRouteClusters, fetchRoutes, fetchRouteTypes, isNetworkTrouble } from "../api/client";
import { useReloadWhenBack } from "./useRetryWhenBack";
import { mainLines, rankStopsByLines } from "../lib/bigStops";
import { buildLinesGeoJSON, buildStopsGeoJSON, withCableCar } from "../lib/networkGeo";
import { shapeRulesFromConfig } from "../lib/lineGroups";

// Network data changes rarely: keep it a day, so the map opens instantly after
// the first visit (the service worker also keeps a copy for offline use).
const DAY = 24 * 60 * 60 * 1000;

export function useRoutes(enabled = true) {
  return useQuery({ queryKey: ["routes"], queryFn: ({ signal }) => fetchRoutes(signal), staleTime: DAY, gcTime: DAY, enabled });
}

export function useShapeRules(enabled = true) {
  return useQuery({
    queryKey: ["routeTypes"],
    queryFn: ({ signal }) => fetchRouteTypes(signal),
    staleTime: DAY,
    gcTime: DAY,
    select: shapeRulesFromConfig,
    enabled,
  });
}

const NETWORK_LINE_KEYS = [["routes"], ["lineShapes"]] as const;

/** Line shapes joined with route colours, ready for the map; loaded again when the network is back. */
export function useNetworkLines() {
  const routes = useRoutes();
  const shapes = useQuery({
    queryKey: ["lineShapes"],
    queryFn: ({ signal }) => fetchLineShapes(signal),
    staleTime: DAY,
    gcTime: DAY,
  });
  const lines = useMemo(
    () => (routes.data && shapes.data ? buildLinesGeoJSON(shapes.data, routes.data) : undefined),
    [routes.data, shapes.data]
  );
  // The lines never wait for the stops (1 MB): the cable car joins when its stations are there.
  const stops = useStops();
  const data = useMemo(
    () => (lines && routes.data ? withCableCar(lines, routes.data, stops.data) : undefined),
    [lines, routes.data, stops.data]
  );
  const failed = (routes.isError && isNetworkTrouble(routes.error)) || (shapes.isError && isNetworkTrouble(shapes.error));
  useReloadWhenBack(NETWORK_LINE_KEYS, failed);
  return { data, isError: routes.isError || shapes.isError, isLoading: routes.isLoading || shapes.isLoading };
}

export function useStops(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["clusters"],
    queryFn: ({ signal }) => fetchAllClusters(signal),
    staleTime: DAY,
    gcTime: DAY,
  });
}

const STOP_KEYS = [["clusters"]] as const;

export function useStopsGeoJSON() {
  const stops = useStops();
  const data = useMemo(() => (stops.data ? buildStopsGeoJSON(stops.data) : undefined), [stops.data]);
  // The map's stops come back with the network, like its lines.
  useReloadWhenBack(STOP_KEYS, stops.isError && isNetworkTrouble(stops.error));
  return { ...stops, data };
}

const stopRoutesQuery = (code: string | null) => ({
  queryKey: ["stopRoutes", code],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchClusterRoutes(code!, signal),
  enabled: !!code,
  staleTime: DAY,
});

export function useStopRoutes(code: string | null) {
  return useQuery(stopRoutesQuery(code));
}

/** The lines of several stops (same cache as `useStopRoutes`); `undefined` while loading. */
export function useStopsRoutes(codes: string[]): Map<string, Route[] | undefined> {
  const results = useQueries({ queries: codes.map((c) => stopRoutesQuery(c)) });
  const key = results.map((r) => r.dataUpdatedAt).join("|");
  return useMemo(
    () => new Map(codes.map((c, i) => [c, results[i].data ?? (results[i].isError ? [] : undefined)])),
    // `results` is a new array each render; `key` tracks what matters in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [codes.join("|"), key]
  );
}

const WEEK = 7 * DAY;
const BIG_STOPS_KEY = "m_bigStops";

function savedBigStops(): { at: number; codes: string[] } | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(BIG_STOPS_KEY) ?? "null") as { at?: unknown; codes?: unknown } | null;
    return v && typeof v.at === "number" && Array.isArray(v.codes) ? { at: v.at, codes: v.codes.map(String) } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The 5 stops served by the most main lines (F3, `lib/bigStops`): one request per line (27), so
 * only asked when Itinéraire has nothing else to offer, and kept on the device for a week.
 */
export function useBigStops(enabled: boolean) {
  const routes = useRoutes();
  const saved = savedBigStops();
  return useQuery({
    queryKey: ["bigStops"],
    queryFn: async ({ signal }) => {
      const lines = mainLines(routes.data ?? []);
      const lists = await Promise.all(lines.map((r) => fetchRouteClusters(r.id, signal).then((cs) => cs.map((c) => c.code))));
      const codes = rankStopsByLines(lists, 5);
      try {
        localStorage.setItem(BIG_STOPS_KEY, JSON.stringify({ at: Date.now(), codes }));
      } catch {
        // private mode: asked again next time
      }
      return codes;
    },
    enabled: enabled && !!routes.data,
    staleTime: WEEK,
    gcTime: WEEK,
    initialData: saved?.codes,
    initialDataUpdatedAt: saved?.at,
  });
}
