import type { Cluster, Route } from "../api/types";
import { decodePolyline } from "./polyline";
import { groupOf, type LineGroup } from "./lineGroups";
import { cableStations } from "./cableCar";

/** One feature of `GET /api/lines/poly?types=ligne`. */
export interface PolyFeature {
  properties: { CODE: string; id?: string; type?: string; shape: string[] };
}

export interface LineProps {
  id: string; // route id, "SEM:A"
  name: string; // "A"
  color: string; // "#3376B8"
  group: LineGroup;
}

export interface StopProps {
  code: string; // "SEM:GENLP", used for departures
  name: string;
  city: string;
}

/** Shape CODE "SEM_A" ↔ route id "SEM:A" (only the first "_" is the separator). */
export const codeToRouteId = (code: string) => code.replace("_", ":");

/**
 * Join line shapes with route info (colour, type). Shapes without a known
 * route are skipped: without a colour or a type we can't draw them correctly.
 */
export function buildLinesGeoJSON(
  features: PolyFeature[],
  routes: Route[]
): GeoJSON.FeatureCollection<GeoJSON.MultiLineString, LineProps> {
  const byId = new Map(routes.map((r) => [r.id, r]));
  const out: GeoJSON.Feature<GeoJSON.MultiLineString, LineProps>[] = [];
  for (const f of features) {
    const route = byId.get(codeToRouteId(f.properties.CODE));
    const parts = f.properties.shape ?? [];
    if (!route || parts.length === 0) continue;
    const group = groupOf(route);
    if (group === "other" || group === "school") continue; // not drawn (see lineGroups.ts)
    out.push({
      type: "Feature",
      geometry: { type: "MultiLineString", coordinates: parts.map((p) => decodePolyline(p)) },
      properties: { id: route.id, name: route.shortName, color: `#${route.color || "888888"}`, group },
    });
  }
  return { type: "FeatureCollection", features: out };
}

/**
 * M sends no shape for the cable car: a straight segment between its two stations, which is how
 * the cable runs. Nothing is added without exactly two stations, or when M sends a shape itself.
 */
export function withCableCar(
  lines: GeoJSON.FeatureCollection<GeoJSON.MultiLineString, LineProps>,
  routes: Route[],
  stops: Cluster[] | undefined
): GeoJSON.FeatureCollection<GeoJSON.MultiLineString, LineProps> {
  const route = routes.find((r) => groupOf(r) === "cable");
  const stations = cableStations(stops);
  if (!route || stations.length !== 2 || lines.features.some((f) => f.properties.id === route.id)) return lines;
  return {
    ...lines,
    features: [
      ...lines.features,
      {
        type: "Feature",
        geometry: { type: "MultiLineString", coordinates: [stations.map((s) => [s.lon, s.lat])] },
        properties: { id: route.id, name: route.shortName, color: `#${route.color || "888888"}`, group: "cable" },
      },
    ],
  };
}

/** Stops (clusters) as map points. Hidden clusters are left out. */
export function buildStopsGeoJSON(clusters: Cluster[]): GeoJSON.FeatureCollection<GeoJSON.Point, StopProps> {
  return {
    type: "FeatureCollection",
    features: clusters
      .filter((c) => c.visible !== false && Number.isFinite(c.lat) && Number.isFinite(c.lon))
      .map((c) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [c.lon, c.lat] },
        properties: { code: c.code, name: c.name, city: c.city },
      })),
  };
}
