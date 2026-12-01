import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchStopTimes } from "../api/client";
import { buildDepartureRows } from "../lib/departures";
import { useRoutes } from "./useNetwork";

/** Real-time departures refresh every 30 s while the page is visible. */
export const DEPARTURES_REFRESH_MS = 30_000;

/** Current time in seconds, updated every `everyMs`, so "4 min" turns into "3 min". */
export function useNowSeconds(everyMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const stopTimesQuery = (code: string | null) => ({
  queryKey: ["stoptimes", code],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchStopTimes(code!, signal),
  enabled: !!code,
  staleTime: 20_000,
  refetchInterval: DEPARTURES_REFRESH_MS, // paused by React Query while the tab is hidden
});

/**
 * Real time this old (no successful refresh since, e.g. in a tunnel) is no longer shown as live:
 * no green dot, and the stop says when it was last updated.
 */
export const STALE_AFTER_S = 120;

/** Next departures at a stop, one row per line + destination. */
export function useDepartures(code: string | null, perRow = 3) {
  const routes = useRoutes();
  const query = useQuery(stopTimesQuery(code));
  const now = useNowSeconds();
  const index = useMemo(() => new Map((routes.data ?? []).map((r) => [r.id, r])), [routes.data]);
  const updatedAt = query.dataUpdatedAt / 1000;
  const stale = !!query.data && now - updatedAt > STALE_AFTER_S;
  const rows = useMemo(() => {
    if (!query.data) return undefined;
    const built = buildDepartureRows(query.data, index, now, perRow);
    // Old real time is only an estimate now: drawn like timetable times (no dot).
    return stale ? built.map((r) => ({ ...r, times: r.times.map((x) => ({ ...x, realtime: false })) })) : built;
  }, [query.data, index, now, perRow, stale]);
  return {
    rows,
    now,
    isLoading: query.isLoading,
    isError: query.isError && !query.data,
    refetch: query.refetch,
    /** Minutes since the last successful update, when it's too old to call live; else null. */
    staleMinutes: stale ? Math.floor((now - updatedAt) / 60) : null,
  };
}

