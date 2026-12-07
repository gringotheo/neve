import type { Itinerary, PlanLeg, Route } from "../api/types";
import { decodePolyline } from "./polyline";
import { fold } from "./search";

/** One piece of a trip, ready for the card: a walk, or a ride on one of our lines. */
/** Where a leg starts or ends: a stop's own name, or null for the trip's ends. */
export interface LegEnd {
  name: string | null;
  /** The planner's town for that stop, to match it with our stop list. */
  town: string | null;
  lat: number;
  lon: number;
}

interface LegCommon {
  minutes: number;
  /** Metres along the leg, as the planner measures it. */
  meters: number;
  start: number;
  end: number;
  from: LegEnd;
  to: LegEnd;
  /** [lon, lat] points of the path, for the map. */
  path: [number, number][];
}

export type TripLeg =
  | ({ kind: "walk"; meters: number } & LegCommon)
  | ({ kind: "bike"; meters: number } & LegCommon)
  | ({
      kind: "ride";
      /** Our line (from the leg's GTFS id), or null when M's planner names a line we don't list. */
      route: Route | null;
      shortName: string;
      color: string;
      textColor: string;
      mode: string;
      headsign: string;
      /** Stops travelled: the ones passed, plus the one you get off at. */
      stops: number;
      /** Names of the stops passed between boarding and getting off (unfolded under the step). */
      via: string[];
      /** M's trip id: finds this very vehicle in a stop's live times (follow mode). */
      tripId?: string;
      /** The stops passed, where they are and their timetable time (ms), when M sends them
       * (always so far): counts the stops behind you on board. */
      viaStops?: ViaStop[];
    } & LegCommon);

/** A stop passed on a ride: its own name, where it is, its timetable time (ms). */
export interface ViaStop {
  name: string;
  town: string | null;
  lat: number;
  lon: number;
  at: number;
}

export interface TripSummary {
  key: string;
  /** ms since 1970 (real instants). */
  start: number;
  end: number;
  minutes: number;
  /** The whole trip's length (sum of its legs), for "5,2 km · 11:53". */
  meters: number;
  legs: TripLeg[];
  walkOnly: boolean;
  walkMeters: number;
  /** Only cycling (bike mode): the card says "4,2 km à vélo". */
  bikeOnly: boolean;
  bikeMeters: number;
  /** When its answer was saved, if it came from the offline copy (ms): "Horaires de 14:05". */
  savedAt?: number;
}

const minutesOf = (seconds: number) => Math.max(1, Math.round(seconds / 60));

/** Our routes by the GTFS id M's planner uses ("SEM:92" is tram B, our "SEM:B"). */
export function routesByGtfs(routes: Route[]): Map<string, Route> {
  return new Map(routes.map((r) => [r.gtfsId, r]));
}

/**
 * M's planner names stops "Grenoble, Victor Hugo" (town first) and the trip's own ends "Origin" /
 * The stop's name alone, or null for an end (the screen names those itself).
 */
export function stopNameOf(name: string): string | null {
  if (name === "Origin" || name === "Destination") return null;
  const i = name.indexOf(", ");
  return (i > 0 ? name.slice(i + 2) : name).replace(/\s+/g, " ").trim();
}

function townOf(name: string): string | null {
  const i = name.indexOf(", ");
  return i > 0 ? name.slice(0, i) : null;
}

function common(leg: PlanLeg): LegCommon {
  return {
    minutes: minutesOf(leg.duration),
    meters: Math.round(leg.distance),
    start: leg.startTime,
    end: leg.endTime,
    from: { name: stopNameOf(leg.from.name), town: townOf(leg.from.name), lat: leg.from.lat, lon: leg.from.lon },
    to: { name: stopNameOf(leg.to.name), town: townOf(leg.to.name), lat: leg.to.lat, lon: leg.to.lon },
    path: leg.legGeometry?.points ? decodePolyline(leg.legGeometry.points) : [
      [leg.from.lon, leg.from.lat],
      [leg.to.lon, leg.to.lat],
    ],
  };
}

function viaStopsOf(leg: PlanLeg): { viaStops?: ViaStop[] } {
  const list = leg.intermediateStops ?? [];
  if (!list.length || list.some((s) => s.lat === undefined || s.lon === undefined)) return {};
  return {
    viaStops: list.map((s) => ({
      name: stopNameOf(s.name) ?? s.name,
      town: townOf(s.name),
      lat: s.lat!,
      lon: s.lon!,
      at: s.departure ?? s.arrival ?? leg.startTime,
    })),
  };
}

