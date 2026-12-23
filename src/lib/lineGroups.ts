import type { Route } from "../api/types";
import type { LineShape } from "./lineBadge";

/**
 * Line groups drive what the map shows: trams + Chrono always, other M réso buses from zoom 11,
 * coaches off by default (switchable in the "Sur la carte" sheet). The cable car has its own switch;
 * M sends no shape for it, so it is drawn straight between its two stations (`networkGeo`).
 * School lines are not drawn: the API has a shape for only 70 of 397, 69 of
 * them around Voiron. They still appear in a stop's line list.
 */
export type LineGroup = "tram" | "chrono" | "bus" | "coach" | "cable" | "school" | "other";

/** The groups the map can draw. */
export type MapGroup = Exclude<LineGroup, "other" | "school">;

export const MAP_GROUPS: {
  group: MapGroup;
  labelKey: string;
  defaultOn: boolean;
  minZoom: number;
}[] = [
  { group: "tram", labelKey: "layers.tram", defaultOn: true, minZoom: 0 },
  { group: "chrono", labelKey: "layers.chrono", defaultOn: true, minZoom: 0 },
  { group: "bus", labelKey: "layers.bus", defaultOn: true, minZoom: 11 },
  { group: "coach", labelKey: "layers.coach", defaultOn: false, minZoom: 0 },
  { group: "cable", labelKey: "layers.cable", defaultOn: true, minZoom: 0 },
];

export function groupOf(route: Pick<Route, "type">): LineGroup {
  switch (route.type) {
    case "TRAM":
      return "tram";
    case "CHRONO":
    case "CHRONO_PERI":
      return "chrono";
    case "PROXIMO":
    case "FLEXO":
    case "NATURE":
    case "NAVETTE":
      return "bus";
    case "C38_STRUCT":
    case "C38_AUTRE":
    case "TRA":
    case "MCO":
      return "coach";
    case "BUL":
      return "cable";
    case "SCOL":
      return "school";
    default:
      return "other"; // SNCF, funicular: no drawable shape in the API
  }
}

/** Sort order for lists of lines: trams, Chrono, buses, coaches, school, cable car, other. */
const GROUP_ORDER: LineGroup[] = ["tram", "chrono", "bus", "coach", "school", "cable", "other"];

// One collator for every comparison: `localeCompare` with options builds a new one each call
// (26 ms of the Horaires list opening on a phone-speed CPU). Same order.
const byName = new Intl.Collator("fr", { numeric: true });

export function compareRoutes(a: Route, b: Route): number {
  const g = GROUP_ORDER.indexOf(groupOf(a)) - GROUP_ORDER.indexOf(groupOf(b));
  if (g !== 0) return g;
  return byName.compare(a.shortName, b.shortName);
}

// ---------- Badge shape, from M's public config (routestypes_2) ----------

/** One block of `GET /api/front/config/routestypes_2` (nested via linesbloc). */
export interface RouteTypeBlock {
  type?: string | string[];
  name?: string;
  logo_shape?: LineShape;
  logo_shapes?: Record<string, LineShape>;
  linesbloc?: RouteTypeBlock[];
}

export interface ShapeRules {
  byType: Record<string, LineShape>;
  byLine: Record<string, LineShape>;
}

/** Flatten the config into "route type → shape" and "line id → shape" lookups. */
export function shapeRulesFromConfig(config: RouteTypeBlock[]): ShapeRules {
  const rules: ShapeRules = { byType: {}, byLine: {} };
  const walk = (blocks: RouteTypeBlock[] | undefined) => {
    for (const block of blocks ?? []) {
      const types = Array.isArray(block.type) ? block.type : block.type ? [block.type] : [];
      if (block.logo_shape) {
        for (const t of types) rules.byType[t] ??= block.logo_shape;
      }
      Object.assign(rules.byLine, block.logo_shapes ?? {});
      walk(block.linesbloc);
    }
  };
  walk(config);
  return rules;
}

/** Official default when the config names no shape (SNCF, Bulle, school lines). */
export const DEFAULT_SHAPE: LineShape = "rounded";

export function shapeFor(route: Pick<Route, "id" | "type">, rules?: ShapeRules): LineShape {
  return rules?.byLine[route.id] ?? rules?.byType[route.type] ?? DEFAULT_SHAPE;
}
