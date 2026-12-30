import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, fetchPlannedStopTimes, fetchStopTimes, isNetworkTrouble } from "../api/client";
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

/**
 * Stops whose last finished live try (both attempts) was an error M itself sent. React Query
 * clears a query's error when the next try starts (no data yet), so this is how a poll still
 * knows that planned times are not the answer. Read in render by every component showing the
 * stop, so they agree.
 */
const answeredWithError = new Set<string>();

const stopTimesQuery = (code: string | null) => ({
  queryKey: ["stoptimes", code],
  queryFn: async ({ signal }: { signal: AbortSignal }) => {
    const data = await fetchStopTimes(code!, signal);
    answeredWithError.delete(code!);
    return data;
  },
  // One retry, as in lib/queryClient. It is spelled out here only to note the verdict once React
  // Query gives up: a half-way answer (first attempt failed, retry pending) must not flip what
  // the stop shows.
  retry: (failures: number, e: unknown) => {
    if (failures < 1) return true;
    if (e instanceof ApiError) answeredWithError.add(code!);
    else answeredWithError.delete(code!);
    return false;
  },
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
  // No real time at all (offline, M down): the stop's planned times from its lines' saved days.
  // Real time that only stopped updating keeps its own "no update since" instead.
  // An error M itself sent stays an error.
  const noLive = query.isError && !query.data && isNetworkTrouble(query.error);
  const planned = useQuery({
    queryKey: ["plannedStoptimes", code],
    queryFn: ({ signal }) => fetchPlannedStopTimes(code!, signal),
    enabled: !!code && noLive,
    staleTime: 60_000,
    retry: false,
  });
  // Planned times only exist after a network failure. While the next live try runs the query is
  // pending again (no error), so keep showing them instead of flashing a skeleton; an error M
  // itself sent still wins, also while the next try runs.
  const mAnswered = !!code && answeredWithError.has(code);
  const showPlanned = !query.data && !!planned.data && (query.isError ? noLive : !mAnswered);
  const data = query.data ?? (showPlanned ? planned.data : undefined);
  const now = useNowSeconds();
  const index = useMemo(() => new Map((routes.data ?? []).map((r) => [r.id, r])), [routes.data]);
  const updatedAt = query.dataUpdatedAt / 1000;
  const stale = !!query.data && now - updatedAt > STALE_AFTER_S;
  const rows = useMemo(() => {
    if (!data) return undefined;
    const built = buildDepartureRows(data, index, now, perRow);
    // Old real time is only an estimate now: drawn like timetable times (no dot).
    return stale ? built.map((r) => ({ ...r, times: r.times.map((x) => ({ ...x, realtime: false })) })) : built;
  }, [data, index, now, perRow, stale]);
  // Saved times that ran out (or none could be had) and their refresh failed: that is an error,
  // not "no departures", which can't be known. Shown steadily, also while a live try runs.
  const plannedGone = !query.data && planned.isError && !rows?.length;
  return {
    rows: plannedGone ? undefined : rows,
    now,
    isLoading: !showPlanned && (query.isLoading || (noLive && planned.isPending)),
    isError: !query.data && (query.isError ? !noLive || plannedGone : showPlanned && plannedGone),
    /** Times from the saved timetable: the stop's real time can't be had right now. */
    planned: !!rows && showPlanned,
    /** M's own answer holds nothing. Empty rows don't say that: gone and cancelled passages are dropped. */
    answeredNone: query.data?.length === 0,
    refetch: query.refetch,
    /** Minutes since the last successful update, when it's too old to call live; else null. */
    staleMinutes: stale ? Math.floor((now - updatedAt) / 60) : null,
  };
}

