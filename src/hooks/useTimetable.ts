import { useEffect, useMemo, useState } from "react";
import { queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { fetchTimetable } from "../api/client";
import type { TimetableDirection } from "../api/types";
import { directionName, nowWall, wallAt, wallMs, type Wall } from "../lib/timetable";
import { cableStations, isCableCar } from "../lib/cableCar";
import { useStops } from "./useNetwork";

const MIN = 60_000;

function timetableOptions(routeId: string, at: Wall, nbTrips: number) {
  const time = wallMs(at);
  return queryOptions({
    queryKey: ["timetable", routeId, time, nbTrips] as const,
    queryFn: ({ signal }) => fetchTimetable(routeId, time, nbTrips, signal),
    staleTime: 60 * MIN,
  });
}

/**
 * The same line's page asked a few minutes earlier, if one is in memory: shown for the moment
 * the exact page loads, so the fiche never opens empty (motion rule 1).
 */
function earlierPage(client: QueryClient, routeId: string, time: number, nbTrips: number) {
  let best: { time: number; data: TimetableDirection[] } | undefined;
  for (const [key, data] of client.getQueriesData<TimetableDirection[]>({ queryKey: ["timetable", routeId] })) {
    const t = key[2];
    if (!data || key[3] !== nbTrips || typeof t !== "number" || t > time || time - t > 30 * MIN) continue;
    if (!best || t > best.time) best = { time: t, data };
  }
  return best?.data;
}

/** Timetable page from a chosen day and time (Horaires tab): 3 departures, like M's own site. */
export function useTimetable(routeId: string | null, at: Wall, nbTrips = 3) {
  const client = useQueryClient();
  const options = timetableOptions(routeId ?? "", at, nbTrips);
  return useQuery({
    ...options,
    enabled: !!routeId,
    // paging ‹ › keeps the old table until the new one is in; a first open borrows an earlier page
    placeholderData: (prev) => prev ?? (routeId ? earlierPage(client, routeId, wallMs(at), nbTrips) : undefined),
  });
}

function lineTimetableOptions(routeId: string, nowMs: number) {
  // Re-ask at most every 10 minutes: the page is wide enough to cover the gap.
  const slot = Math.floor(nowMs / (10 * MIN));
  const wall = wallAt(slot * 10 * MIN - 120 * MIN);
  return {
    wall,
    options: queryOptions({
      queryKey: ["lineTimetable", routeId, slot] as const,
      queryFn: ({ signal }) => fetchTimetable(routeId, wallMs(wall), 60, signal),
      staleTime: 10 * MIN,
    }),
  };
}

/**
 * A line's two views (stops, fiche) each ask M for their own page. While one is shown, the
 * other's is fetched, so switching with the pill never shows an empty "Chargement" (motion
 * rule 1 "never blank", seen after a refresh on the fiche).
 */
export function usePrefetchOtherLineView(routeId: string, fiche: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (fiche) void client.prefetchQuery(lineTimetableOptions(routeId, Date.now()).options);
    else void client.prefetchQuery(timetableOptions(routeId, nowWall(), 3));
  }, [client, routeId, fiche]);
}

/**
 * Line screen: the next scheduled times at every stop, from one request (no per-stop polling,
 * §1h option C). Asks from 2 h ago with 60 trips, so trips already on their way are included
 * (tram A takes ~55 min end to end; 60 trips cover a 4-minute rush-hour headway).
 */
export function useLineTimetable(routeId: string | null, nowMs: number) {
  const { wall, options } = lineTimetableOptions(routeId ?? "", nowMs);
  const query = useQuery({ ...options, enabled: !!routeId, placeholderData: (prev) => prev });
  // M counts the answer's seconds from midnight of the day asked for, which is yesterday when
  // "2 h ago" is before midnight (trips after midnight then come as 24:xx, i.e. > 86400).
  return { ...query, baseDate: wall.date };
}

/**
 * The stops of a line, both directions (the codes of their stations), from the same page as its
 * stops view: the map shows only these while the line is open. `null`
 * while no line is open or its page isn't in yet.
 */
export function useLineStopCodes(routeId: string | null): string[] | null {
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), MIN);
    return () => clearInterval(id);
  }, []);
  const table = useLineTimetable(routeId, nowMs);
  const dirs = routeId ? table.data : undefined;
  const stops = useStops();
  return useMemo(() => {
    const codes = dirs ? [...new Set(dirs.flatMap((d) => d.arrets.map((a) => a.parentStation.code)))] : null;
    // M's cable car timetable names no stop: its stations come from the stop list.
    // While it loads, the table still holds the line shown before.
    if (routeId && isCableCar(routeId) && (table.isPlaceholderData || !codes?.length)) return cableStations(stops.data).map((s) => s.code);
    return codes;
  }, [dirs, routeId, stops.data, table.isPlaceholderData]);
}

/**
 * When a line has nothing left in a direction: its next trip from now (one small request, only
 * then), to say "reprise à 5:34".
 */
export function useNextTrip(routeId: string, enabled: boolean, nowMs: number) {
  const slot = Math.floor(nowMs / (10 * MIN));
  return useQuery({
    queryKey: ["nextTrip", routeId, slot],
    queryFn: ({ signal }) => fetchTimetable(routeId, wallMs(wallAt(slot * 10 * MIN)), 1, signal),
    enabled,
    staleTime: 10 * MIN,
  });
}

/**
 * The two directions' names, the same on the stops and the fiche: read
 * from the line's big page (60 trips from 2 h ago, the stops view's own, fetched ahead for the
 * fiche), which sees enough trips to tell a branch from a short turn. Until it's in, the shown
 * page names itself.
 */
export function useDirectionNames(routeId: string, nowMs: number, shown: TimetableDirection[]): string[] {
  const { data } = useLineTimetable(routeId, nowMs);
  return useMemo(() => shown.map((d, i) => directionName(data?.[i] ?? d)), [data, shown]);
}
