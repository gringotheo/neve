import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { fetchCamVideos, fetchGbfs, fetchParkingLive, fetchPoints } from "../api/client";
import type { CitizStation, CitizVehicle, CitizVehicleType, GbfsPlan, VoiVehicle } from "../api/types";
import { parsePois, POI_LAYERS, type Poi, type PoiKind } from "../lib/poi";
import { parseCitiz, parseVoi } from "../lib/sharedMobility";

const DAY = 24 * 60 * 60 * 1000;
/** Citiz cars and Voi vehicles: at most every 2 min. */
const LIVE = 2 * 60 * 1000;

/**
 * A feed that changes rarely (stations, car models, prices), kept a day and shared by every
 * refresh of the live one. A failure is not kept: the next refresh asks again.
 */
function keptFor<T>(ms: number, load: () => Promise<T>): () => Promise<T> {
  let cached: { at: number; value: Promise<T> } | null = null;
  return () => {
    if (!cached || Date.now() - cached.at > ms) {
      const value = load();
      cached = { at: Date.now(), value };
      value.catch(() => (cached = null));
    }
    return cached.value;
  };
}

const citizStatic = keptFor(DAY, () =>
  Promise.all([
    fetchGbfs<{ stations: CitizStation[] }>("citiz_grenoble", "station_information"),
    fetchGbfs<{ vehicle_types: CitizVehicleType[] }>("citiz_grenoble", "vehicle_types"),
    fetchGbfs<{ plans: GbfsPlan[] }>("citiz_grenoble", "system_pricing_plans"),
  ])
);
const voiPlans = keptFor(DAY, () => fetchGbfs<{ plans: GbfsPlan[] }>("voi_grenoble", "system_pricing_plans"));

async function loadPois(kind: PoiKind, signal: AbortSignal): Promise<Poi[]> {
  if (kind === "citiz") {
    const [[stations, types, plans], cars] = await Promise.all([
      citizStatic(),
      fetchGbfs<{ vehicles: CitizVehicle[] }>("citiz_grenoble", "vehicle_status", signal),
    ]);
    return parseCitiz(stations.data.stations ?? [], cars.data.vehicles ?? [], types.data.vehicle_types ?? [], plans.data.plans ?? [], cars.last_updated);
  }
  if (kind === "voi") {
    // Voi's plans are optional: without them the card just has no prices.
    const [plans, vehicles] = await Promise.all([
      voiPlans().catch(() => null),
      fetchGbfs<{ bikes: VoiVehicle[] }>("voi_grenoble", "free_bike_status", signal),
    ]);
    return parseVoi(vehicles.data.bikes ?? [], plans?.data.plans ?? []);
  }
  const apiType = POI_LAYERS.find((l) => l.kind === kind)?.apiType;
  return apiType ? parsePois(kind, await fetchPoints(apiType, signal)) : [];
}

const poisQuery = (kind: PoiKind, enabled: boolean) => {
  const live = kind === "citiz" || kind === "voi";
  return {
    queryKey: ["pois", kind],
    queryFn: ({ signal }: { signal: AbortSignal }) => loadPois(kind, signal),
    enabled,
    staleTime: live ? LIVE : DAY,
    gcTime: live ? LIVE * 2 : DAY,
    // Citiz cars refresh on their own while shown; Voi only when the map moves (MapScreen).
    refetchInterval: enabled && kind === "citiz" ? LIVE : (false as const),
  };
};

/** One layer's points; fetched only while `enabled` (its layer is on, or its card open). */
export function usePois(kind: PoiKind | null, enabled = true) {
  return useQuery(poisQuery(kind ?? "parking", enabled && !!kind));
}

/** The points of every layer that is on, in one list ("irve" is 1.4 MB: only when on). */
export function useVisiblePois(on: Record<PoiKind, boolean>): Poi[] {
  const results = useQueries({ queries: POI_LAYERS.map((l) => poisQuery(l.kind, on[l.kind])) });
  const key = results.map((r, i) => (on[POI_LAYERS[i].kind] ? r.dataUpdatedAt : 0)).join("|");
  return useMemo(
    () => results.flatMap((r, i) => (on[POI_LAYERS[i].kind] ? (r.data ?? []) : [])),
    // `results` is a new array each render; `key` tracks what matters in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );
}

/** Live free places of every car park, refreshed each minute while wanted. */
export function useParkingLive(enabled: boolean) {
  return useQuery({
    queryKey: ["parkingLive"],
    queryFn: ({ signal }) => fetchParkingLive(signal),
    enabled,
    staleTime: 30_000,
    refetchInterval: enabled ? 60_000 : false,
  });
}

/** Which webcams have a video now (232 bytes): each minute while a webcam card is open. */
export function useCamVideos(enabled: boolean) {
  return useQuery({
    queryKey: ["camVideos"],
    queryFn: ({ signal }) => fetchCamVideos(signal),
    enabled,
    staleTime: 30_000,
    refetchInterval: enabled ? 60_000 : false,
  });
}