function legOf(leg: PlanLeg, byGtfs: Map<string, Route>): TripLeg | null {
  if (leg.mode === "BICYCLE") return { kind: "bike", ...common(leg) };
  if (leg.mode === "WALK") {
    // A few steps inside a stop (same platform transfer): not worth a chip.
    if (leg.duration < 30 && leg.distance < 30) return null;
    return { kind: "walk", ...common(leg) };
  }
  const route = (leg.routeId && byGtfs.get(leg.routeId)) || null;
  return {
    ...common(leg),
    kind: "ride",
    stops: (leg.intermediateStops?.length ?? 0) + 1,
    via: (leg.intermediateStops ?? []).map((s) => stopNameOf(s.name) ?? s.name),
    route,
    shortName: route?.shortName ?? leg.routeShortName ?? "",
    color: route?.color || leg.routeColor || "888888",
    textColor: route?.textColor || "FFFFFF",
    mode: leg.mode,
    headsign: leg.headsign ?? "",
    ...(leg.tripId ? { tripId: leg.tripId } : {}),
    ...viaStopsOf(leg),
  };
}

export function summarise(it: Itinerary, byGtfs: Map<string, Route>): TripSummary {
  const legs = it.legs.map((l) => legOf(l, byGtfs)).filter((l): l is TripLeg => l !== null);
  const walkOnly = legs.every((l) => l.kind === "walk");
  const bikeOnly = legs.some((l) => l.kind === "bike") && legs.every((l) => l.kind !== "ride");
  const rides = legs.map((l) => (l.kind === "ride" ? l.shortName : l.kind === "bike" ? "bike" : "~")).join(">");
  return {
    key: `${it.startTime}-${it.endTime}-${rides}`,
    start: it.startTime,
    end: it.endTime,
    minutes: minutesOf(it.duration),
    meters: legs.reduce((m, l) => m + l.meters, 0),
    legs,
    walkOnly,
    walkMeters: it.legs.filter((l) => l.mode === "WALK").reduce((m, l) => m + l.distance, 0),
    bikeOnly,
    bikeMeters: it.legs.filter((l) => l.mode === "BICYCLE").reduce((m, l) => m + l.distance, 0),
  };
}

/**
 * The trips as the list shows them: each once, transit first in M's order, and the walk-only
 * trip last unless walking is the fastest way, then first.
 */
export function orderTrips(trips: TripSummary[]): TripSummary[] {
  const seen = new Set<string>();
  const unique = trips.filter((t) => !seen.has(t.key) && seen.add(t.key));
  // At most 4 with lines (M's planner is asked for 5, I4), plus walking.
  const transit = unique.filter((t) => !t.walkOnly).slice(0, 4);
  const walk = unique.filter((t) => t.walkOnly).slice(0, 1);
  if (!walk.length) return transit;
  const fastest = Math.min(...transit.map((t) => t.minutes));
  return walk[0].minutes <= fastest ? [...walk, ...transit] : [...transit, ...walk];
}

/** Same stop name, whatever the dashes, spaces, case or accents ("Péri – Brossolette"). */
const sameName = (a: string, b: string) => fold(a).replace(/[^a-z0-9]+/g, "") === fold(b).replace(/[^a-z0-9]+/g, "");

/**
 * A trip that starts (or ends) at the very stop the user picked: M's planner still walks from the
 * stop's centre to its platform ("À pied 1 min · 40 m" to Péri – Brossolette when that stop was
 * the start). That walk is dropped, the trip starts with the
 * ride. Only when the ride's stop has the picked stop's name: another stop nearby keeps its walk.
 */
export function trimWalksAtStops(trip: TripSummary, fromStop: string | null, toStop: string | null): TripSummary {
  let legs = trip.legs;
  const [first, second] = legs;
  if (fromStop && first?.kind === "walk" && second?.kind === "ride" && second.from.name && sameName(second.from.name, fromStop))
    legs = legs.slice(1);
  const last = legs[legs.length - 1];
  const before = legs[legs.length - 2];
  if (toStop && last?.kind === "walk" && before?.kind === "ride" && before.to.name && sameName(before.to.name, toStop))
    legs = legs.slice(0, -1);
  if (legs === trip.legs) return trip;
  const start = legs[0].start;
  const end = legs[legs.length - 1].end;
  return { ...trip, legs, start, end, minutes: minutesOf((end - start) / 1000), meters: legs.reduce((m, l) => m + l.meters, 0) };
}

const clock = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/** "14:31", Grenoble time (the network's clock, whatever the device's time zone). */
export function clockAt(ms: number): string {
  return clock.format(new Date(ms));
}

/** The trip for the map: walks and rides as lines, the ends and the stops where you board or get off as points. */
export function tripGeoJSON(trip: TripSummary): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const leg of trip.legs) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: leg.path },
      properties: { kind: leg.kind, color: leg.kind === "ride" ? `#${leg.color}` : "" },
    });
    if (leg.kind === "ride") {
      for (const at of [leg.from, leg.to]) {
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [at.lon, at.lat] },
          properties: { kind: "stop", color: `#${leg.color}` },
        });
      }
    }
  }
  const first = trip.legs[0];
  const last = trip.legs[trip.legs.length - 1];
  if (first && last) {
    features.push({ type: "Feature", geometry: { type: "Point", coordinates: [first.from.lon, first.from.lat] }, properties: { kind: "start", color: "" } });
    features.push({ type: "Feature", geometry: { type: "Point", coordinates: [last.to.lon, last.to.lat] }, properties: { kind: "end", color: "" } });
  }
  return { type: "FeatureCollection", features };
}
