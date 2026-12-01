import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

/**
 * Base map: OpenFreeMap "positron" (free, no key, no tracking), re-tinted to
 * the Névé palette so the coloured transit lines stand out.
 * Colours are replaced per layer; the layers themselves are kept.
 */
export const BASE_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export type MapTheme = "light" | "dark";

export interface MapPalette {
  land: string;
  park: string;
  wood: string;
  residential: string;
  ice: string;
  water: string;
  waterway: string;
  building: string;
  buildingOutline: string;
  roadCasing: string;
  road: string;
  roadMinor: string;
  roadPath: string;
  roadSubtle: string;
  rail: string;
  railDash: string;
  boundary: string;
  label: string;
  labelMinor: string;
  labelWater: string;
  labelPlace: string;
  halo: string;
  // Our own overlay layers
  casing: string;
  stopFill: string;
  stopStroke: string;
  selected: string;
  me: string;
  /** Service pins: ring around a tile, the live car-park pill, its number and dot. */
  pinRing: string;
  pinPill: string;
  pinText: string;
  live: string;
  /**
   * Road traffic "fluide": a clear light green (the first pale sage looked
   * odd), lighter than tram B's #479A45 so the two stay apart. Levels 2–4 keep M's colours.
   */
  trafficFree: string;
}

export const PALETTES: Record<MapTheme, MapPalette> = {
  light: {
    land: "#edf2f1",
    park: "#dce8e3",
    wood: "#d4e2dc",
    residential: "#e6edec",
    ice: "#f3f8f7",
    water: "#a8cecc",
    waterway: "#96c1bf",
    building: "#dce6e4",
    buildingOutline: "#cddad8",
    roadCasing: "#d0dcda",
    road: "#ffffff",
    roadMinor: "#f5f9f8",
    roadPath: "#ecf2f1",
    roadSubtle: "rgba(208,220,218,0.6)",
    rail: "#ccd7d5",
    railDash: "#f2f7f6",
    boundary: "#a3b3b0",
    label: "#3b4f4e",
    labelMinor: "#637574",
    labelWater: "#3d8080",
    labelPlace: "#16323a",
    halo: "rgba(237,242,241,0.9)",
    casing: "#ffffff",
    stopFill: "#ffffff",
    stopStroke: "#16323a",
    selected: "#1f7573",
    me: "#1f7573",
    pinRing: "#ffffff",
    trafficFree: "#8fd16a",
    pinPill: "#ffffff",
    pinText: "#16323a",
    live: "#1f8a62",
  },
  dark: {
    land: "#111c1d",
    park: "#122220",
    wood: "#12211e",
    residential: "#141f20",
    ice: "#182827",
    water: "#163a3a",
    waterway: "#1d4544",
    building: "#182626",
    buildingOutline: "#1f3131",
    roadCasing: "#1b2c2c",
    road: "#243536",
    roadMinor: "#1d2e2f",
    roadPath: "#1a2a2a",
    roadSubtle: "rgba(36,53,54,0.6)",
    rail: "#2a3d3e",
    railDash: "#172425",
    boundary: "#3e5556",
    label: "#a3b8b8",
    labelMinor: "#7f9696",
    labelWater: "#5aa3a2",
    labelPlace: "#e4eded",
    halo: "rgba(14,24,25,0.85)",
    casing: "#0e1819",
    stopFill: "#172425",
    stopStroke: "#e4eded",
    selected: "#3db5b2",
    me: "#3db5b2",
    pinRing: "#dfe8e9",
    trafficFree: "#6fbf5a",
    pinPill: "#1c2b2f",
    pinText: "#e6eff0",
    live: "#34d399",
  },
};

type Paint = Record<string, string>;

/** New colour paint properties for one base layer, or null to leave it as is. */
export function basePaintFor(layer: Pick<LayerSpecification, "id" | "type">, p: MapPalette): Paint | null {
  const id = layer.id;
  switch (layer.type) {
    case "background":
      return { "background-color": p.land };
    case "fill":
      if (id === "water") return { "fill-color": p.water };
      if (id === "park") return { "fill-color": p.park };
      if (id === "landcover_wood") return { "fill-color": p.wood };
      if (id.startsWith("landcover_ice") || id === "landcover_glacier") return { "fill-color": p.ice };
      if (id === "landuse_residential") return { "fill-color": p.residential };
      if (id === "building") return { "fill-color": p.building, "fill-outline-color": p.buildingOutline };
      if (id.startsWith("aeroway") || id.startsWith("road_area")) return { "fill-color": p.roadMinor };
      return { "fill-color": p.land };
    case "line":
      if (id === "waterway") return { "line-color": p.waterway };
      if (id.startsWith("boundary")) return { "line-color": p.boundary };
      if (id.endsWith("_dashline")) return { "line-color": p.railDash };
      if (id.startsWith("railway")) return { "line-color": p.rail };
      if (id.endsWith("_casing")) return { "line-color": p.roadCasing };
      if (id.endsWith("_subtle")) return { "line-color": p.roadSubtle };
      if (id === "highway_path" || id === "road_pier") return { "line-color": p.roadPath };
      if (id === "highway_minor") return { "line-color": p.roadMinor };
      if (id.startsWith("highway") || id.startsWith("tunnel") || id.startsWith("aeroway")) return { "line-color": p.road };
      return null;
    case "symbol":
      if (id.startsWith("water")) return { "text-color": p.labelWater, "text-halo-color": p.halo };
      if (id.startsWith("label_")) return { "text-color": p.labelPlace, "text-halo-color": p.halo };
      if (id.startsWith("highway-name-path")) return { "text-color": p.labelMinor, "text-halo-color": p.halo };
      return { "text-color": p.label, "text-halo-color": p.halo };
    default:
      return null;
  }
}

/** Layers we hide: US road shields make no sense around Grenoble. */
export const isHiddenBaseLayer = (id: string) => id.includes("shield");

/** A tinted copy of the base style (the input is not modified). */
export function tintStyle(style: StyleSpecification, p: MapPalette): StyleSpecification {
  const copy: StyleSpecification = structuredClone(style);
  // The shaded-relief raster source is unused by any layer: drop it (one less request).
  if (copy.sources["ne2_shaded"] && !copy.layers.some((l) => "source" in l && l.source === "ne2_shaded")) {
    delete copy.sources["ne2_shaded"];
  }
  copy.layers = copy.layers.map((layer) => {
    if (isHiddenBaseLayer(layer.id)) {
      return { ...layer, layout: { ...(layer.layout ?? {}), visibility: "none" } } as LayerSpecification;
    }
    const paint = basePaintFor(layer, p);
    return paint ? ({ ...layer, paint: { ...(layer.paint ?? {}), ...paint } } as LayerSpecification) : layer;
  });
  return copy;
}
