import { useMemo } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { fetchEvents } from "../api/client";
import type { TransitEvent } from "../api/types";
import { byRoute, currentDisruptions, type Disruption } from "../lib/disruptions";

/** Disruptions refresh every minute while the page is visible (§1i). */
export const DISRUPTIONS_REFRESH_MS = 60_000;

const EMPTY = new Map<string, Disruption[]>();

// Stable reference: React Query re-runs it only when new data arrives (every minute)… but once
// per component that mounts: the Horaires list mounts ~100 logos, each one sorted every event
// again (60–140 ms frozen on a phone-speed CPU).
// So the result is kept per answer from M: one sort per minute, shared by every logo.
const selected = new WeakMap<TransitEvent[], Map<string, Disruption[]>>();
const select = (events: TransitEvent[]) => {
  let out = selected.get(events);
  if (!out) {
    out = byRoute(currentDisruptions(events, Date.now()));
    selected.set(events, out);
  }
  return out;
};

/**
 * Ask for the disruptions once at app start: the Horaires list then opens
 * with its ⚠ already there instead of popping them in. One request, no polling; screens that
 * show disruptions keep refreshing them with `useDisruptions`.
 */
export function prefetchDisruptions(client: QueryClient) {
  return client.prefetchQuery({ queryKey: ["disruptions"], queryFn: ({ signal }) => fetchEvents(signal), staleTime: 50_000 });
}

/** Current transit disruptions, per route id. Empty while loading or on error (never blocks). */
export function useDisruptions(): Map<string, Disruption[]> {
  const query = useQuery({
    queryKey: ["disruptions"],
    queryFn: ({ signal }) => fetchEvents(signal),
    staleTime: 50_000,
    refetchInterval: DISRUPTIONS_REFRESH_MS,
    select,
  });
  return query.data ?? EMPTY;
}

/** The distinct disruptions touching any of these routes, in the routes' order. */
export function useDisruptionsFor(routeIds: string[]): Disruption[] {
  const all = useDisruptions();
  const key = routeIds.join(",");
  return useMemo(() => {
    const seen = new Map<string, Disruption>();
    for (const id of key.split(",")) for (const d of all.get(id) ?? []) seen.set(d.code, d);
    return [...seen.values()];
  }, [all, key]);
}
