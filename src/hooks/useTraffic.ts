import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchTrafficLevels, fetchTrafficShapes } from "../api/client";
import { buildTrafficGeoJSON } from "../lib/traffic";

const DAY = 24 * 60 * 60 * 1000;

/** Road traffic lines while the layer is on: shapes (105 kB) once a day, levels (12 kB) every 2 min. */
export function useTraffic(enabled: boolean) {
  const shapes = useQuery({
    queryKey: ["trafficShapes"],
    queryFn: ({ signal }) => fetchTrafficShapes(signal),
    enabled,
    staleTime: DAY,
    gcTime: DAY,
  });
  const levels = useQuery({
    queryKey: ["trafficLevels"],
    queryFn: ({ signal }) => fetchTrafficLevels(signal),
    enabled,
    staleTime: 60_000,
    refetchInterval: enabled ? 120_000 : false,
  });
  return useMemo(
    () => (enabled && shapes.data ? buildTrafficGeoJSON(shapes.data, levels.data) : null),
    [enabled, shapes.data, levels.data]
  );
}
