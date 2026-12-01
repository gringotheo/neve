import { useMemo, useState } from "react";
import { useStops } from "./useNetwork";
import { useDepartures } from "./useDepartures";
import { firstRide, liveBoarding, liveGetOff, ownDelay, stopFor } from "../lib/tripLive";
import { expectedGetOff, type Moment } from "../lib/follow";
import type { TripLeg, TripSummary } from "../lib/trips";

type Ride = Extract<TripLeg, { kind: "ride" }>;

/** Passages read per line and direction: the trip's own vehicle is among the next few. */
const PER_ROW = 6;

/** Our stop code for where a ride starts or ends, once the stop list is in. */
function useStopCode(end: Ride["from"] | null): string | null {
  const stops = useStops();
  return useMemo(() => (end && stops.data ? (stopFor(end, stops.data)?.code ?? null) : null), [end, stops.data]);
}

/**
 * The trip's first ride, live at its boarding stop: its real-time passage (unix s) when M has
 * one, else null; and the clock (unix s), ticking. Shared by "Partez dans" and the follow mode.
 * Once the vehicle has left, M stops listing it: its last live time is kept, never
 * the next vehicle's.
 */
export function useLiveBoarding(trip: TripSummary): { live: number | null; now: number } {
  const ride = firstRide(trip);
  const code = useStopCode(ride?.from ?? null);
  const { rows, now } = useDepartures(code, PER_ROW);
  const found = ride && rows ? liveBoarding(ride, rows) : null;
  const [kept, setKept] = useState<{ key: string; at: number } | null>(null);
  if (found !== null && (kept?.key !== trip.key || kept.at !== found)) setKept({ key: trip.key, at: found });
  const last = kept?.key === trip.key ? kept.at : null;
  // Kept only while it can still be this vehicle: until a while after it left.
  return { live: found ?? (last !== null && ride && now < ride.end / 1000 + 3600 ? last : null), now };
}

/**
 * On board (3 + 2A): when M says you reach the get-off stop (ms), or null. Read at
 * that stop, and at your vehicle's next stop (its freshest real time, 3).
 */
export function useLiveGetOff(trip: TripSummary, moment: Moment, nowMs: number): number | null {
  const ride = moment.kind === "ride" ? (trip.legs[moment.leg] as Ride) : null;
  const next = ride && moment.kind === "ride" ? (ride.viaStops?.[moment.passed] ?? null) : null;
  const code = useStopCode(ride?.to ?? null);
  const nextCode = useStopCode(next);
  const { rows } = useDepartures(code, PER_ROW);
  const { rows: nextRows } = useDepartures(nextCode, PER_ROW);
  const expected = expectedGetOff(trip, moment, nowMs);
  if (!ride || !rows || expected === null) return null;
  const at = liveGetOff(ride, rows, expected / 1000, nextRows ? ownDelay(ride, nextRows) : null);
  return at === null ? null : at * 1000;
}
