import type { TrafficLevels, TrafficShape } from "../api/types";
import { decodePolyline } from "./polyline";

/**
 * Road traffic, drawn like M's site: per section its last level
 * (`nsv_id`): 1 fluide, 2 dense, 3 saturé, 4 bloqué; 0 = no measure, not drawn. Level 1 is a clear
 * light green (M's #66CC33 looked like tram B); 2–4 keep M's colours; all
 * levels the same width. Sections M marks
 * `visible_internet: 0` stay off, as on its site. `niveau` 0 = coarse view, 1 = detailed view.
 */
export type TrafficLevel = 1 | 2 | 3 | 4;

export interface TrafficProps {
  id: string;
  level: TrafficLevel;
  /** 0 coarse (zoomed out), 1 detailed (zoomed in). */
  detail: 0 | 1;
}

/** M's own colours for levels 2–4 (`nsvColorMap` on M's site). Level 1 comes from the palette. */
export const TRAFFIC_COLORS: Record<Exclude<TrafficLevel, 1>, string> = { 2: "#FF6600", 3: "#ff0000", 4: "#000000" };

/** The last level of a section, or null when it has none or 0. */
export function trafficLevel(levels: TrafficLevels | undefined, id: string): TrafficLevel | null {
  const list = levels?.[id];
  const nsv = list?.[list.length - 1]?.nsv_id;
  return nsv === 1 || nsv === 2 || nsv === 3 || nsv === 4 ? nsv : null;
}

export function buildTrafficGeoJSON(
  shapes: TrafficShape[],
  levels: TrafficLevels | undefined
): GeoJSON.FeatureCollection<GeoJSON.LineString, TrafficProps> {
  const features = shapes.flatMap((s) => {
    const p = s.properties;
    if (!p || p.visible_internet !== 1 || !p.shape) return [];
    const level = trafficLevel(levels, p.id);
    if (!level) return [];
    const coordinates = decodePolyline(p.shape);
    if (coordinates.length < 2) return [];
    return [
      {
        type: "Feature" as const,
        geometry: { type: "LineString" as const, coordinates },
        properties: { id: p.id, level, detail: p.niveau === 1 ? (1 as const) : (0 as const) },
      },
    ];
  });
  // Worst on top: fluide first, bloqué last.
  features.sort((a, b) => a.properties.level - b.properties.level);
  return { type: "FeatureCollection", features };
}
