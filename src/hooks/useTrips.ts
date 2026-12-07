import { useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { planJourney } from "../api/client";
import type { TripPoint } from "../lib/places";
import type { PlanResponse } from "../api/types";
import { orderTrips, routesByGtfs, summarise, trimWalksAtStops, type TripSummary } from "../lib/trips";
import { usePosition } from "../store/position";
import { useTrip, type TripWhen } from "../store/trip";
import { clockOf } from "../lib/timetable";
import { useRoutes } from "./useNetwork";

/** [lat, lon] of a trip end; the user's position only once known (asked when a search starts). */
function coords(p: TripPoint | null, me: { lat: number; lon: number } | null): [number, number] | null {
  if (!p) return null;
  if (p.kind === "me") return me ? [me.lat, me.lon] : null;
  return [p.lat, p.lon];
}

/** The planner's answers that mean "no trip between these places" (OpenTripPlanner codes). */
const NO_TRIP = new Set(["PATH_NOT_FOUND", "NO_TRANSIT_TIMES", "LOCATION_NOT_ACCESSIBLE", "OUTSIDE_BOUNDS", "TOO_CLOSE"]);

const round = (c: [number, number]) => c.map((x) => x.toFixed(5)).join(",");

/** A walk-only trip is offered up to this long. */
const WALK_MAX_S = 45 * 60;

/** A planner failure is not "no trip": it becomes an error, shown with Réessayer. */
function check(answer: PlanResponse): PlanResponse {
  if (answer.error && !NO_TRIP.has(answer.error.message ?? "")) throw new Error(answer.error.message ?? answer.error.msg);
  return answer;
}

type Coords = [number, number];

/** One planner question, cached by its ends, time and modes (the transit search reuses the walk one). */
function askPlanner(qc: QueryClient, a: Coords, b: Coords, when: TripWhen, modes: string) {
  return qc.fetchQuery({
    queryKey: ["planner", round(a), round(b), when, modes],
    queryFn: ({ signal }) => {
      const at =
        when.kind === "now"
          ? undefined
          : { date: when.date, time: clockOf(when.minutes * 60).padStart(5, "0"), arriveBy: when.kind === "arrive" };
      return planJourney(a, b, modes, signal, at);
    },
    staleTime: 60_000,
  });
}

/** The trip sheet's other ways to go ("Ou 🚲 21 min à vélo, 🚶 57 min à pied"). */
export type OtherMode = "bike" | "walk";
const MODES: Record<OtherMode, string> = { bike: "BICYCLE", walk: "WALK" };

/**
 * The best trip by bike or on foot between From and To, at the same time as the transit search
 * (one more planner question each). Null while unknown or when there is none.
 */
export function useModeTrip(from: TripPoint | null, to: TripPoint | null, mode: OtherMode, enabled = true): TripSummary | null {
  const when = useTrip((s) => s.when);
  const position = usePosition((s) => s.position);
  const qc = useQueryClient();
  const a = coords(from, position);
  const b = coords(to, position);
  const same = !!a && !!b && round(a) === round(b);
  const query = useQuery({
    queryKey: ["plan", a && round(a), b && round(b), when, MODES[mode]],
    queryFn: async () => check(await askPlanner(qc, a!, b!, when, MODES[mode])),
    enabled: enabled && !!a && !!b && !same,
    staleTime: 60_000,
    retry: 1,
  });
  const routes = useRoutes();
  return useMemo(() => {
    const it = query.data?.plan?.itineraries?.[0];
    return it ? summarise(it, routesByGtfs(routes.data ?? [])) : null;
  }, [query.data, routes.data]);
}

/**
 * The trips between From and To, leaving now. Waits for both ends (and the position when one
 * end is "Ma position"). Asked again after a minute when the screen is used again.
 */
export function useTrips(from: TripPoint | null, to: TripPoint | null) {
  // When and how come from the trip store (part 4), so every caller asks the same question.
  const when = useTrip((s) => s.when);
  const position = usePosition((s) => s.position);
  const routes = useRoutes();
  const qc = useQueryClient();
  const a = coords(from, position);
  const b = coords(to, position);
  const same = !!a && !!b && round(a) === round(b);
  const query = useQuery({
    queryKey: ["trips", a && round(a), b && round(b), when],
    queryFn: async ({ signal }) => {
      const at =
        when.kind === "now"
          ? undefined
          : { date: when.date, time: clockOf(when.minutes * 60).padStart(5, "0"), arriveBy: when.kind === "arrive" };
      // Walking costs more in the transit search (I4), so its walk-only answer is gone: asked on
      // its own, like M's app shows "à pied" too; kept up to 45 min next to trips with lines, at
      // any length when there is none (at night it's the only way: 55 min). Ignored
      // if it fails.
      const [transit, walk] = await Promise.all([
        planJourney(a!, b!, "TRANSIT,WALK", signal, at),
        askPlanner(qc, a!, b!, when, "WALK").catch(() => null),
      ]);
      const answer = check(transit);
      const withLines = (answer.plan?.itineraries ?? []).some((it) => it.legs.some((l) => l.transitLeg));
      const onFoot = (walk?.plan?.itineraries ?? []).filter((it) => !withLines || it.duration <= WALK_MAX_S);
      return { ...answer, plan: { ...answer.plan, itineraries: [...(answer.plan?.itineraries ?? []), ...onFoot] } };
    },
    enabled: !!a && !!b && !same,
    staleTime: 60_000,
    retry: 1,
  });
  const trips = useMemo((): TripSummary[] | null => {
    if (!query.data) return null;
    const byGtfs = routesByGtfs(routes.data ?? []);
    const fromStop = from?.kind === "stop" ? from.name : null;
    const toStop = to?.kind === "stop" ? to.name : null;
    return orderTrips(
      (query.data.plan?.itineraries ?? []).map((it) => ({
        ...trimWalksAtStops(summarise(it, byGtfs), fromStop, toStop),
        savedAt: query.data.savedAt,
      }))
    );
  }, [query.data, routes.data, from, to]);
  return {
    /** Both ends known, a request can go (or has gone). */
    ready: !!a && !!b,
    same,
    trips,
    loading: query.isFetching && !query.data,
    error: query.isError,
    retry: () => void query.refetch(),
  };
}
