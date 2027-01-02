import { useEffect, useRef, useState } from "react";
import {
  AttributionControl,
  LngLatBounds,
  Map as MlMap,
  setWorkerUrl,
  type ExpressionSpecification,
  type FilterSpecification,
  type GeoJSONSource,
  type LayerSpecification,
  type MapMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";
// MapLibre looks for its worker next to its own file, which Vite moves when it
// pre-bundles dependencies ("Worker failed to load" = nothing drawn). Point it
// at the worker explicitly; `?url` gives the right address in dev and in builds.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(workerUrl);

type PaintName = Parameters<MlMap["setPaintProperty"]>[1];
import "maplibre-gl/dist/maplibre-gl.css";
import { BASE_STYLE_URL, PALETTES, basePaintFor, tintStyle, type MapPalette, type MapTheme } from "./mapStyle";
import { MAP_GROUPS, type MapGroup } from "../lib/lineGroups";
import type { LineProps, StopProps } from "../lib/networkGeo";
import type { PoiPinProps } from "../lib/poi";
import { addLivePin, addPoiImages, LIVE_PIN_PREFIX, livePinId } from "./poiImages";
import { TRAFFIC_COLORS, type TrafficProps } from "../lib/traffic";
import { DEFAULT_CENTER } from "../config";
import { distanceM, isNearLine } from "../lib/nearby";
import { DUR } from "../lib/motion";
import { DESKTOP_QUERY } from "../hooks/useIsDesktop";

type LinesFC = GeoJSON.FeatureCollection<GeoJSON.MultiLineString, LineProps>;
type StopsFC = GeoJSON.FeatureCollection<GeoJSON.Point, StopProps>;
type PoisFC = GeoJSON.FeatureCollection<GeoJSON.Point, PoiPinProps>;
type TrafficFC = GeoJSON.FeatureCollection<GeoJSON.LineString, TrafficProps>;

export interface UserPosition {
  lon: number;
  lat: number;
}

export interface TransitMapProps {
  lines?: LinesFC;
  stops?: StopsFC;
  visible: Record<MapGroup, boolean>;
  selectedStop: string | null;
  /** A line shown alone (line screen): the others hide and the map fits it. */
  selectedLine?: string | null;
  /** While a line is open: the codes of its stops, the only stops drawn. */
  lineStops?: string[] | null;
  onSelectStop: (code: string | null) => void;
  /**
   * A tap that touches several stops (M lists some places once per network, a few metres apart:
   * "Verdun – Préfecture" for trams, "Verdun - Préfecture" for C9). The screen asks which one.
   */
  onSelectStops?: (codes: string[]) => void;
  position: UserPosition | null;
  /** Changes each time the user asks to be located, to re-centre the map. */
  positionRequest: number;
  /**
   * Follow mode: the map keeps the dot in view at the user's zoom, until the user
   * pans it; "Me localiser" (a new `positionRequest`) picks the follow back up.
   */
  followMe?: boolean;
  theme: MapTheme;
  /** Accessible name for the map canvas. */
  label: string;
  attribution: string;
  /** Shown if the map can't start (no WebGL, tiles unreachable). */
  unavailableText: string;
  /** A trip open in Itinéraire (`tripGeoJSON`): drawn on top, the network faded, the map fits it. */
  trip?: GeoJSON.FeatureCollection | null;
  /** Service pins (`buildPoiGeoJSON`) of the layers that are on. */
  pois?: PoisFC;
  /** The pin whose card is open ("parking:38185-P-003"). */
  selectedPoi?: string | null;
  onSelectPoi?: (key: string) => void;
  /** Road traffic lines, or null when the layer is off. */
  traffic?: TrafficFC | null;
  /** The computer's + / − buttons: a new `id` zooms the map in (delta 1) or out (delta -1) once. */
  zoomRequest?: { id: number; delta: number };
  /**
   * Phone: the part of the map the settled bottom sheet covers, and its size. On small
   * and medium the map frames what the sheet is about above it; on large it stays still.
   */
  frame?: { bottom: number; size: "small" | "medium" | "large" } | null;
  /** The wide layout (no sheet): a change of it is a turned phone, not a reason to move. */
  wide?: boolean;
  /** After the user moved or zoomed the map (Voi refreshes then, when stale). */
  onMoveEnd?: () => void;
}

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
/** A line is framed with the user's dot when they are this close to it. */
const LINE_WITH_ME_M = 1000;

const WIDTH: Record<MapGroup, ExpressionSpecification> = {
  coach: ["interpolate", ["linear"], ["zoom"], 9, 1.4, 13, 2.2, 16, 3],
  // Thinner than trams and Chrono at the opening zoom (12.5), so they stay on top visually.
  bus: ["interpolate", ["linear"], ["zoom"], 11, 0.8, 13, 1.6, 16, 3.5],
  chrono: ["interpolate", ["linear"], ["zoom"], 10, 1.8, 13, 3, 16, 5],
  cable: ["interpolate", ["linear"], ["zoom"], 10, 1.8, 13, 3, 16, 5],
  tram: ["interpolate", ["linear"], ["zoom"], 10, 2.5, 13, 4, 16, 7],
};

// Drawing order, bottom to top.
const LINE_ORDER: MapGroup[] = ["coach", "bus", "chrono", "cable", "tram"];
const lineLayerId = (g: MapGroup) => `lines-${g}`;

function overlayLayers(p: MapPalette, visible: Record<MapGroup, boolean>): LayerSpecification[] {
  const minZoom = Object.fromEntries(MAP_GROUPS.map((g) => [g.group, g.minZoom])) as Record<MapGroup, number>;
  const vis = (g: MapGroup) => (visible[g] ? "visible" : "none");
  const lines: LayerSpecification[] = LINE_ORDER.flatMap((g) => {
    const layer = {
      id: lineLayerId(g),
      type: "line",
      source: "network-lines",
      minzoom: minZoom[g],
      filter: ["==", ["get", "group"], g],
      layout: { "line-join": "round", "line-cap": "round", visibility: vis(g) },
      paint: { "line-color": ["get", "color"], "line-width": WIDTH[g] },
    } as LayerSpecification;
    if (g !== "tram") return [layer];
    // A thin halo under trams keeps them readable where lines overlap.
    const casing = {
      id: "lines-tram-casing",
      type: "line",
      source: "network-lines",
      filter: ["==", ["get", "group"], "tram"],
      layout: { "line-join": "round", "line-cap": "round", visibility: vis("tram") },
      paint: {
        "line-color": p.casing,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4.5, 13, 6.5, 16, 10],
      },
    } as LayerSpecification;
    return [casing, layer];
  });
  return lines;
}

function pointLayers(p: MapPalette): LayerSpecification[] {
  return [
    {
      id: "stops",
      type: "circle",
      source: "network-stops",
      // Stops fade in between 12 and 14 instead of popping up at 14 (you
      // had to zoom in too far to find one): tiny and half see-through at 12, as before from 14.
      minzoom: 12,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 1.5, 14, 3, 17, 6],
        "circle-color": p.stopFill,
        "circle-stroke-color": p.stopStroke,
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 12, 0.75, 14, 1.5, 17, 2.5],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 13, 1],
        "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 13, 1],
      },
    },
    {
      id: "stops-selected",
      type: "circle",
      source: "network-stops",
      filter: ["==", ["get", "code"], ""],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 6, 17, 10],
        "circle-color": p.selected,
        "circle-stroke-color": p.stopFill,
        "circle-stroke-width": 3,
      },
    },
    {
      id: "me-halo",
      type: "circle",
      source: "me",
      paint: { "circle-radius": 20, "circle-color": p.me, "circle-opacity": 0.14 },
    },
    {
      id: "me-dot",
      type: "circle",
      source: "me",
      paint: { "circle-radius": 7, "circle-color": p.me, "circle-stroke-color": p.casing, "circle-stroke-width": 3 },
    },
  ] as LayerSpecification[];
}

/**
 * Road traffic: under the transit lines. M's coarse sections come in pairs, one per
 * direction, offset from the road: between zoom 10 and 13.4 they looked off the streets (M itself switches at 10 m per pixel). So the detailed ones from zoom 10, the coarse
 * ones only below, where the pairs merge. All levels 1.5 → 3 px;
 * fluide a clear light green, dense / saturé / bloqué in M's colours, bloqué
 * with a light edge (black vanished on the dark map).
 */
const TRAFFIC_DETAIL_ZOOM = 10;
const trafficColor = (p: MapPalette): ExpressionSpecification => [
  "match",
  ["get", "level"],
  1,
  p.trafficFree,
  2,
  TRAFFIC_COLORS[2],
  3,
  TRAFFIC_COLORS[3],
  TRAFFIC_COLORS[4],
];
// Every level the same width ("all 1.5 → 3 px like the green one").
const TRAFFIC_WIDTH: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 10, 1.5, 16, 3];
const trafficLayers = (p: MapPalette): LayerSpecification[] =>
  [0, 1].flatMap((detail) => {
    const zoom = detail === 0 ? { maxzoom: TRAFFIC_DETAIL_ZOOM } : { minzoom: TRAFFIC_DETAIL_ZOOM };
    const base = { type: "line", source: "traffic", ...zoom, layout: { "line-join": "round", "line-cap": "round" } };
    return [
      {
        ...base,
        id: `traffic-${detail}-edge`,
        filter: ["all", ["==", ["get", "detail"], detail], ["==", ["get", "level"], 4]],
        paint: { "line-color": p.pinRing, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3, 16, 5] },
      },
      {
        ...base,
        id: `traffic-${detail}`,
        filter: ["==", ["get", "detail"], detail],
        paint: { "line-color": trafficColor(p), "line-width": TRAFFIC_WIDTH },
      },
    ] as LayerSpecification[];
  });
const TRAFFIC_LAYER_IDS = ["traffic-0-edge", "traffic-0", "traffic-1-edge", "traffic-1"];

/**
 * Service pins:
 * - car parks, M and Métrovélo agencies (82): from zoom 10, always drawn;
 * - EV charging, bike lockers, car-pool points (1 160): from zoom 11, thinned where they overlap;
 * - from zoom 14, a car park with a live count becomes a pill "P 389 ●" (all of them at once,
 *   never some pills and some plain P side by side);
 * - every pin grows from 75 % (zoom ≤ 11) to full size (zoom 14).
 */
// Webcams (6) are major; Citiz stations (397) thinned like the minor
// pins until their pills (free cars) take over at PILL_ZOOM, pills thinned too; Voi (~1 900) from
// zoom 13, smaller, thinned.
const MAJOR_POIS = ["parking", "agency", "bikeAgency", "cam"];
const OWN_LAYER_POIS = ["citiz", "voi"];
const NONE: FilterSpecification = ["==", ["get", "key"], ""];
const POI_LAYER_IDS = ["pois-minor", "pois-major", "pois-parking-early", "pois-parking-live", "pois-citiz", "pois-citiz-live", "pois-voi"];
const PIN_SIZE: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 11, 0.75, 14, 1];
const VOI_SIZE: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 13, 0.55, 16, 0.75];
/** From this zoom, live car parks show their number. */
const PILL_ZOOM = 14;
const poiLayers = (): LayerSpecification[] =>
  [
    {
      id: "pois-minor",
      type: "symbol",
      source: "pois",
      minzoom: 11,
      filter: ["!", ["in", ["get", "kind"], ["literal", [...MAJOR_POIS, ...OWN_LAYER_POIS]]]],
      layout: {
        "icon-image": ["concat", "poi-", ["get", "icon"]],
        "icon-size": PIN_SIZE,
        "icon-padding": 1,
        "symbol-sort-key": ["get", "sort"],
      },
    },
    {
      id: "pois-major",
      type: "symbol",
      source: "pois",
      minzoom: 10,
      filter: ["all", ["in", ["get", "kind"], ["literal", MAJOR_POIS]], ["==", ["get", "label"], ""]],
      layout: {
        "icon-image": ["concat", "poi-", ["get", "icon"]],
        "icon-size": PIN_SIZE,
        "icon-allow-overlap": true,
        "symbol-sort-key": ["get", "sort"],
      },
    },
    {
      // A live car park is a plain P until the pill takes over at PILL_ZOOM (a P left under the
      // pill showed its white ring as a thin line round the pill's P).
      id: "pois-parking-early",
      type: "symbol",
      source: "pois",
      minzoom: 10,
      maxzoom: PILL_ZOOM,
      filter: ["all", ["==", ["get", "kind"], "parking"], ["!=", ["get", "label"], ""]],
      layout: {
        "icon-image": "poi-parking",
        "icon-size": PIN_SIZE,
        "icon-allow-overlap": true,
      },
    },
    {
      id: "pois-parking-live",
      type: "symbol",
      source: "pois",
      minzoom: PILL_ZOOM,
      filter: ["all", ["==", ["get", "kind"], "parking"], ["!=", ["get", "label"], ""]],
      layout: {
        "icon-image": ["concat", LIVE_PIN_PREFIX, ["get", "kind"], "-", ["get", "label"]],
        // Its P sits where the plain P was, the number to the right.
        "icon-anchor": "left",
        "icon-offset": [-15, 0],
        "icon-allow-overlap": true,
      },
    },
    {
      id: "pois-citiz",
      type: "symbol",
      source: "pois",
      minzoom: 11,
      maxzoom: PILL_ZOOM,
      filter: ["==", ["get", "kind"], "citiz"],
      layout: { "icon-image": "poi-citiz", "icon-size": PIN_SIZE, "icon-padding": 1, "symbol-sort-key": ["get", "sort"] },
    },
    {
      id: "pois-citiz-live",
      type: "symbol",
      source: "pois",
      minzoom: PILL_ZOOM,
      filter: ["==", ["get", "kind"], "citiz"],
      layout: {
        "icon-image": ["concat", LIVE_PIN_PREFIX, ["get", "kind"], "-", ["get", "label"]],
        "icon-anchor": "left",
        "icon-offset": [-15, 0],
        "icon-padding": 1,
      },
    },
    {
      id: "pois-voi",
      type: "symbol",
      source: "pois",
      minzoom: 13,
      filter: ["==", ["get", "kind"], "voi"],
      layout: { "icon-image": ["concat", "poi-", ["get", "icon"]], "icon-size": VOI_SIZE, "icon-padding": 0 },
    },
    // The open card's pin, drawn again on top with an accent border (clearer
    // than a soft halo). Filters set by the selection effect.
    {
      id: "pois-selected",
      type: "symbol",
      source: "pois",
      filter: NONE,
      layout: { "icon-image": ["concat", "poi-", ["get", "icon"], "-sel"], "icon-size": PIN_SIZE, "icon-allow-overlap": true },
    },
    {
      id: "pois-selected-early",
      type: "symbol",
      source: "pois",
      maxzoom: PILL_ZOOM,
      filter: NONE,
      layout: { "icon-image": ["concat", "poi-", ["get", "icon"], "-sel"], "icon-size": PIN_SIZE, "icon-allow-overlap": true },
    },
    {
      id: "pois-selected-pill",
      type: "symbol",
      source: "pois",
      minzoom: PILL_ZOOM,
      filter: NONE,
      layout: {
        "icon-image": ["concat", LIVE_PIN_PREFIX, ["get", "kind"], "-", ["get", "label"], "-sel"],
        "icon-anchor": "left",
        "icon-offset": [-18, 0],
        "icon-allow-overlap": true,
      },
    },
  ] as LayerSpecification[];

/**
 * A trip (Itinéraire): rides in their line's colour on a casing, walks as dots in the app's
 * accent, white dots where you board or get off, the start as a ring and the end filled.
 */
const TRIP_LINE_LAYERS = (p: MapPalette): LayerSpecification[] =>
  [
    {
      id: "trip-ride-casing",
      type: "line",
      source: "trip",
      filter: ["==", ["get", "kind"], "ride"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": p.casing, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 7, 16, 14] },
    },
    {
      id: "trip-ride",
      type: "line",
      source: "trip",
      filter: ["==", ["get", "kind"], "ride"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 16, 8] },
    },
    {
      id: "trip-walk",
      type: "line",
      source: "trip",
      filter: ["==", ["get", "kind"], "walk"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": p.me,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3, 16, 6],
        "line-dasharray": [0, 2],
      },
    },
    {
      id: "trip-bike",
      type: "line",
      source: "trip",
      filter: ["==", ["get", "kind"], "bike"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": p.me, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 16, 7] },
    },
  ] as LayerSpecification[];

const TRIP_POINT_LAYERS = (p: MapPalette): LayerSpecification[] =>
  [
    {
      id: "trip-stops",
      type: "circle",
      source: "trip",
      filter: ["==", ["get", "kind"], "stop"],
      paint: { "circle-radius": 5, "circle-color": p.casing, "circle-stroke-color": ["get", "color"], "circle-stroke-width": 3 },
    },
    {
      id: "trip-start",
      type: "circle",
      source: "trip",
      filter: ["==", ["get", "kind"], "start"],
      paint: { "circle-radius": 7, "circle-color": p.casing, "circle-stroke-color": p.me, "circle-stroke-width": 4 },
    },
    {
      id: "trip-end",
      type: "circle",
      source: "trip",
      filter: ["==", ["get", "kind"], "end"],
      paint: { "circle-radius": 8, "circle-color": p.me, "circle-stroke-color": p.casing, "circle-stroke-width": 3 },
    },
  ] as LayerSpecification[];

/** Colour paints of our own layers, for a theme change. */
function overlayPaints(p: MapPalette): [string, string, string][] {
  return [
    ["lines-tram-casing", "line-color", p.casing],
    ["stops", "circle-color", p.stopFill],
    ["stops", "circle-stroke-color", p.stopStroke],
    ["stops-selected", "circle-color", p.selected],
    ["stops-selected", "circle-stroke-color", p.stopFill],
    ["me-halo", "circle-color", p.me],
    ["me-dot", "circle-color", p.me],
    ["me-dot", "circle-stroke-color", p.casing],
    ["trip-ride-casing", "line-color", p.casing],
    ["trip-walk", "line-color", p.me],
    ["trip-bike", "line-color", p.me],
    ["trip-stops", "circle-color", p.casing],
    ["trip-start", "circle-color", p.casing],
    ["trip-start", "circle-stroke-color", p.me],
    ["trip-end", "circle-color", p.me],
    ["trip-end", "circle-stroke-color", p.casing],
  ];
}

/** Draws the pill of every live number in `pois` (replaced on a theme change). */
function addLivePins(map: MlMap, pois: PoisFC | undefined, theme: MapTheme) {
  const c = PALETTES[theme];
  const ids = new Set((pois?.features ?? []).filter((f) => f.properties.label).map((f) => livePinId(f.properties.kind, f.properties.label)));
  for (const id of ids) addLivePin(map, id, { ring: c.pinRing, pill: c.pinPill, live: c.live, selected: c.selected, text: c.pinText });
}

/**
 * The part of the map people can see. Phone: the bottom sheet covers ~38 % of the height.
 * Computer / wide layout: the screens' panel covers the left side, so everything framed (a trip,
 * a line, the user) is centred right of it.
 */
function visiblePadding(el: HTMLElement, sheet?: number | null) {
  // The map runs under the clock and, sideways, the camera cutout: nothing is framed there.
  const inset = (side: "top" | "right") => parseFloat(getComputedStyle(el).getPropertyValue(`--safe-${side}`)) || 0;
  const top = inset("top");
  const panel = window.matchMedia?.(DESKTOP_QUERY).matches ? document.querySelector(".desktop-panel") : null;
  if (panel) {
    const left = Math.max(0, Math.round(panel.getBoundingClientRect().right - el.getBoundingClientRect().left));
    return { top, left, right: inset("right"), bottom: 0 };
  }
  // Phone: what the settled sheet covers, about the medium height before it has said.
  return { top, left: 0, right: 0, bottom: sheet ?? Math.round(el.clientHeight * 0.38) };
}

/** The dot slides to a new GPS fix in this time; further than `DOT_JUMP_M`, it jumps. */
const DOT_SLIDE_MS = 900;
const DOT_JUMP_M = 1000;

/** How close the map comes to an open stop (15, was 15.5). */
const STOP_ZOOM = 15;

export default function TransitMap(props: TransitMapProps) {
  const { lines, stops, visible, selectedStop, selectedLine = null, position, positionRequest, theme } = props;
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const baseRef = useRef<StyleSpecification | null>(null);
  const latest = useRef(props);
  latest.current = props;
  // The "Me localiser" tap this map has already flown to; starts at the current one.
  const flownRequest = useRef(props.positionRequest);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  /** Centres the map again on the part left visible. */
  const repad = useRef(() => {});
  // The stop the user last tapped on the map: no need to move the map for it.
  const tapped = useRef<string | null>(null);
  const tappedPoi = useRef<string | null>(null);

  // ---------- Create the map once ----------
  useEffect(() => {
    let cancelled = false;
    let map: MlMap | null = null;

    (async () => {
      try {
        const res = await fetch(BASE_STYLE_URL);
        if (!res.ok) throw new Error(`style ${res.status}`);
        const base = (await res.json()) as StyleSpecification;
        if (cancelled || !container.current) return;
        baseRef.current = base;
        const p = PALETTES[latest.current.theme];

        map = new MlMap({
          container: container.current,
          style: tintStyle(base, p),
          center: DEFAULT_CENTER,
          zoom: 12.5,
          minZoom: 8,
          maxZoom: 18.5,
          maxBounds: [
            [4.6, 44.6],
            [6.9, 45.9],
          ],
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          attributionControl: false,
        });
        mapRef.current = map;
        // Development only: lets the screenshot scripts inspect the map.
        if (import.meta.env.DEV) (window as unknown as { __mAltMap?: MlMap }).__mAltMap = map;
        map.touchZoomRotate.disableRotation();
        map.addControl(new AttributionControl({ compact: true, customAttribution: latest.current.attribution }), "bottom-right");
        // Start the credits folded (an ⓘ button); MapLibre opens them on first load.
        container.current
          .querySelector(".maplibregl-ctrl-attrib")
          ?.classList.remove("maplibregl-compact-show");
        map.getCanvas().setAttribute("aria-label", latest.current.label);
        // The bottom sheet (phone) or the panel (computer) hides part of the map: centre on the
        // part people can see, again whenever the window changes size.
        const el = container.current;
        map.setPadding(visiblePadding(el, latest.current.frame?.bottom));
        // Setting the padding is a jump: it would stop a move halfway (a phone turned while the
        // map flies to a stop), so during a move it waits for the end, measured then.
        const m = map;
        let waiting = false;
        const pad = () => {
          // Following: each fix slides the map, so there is nearly always a move to wait for, and
          // the dot stayed off screen meanwhile. Only a flight that zooms is left to end.
          if (!m.isMoving() || (latest.current.followMe && !m.isZooming())) {
            m.setPadding(visiblePadding(el, latest.current.frame?.bottom));
          } else if (!waiting) {
            waiting = true;
            m.once("moveend", () => {
              waiting = false;
              pad();
            });
          }
        };
        repad.current = pad;
        map.on("resize", pad);

        // Add our lines and stops as soon as the style is parsed, not on "load",
        // which waits for every base-map tile and font of the first view: the line data sat
        // ready ~1.5 s waiting for it. Base tiles now stream in around them.
        map.once("style.load", () => {
          if (!map || cancelled) return;
          const firstSymbol = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
          map.addSource("network-lines", { type: "geojson", data: latest.current.lines ?? EMPTY });
          map.addSource("network-stops", { type: "geojson", data: latest.current.stops ?? EMPTY });
          map.addSource("me", { type: "geojson", data: EMPTY });
          map.addSource("trip", { type: "geojson", data: latest.current.trip ?? EMPTY });
          map.addSource("pois", { type: "geojson", data: latest.current.pois ?? EMPTY });
          map.addSource("traffic", { type: "geojson", data: latest.current.traffic ?? EMPTY });
          addPoiImages(map, { ring: p.pinRing, pill: p.pinPill, live: p.live, selected: p.selected });
          // Each live number gets its own whole pill, drawn when the map first needs it.
          map.on("styleimagemissing", (e: { id: string }) => {
            if (!e.id.startsWith(LIVE_PIN_PREFIX)) return;
            const c = PALETTES[latest.current.theme];
            addLivePin(map!, e.id.replace(/-sel$/, ""), { ring: c.pinRing, pill: c.pinPill, live: c.live, selected: c.selected, text: c.pinText });
          });
          // Road traffic under everything of ours; lines go under the place names, the trip above
          // the network; stops, the trip's points and "me" on top of everything.
          for (const layer of trafficLayers(p)) map.addLayer(layer, firstSymbol);
          for (const layer of overlayLayers(p, latest.current.visible)) map.addLayer(layer, firstSymbol);
          for (const layer of TRIP_LINE_LAYERS(p)) map.addLayer(layer, firstSymbol);
          for (const layer of pointLayers(p)) map.addLayer(layer);
          for (const layer of TRIP_POINT_LAYERS(p)) map.addLayer(layer, "me-halo");
          // Service pins above the stops, under the selected stop, the trip's points and "me".
          for (const layer of poiLayers()) map.addLayer(layer, "stops-selected");

          map.on("click", (e: MapMouseEvent) => {
            const { x, y } = e.point;
            // A service pin sits on top: it wins over a stop under it.
            const pin = map!.queryRenderedFeatures(
              [
                [x - 14, y - 14],
                [x + 14, y + 14],
              ],
              { layers: POI_LAYER_IDS }
            )[0];
            if (pin && latest.current.onSelectPoi) {
              const key = (pin.properties as PoiPinProps).key;
              tappedPoi.current = key;
              latest.current.onSelectPoi(key);
              return;
            }
            const hits = map!.queryRenderedFeatures(
              [
                [x - 12, y - 12],
                [x + 12, y + 12],
              ],
              { layers: ["stops", "stops-selected"] }
            );
            const codes = [...new Set(hits.map((h) => (h.properties as StopProps).code))];
            if (codes.length > 1 && latest.current.onSelectStops) {
              latest.current.onSelectStops(codes);
              return;
            }
            const code = codes[0] ?? null;
            tapped.current = code;
            latest.current.onSelectStop(code);
          });
          map.on("moveend", (e: { originalEvent?: unknown }) => {
            // Only the user's own moves, not ours (flying to a stop, framing a line).
            if (e.originalEvent) latest.current.onMoveEnd?.();
          });
          for (const id of ["stops", ...POI_LAYER_IDS]) {
            map.on("mousemove", id, () => (map!.getCanvas().style.cursor = "pointer"));
            map.on("mouseleave", id, () => (map!.getCanvas().style.cursor = ""));
          }
          setReady(true);
        });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  // ---------- Keep the map in sync with the props ----------
  useEffect(() => {
    if (ready) (mapRef.current?.getSource("network-lines") as GeoJSONSource | undefined)?.setData(lines ?? EMPTY);
  }, [ready, lines]);

  useEffect(() => {
    if (ready) (mapRef.current?.getSource("network-stops") as GeoJSONSource | undefined)?.setData(stops ?? EMPTY);
  }, [ready, stops]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    for (const g of LINE_ORDER) {
      // A selected line shows whatever its group's switch says; everything else hides.
      const v = selectedLine || visible[g] ? "visible" : "none";
      const group: FilterSpecification = ["==", ["get", "group"], g];
      const filter: FilterSpecification = selectedLine ? ["all", group, ["==", ["get", "id"], selectedLine]] : group;
      map.setLayoutProperty(lineLayerId(g), "visibility", v);
      map.setFilter(lineLayerId(g), filter);
      if (g === "tram") {
        map.setLayoutProperty("lines-tram-casing", "visibility", v);
        map.setFilter("lines-tram-casing", filter);
      }
    }
  }, [ready, visible, selectedLine]);

  // A line open: only its stops, so a tap picks one of them.
  const lineStops = selectedLine ? (props.lineStops ?? null) : null;
  const lineStopsKey = lineStops?.join("|") ?? "";
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter("stops", lineStops ? ["in", ["get", "code"], ["literal", lineStops]] : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the list
  }, [ready, lineStopsKey]);

  // Fit the selected line in the part of the map the sheet leaves visible, with the user's dot
  // too when they are within 1 km of the line; far away, only the line.
  // On the line's own shape, not the whole set: the cable car joins the lines when the stops
  // arrive, which must not frame the open line a second time.
  const selectedShape = lines?.features.find((x) => x.properties.id === selectedLine);
  useEffect(() => {
    const map = mapRef.current;
    const f = selectedShape;
    if (!ready || !map || !f) return;
    const b = new LngLatBounds();
    for (const part of f.geometry.coordinates) for (const c of part) b.extend(c as [number, number]);
    const me = latest.current.position;
    if (me && isNearLine(f.geometry.coordinates, me, LINE_WITH_ME_M)) b.extend([me.lon, me.lat]);
    if (!b.isEmpty()) map.fitBounds(b, { padding: 40, maxZoom: 15, duration: DUR.sheet });
  }, [ready, selectedShape]);

  useEffect(() => {
    const map = mapRef.current;
    const base = baseRef.current;
    if (!ready || !map || !base) return;
    const p = PALETTES[theme];
    for (const layer of base.layers) {
      const paint = basePaintFor(layer, p);
      if (!paint || !map.getLayer(layer.id)) continue;
      for (const [prop, value] of Object.entries(paint)) map.setPaintProperty(layer.id, prop as PaintName, value);
    }
    for (const [id, prop, value] of overlayPaints(p)) map.setPaintProperty(id, prop as PaintName, value);
    for (const id of TRAFFIC_LAYER_IDS)
      map.setPaintProperty(id, "line-color", id.endsWith("-edge") ? p.pinRing : trafficColor(p));
    addPoiImages(map, { ring: p.pinRing, pill: p.pinPill, live: p.live, selected: p.selected });
    addLivePins(map, latest.current.pois, theme);
  }, [ready, theme]);

  const { pois, selectedPoi = null } = props;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    // Pills first: asked for on demand ("styleimagemissing"), they came too late and stayed
    // missing after a zoom in.
    addLivePins(map, pois, latest.current.theme);
    (map.getSource("pois") as GeoJSONSource | undefined)?.setData(pois ?? EMPTY);
  }, [ready, pois]);

  const traffic = props.traffic ?? null;
  useEffect(() => {
    if (ready) (mapRef.current?.getSource("traffic") as GeoJSONSource | undefined)?.setData(traffic ?? EMPTY);
  }, [ready, traffic]);

  // The open card's pin gets a soft halo; opened from elsewhere (a link), the map goes to it.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const isSel: FilterSpecification = ["==", ["get", "key"], selectedPoi ?? ""];
    map.setFilter("pois-selected", ["all", isSel, ["==", ["get", "label"], ""]]);
    map.setFilter("pois-selected-early", ["all", isSel, ["!=", ["get", "label"], ""]]);
    map.setFilter("pois-selected-pill", ["all", isSel, ["!=", ["get", "label"], ""]]);
    if (!selectedPoi || selectedPoi === tappedPoi.current) return;
    const f = latest.current.pois?.features.find((x) => x.properties.key === selectedPoi);
    if (f) map.easeTo({ center: f.geometry.coordinates as [number, number], zoom: Math.max(map.getZoom(), 15) });
  }, [ready, selectedPoi, pois]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter("stops-selected", ["==", ["get", "code"], selectedStop ?? ""]);
    // On a line screen the map shows the whole line instead (effect below).
    if (!selectedStop || latest.current.selectedLine) return;
    // Phone: always centred above the sheet, tapped on the map too, in one move with the sheet
    // (the first stop tapped after opening the app didn't zoom until the sheet
    // changed height). Computer: a stop tapped on the map stays where it is; opened from elsewhere
    // (a link, the back button, search), the map goes to it.
    const el = container.current;
    const frame = latest.current.frame;
    const phone = !!frame && !!el && !window.matchMedia?.(DESKTOP_QUERY).matches;
    if (!phone && selectedStop === tapped.current) return;
    const f = latest.current.stops?.features.find((s) => s.properties.code === selectedStop);
    if (!f) return;
    const center = f.geometry.coordinates as [number, number];
    const zoom = Math.max(map.getZoom(), STOP_ZOOM);
    if (phone) map.easeTo({ center, zoom, padding: visiblePadding(el!, frame!.bottom), duration: DUR.sheet });
    else map.easeTo({ center, zoom });
  }, [ready, selectedStop, stops]);

  // The dot slides from one GPS fix to the next instead of jumping.
  const shownDot = useRef<[number, number] | null>(null);
  const dotFrame = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const source = map.getSource("me") as GeoJSONSource | undefined;
    const draw = (c: [number, number] | null) => {
      shownDot.current = c;
      source?.setData(c ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: {} }] } : EMPTY);
    };
    cancelAnimationFrame(dotFrame.current);
    const to: [number, number] | null = position ? [position.lon, position.lat] : null;
    const from = shownDot.current;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!to || !from || still || distanceM({ lon: from[0], lat: from[1] }, position!) > DOT_JUMP_M) return draw(to);
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / DOT_SLIDE_MS);
      draw([from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k]);
      if (k < 1) dotFrame.current = requestAnimationFrame(step);
    };
    dotFrame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(dotFrame.current);
  }, [ready, position]);

  // Fly to the user only on a new tap of "Me localiser", not when a map opens with a position
  // already known (the line page's own map flew to the user instead of framing the line).
  // Follow mode: each fix moves the map along at the user's zoom, until they pan (every fix was a "Me localiser" and zoomed back in 1–2 s after a zoom out).
  const followMe = !!props.followMe;
  const detached = useRef(false);
  const followStarted = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    detached.current = false;
    followStarted.current = false;
    if (!followMe) return;
    const onPan = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) detached.current = true;
    };
    map.on("dragstart", onPan);
    return () => {
      map.off("dragstart", onPan);
    };
  }, [ready, followMe]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !position) return;
    if (positionRequest !== flownRequest.current) {
      flownRequest.current = positionRequest;
      detached.current = false;
      followStarted.current = followMe;
      map.flyTo({ center: [position.lon, position.lat], zoom: Math.max(map.getZoom(), 15.5) });
      return;
    }
    if (!followMe || detached.current) return;
    if (!followStarted.current) {
      followStarted.current = true;
      map.flyTo({ center: [position.lon, position.lat], zoom: Math.max(map.getZoom(), 15.5) });
      return;
    }
    // A pinch under way: never fight the fingers; the next fix catches up.
    if (map.isZooming() || map.isRotating()) return;
    map.easeTo({ center: [position.lon, position.lat], duration: DOT_SLIDE_MS, easing: (k) => k });
  }, [ready, position, positionRequest, followMe]);

  // + / − on a computer: one zoom level per tap, animated like the mouse wheel.
  const zoomRequest = props.zoomRequest;
  const zoomedRequest = useRef(zoomRequest?.id ?? 0);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !zoomRequest || zoomRequest.id === zoomedRequest.current) return;
    zoomedRequest.current = zoomRequest.id;
    if (zoomRequest.delta > 0) map.zoomIn();
    else map.zoomOut();
  }, [ready, zoomRequest]);

  // A trip: draw it, fade the network under it, and frame it in the part the sheet leaves visible.
  const trip = props.trip ?? null;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("trip") as GeoJSONSource | undefined)?.setData(trip ?? EMPTY);
    const opacity = trip ? 0.3 : 1;
    for (const g of LINE_ORDER) map.setPaintProperty(lineLayerId(g), "line-opacity", opacity);
    map.setPaintProperty("lines-tram-casing", "line-opacity", opacity);
    // Follow mode keeps you in view (back on the tab mid-trip: it framed the whole trip).
    if (!trip || latest.current.followMe) return;
    const b = new LngLatBounds();
    for (const f of trip.features) {
      const g = f.geometry;
      if (g.type === "LineString") for (const c of g.coordinates) b.extend(c as [number, number]);
      else if (g.type === "Point") b.extend(g.coordinates as [number, number]);
    }
    if (!b.isEmpty()) map.fitBounds(b, { padding: 50, maxZoom: 16, duration: DUR.sheet });
  }, [ready, trip]);

  // A phone turned (the layout swapped): the map keeps its centre and zoom, in the middle of the
  // part now left visible. Resized here, once the new layout is in the page: MapLibre's own resize
  // can come before it.
  const wide = !!props.wide;
  const wasWide = useRef(wide);
  // What was open when the sheet came back: its first height is no reason to frame it again.
  const turned = useRef<unknown[] | null>(null);
  const subject = () => {
    const p = latest.current;
    return [p.selectedStop, p.selectedLine, p.selectedPoi, p.trip, p.followMe];
  };
  useEffect(() => {
    if (wasWide.current === wide) return;
    wasWide.current = wide;
    // Before the map is ready nothing is framed yet: the first framing must still happen.
    turned.current = wide || !ready ? null : subject();
    mapRef.current?.resize();
  }, [wide, ready]);

  // the sheet changed height (on release, with its slide): frame its subject (the line,
  // the trip, the stop, the place) in the part left visible, in one move with the sheet: the
  // padding is animated with the zoom, never set first (it jumped, then moved).
  // A large sheet frames as medium (`frame.bottom` is capped). Nothing to
  // frame (home): the map stays still, only its padding follows the sheet.
  const frame = props.frame ?? null;
  const frameKey = frame ? `${frame.size}:${frame.bottom}` : "";
  useEffect(() => {
    const map = mapRef.current;
    const el = container.current;
    if (!ready || !map || !el || !frame || window.matchMedia?.(DESKTOP_QUERY).matches) return;
    const padding = visiblePadding(el, frame.bottom);
    const before = turned.current;
    turned.current = null;
    if (before && subject().every((v, i) => v === before[i])) {
      repad.current();
      return;
    }
    const p = latest.current;
    const fit = (b: LngLatBounds, margin: number, maxZoom: number) => {
      const cam = map.cameraForBounds(b, {
        padding: { top: padding.top + margin, bottom: padding.bottom + margin, left: margin, right: margin },
        absolutePadding: true,
        maxZoom,
      });
      if (cam) map.easeTo({ ...cam, padding, duration: DUR.sheet });
    };
    // Follow mode: you stay centred, the map only slides with the sheet; moved by hand, it stays
    // still (it framed the whole trip, then the next fix flew back to the dot).
    if (p.followMe && p.position && !detached.current) {
      map.easeTo({ center: [p.position.lon, p.position.lat], padding, duration: DUR.sheet });
      return;
    }
    const b = new LngLatBounds();
    if (p.trip && !p.followMe) {
      for (const f of p.trip.features) {
        const g = f.geometry;
        if (g.type === "LineString") for (const c of g.coordinates) b.extend(c as [number, number]);
        else if (g.type === "Point") b.extend(g.coordinates as [number, number]);
      }
      if (!b.isEmpty()) return fit(b, 50, 16);
    }
    if (p.selectedLine && !p.followMe) {
      const f = p.lines?.features.find((x) => x.properties.id === p.selectedLine);
      for (const part of f?.geometry.coordinates ?? []) for (const c of part) b.extend(c as [number, number]);
      if (!b.isEmpty()) return fit(b, 40, 15);
    }
    const at = p.followMe
      ? null
      : p.selectedStop
      ? p.stops?.features.find((s) => s.properties.code === p.selectedStop)?.geometry.coordinates
      : p.selectedPoi
        ? p.pois?.features.find((x) => x.properties.key === p.selectedPoi)?.geometry.coordinates
        : null;
    // Same zoom as opening it (the stop or place effects above): this move replaces theirs.
    if (at) {
      map.easeTo({ center: at as [number, number], zoom: Math.max(map.getZoom(), p.selectedStop ? STOP_ZOOM : 15), padding, duration: DUR.sheet });
      return;
    }
    // Still: the place now at the new visible centre becomes the centre, so nothing moves. After
    // a move under way (a line being framed, "Me localiser"), never cutting it short.
    const still = () => {
      const old = map.getPadding();
      if (old.bottom === padding.bottom && old.left === padding.left) return;
      const centre = map.unproject([(padding.left + el.clientWidth - padding.right) / 2, (padding.top + el.clientHeight - padding.bottom) / 2]);
      map.jumpTo({ center: centre, padding });
    };
    if (!map.isMoving()) return still();
    map.once("moveend", still);
    return () => {
      map.off("moveend", still);
    };
  }, [ready, frameKey]); // eslint-disable-line react-hooks/exhaustive-deps -- reacts to the sheet settling only

  if (failed) {
    return (
      <div className="map-fallback" role="status">
        <p>{props.unavailableText}</p>
      </div>
    );
  }
  // MapLibre sets `position: relative` on its container, which would override our
  // absolute positioning and collapse the map to 0 px. So we position a wrapper,
  // and give MapLibre an inner box that fills it.
  return (
    <div className="map-canvas">
      {/* Fades in once the lines are on: before, the plain land colour. */}
      <div ref={container} className="map-gl" data-ready={ready || undefined} />
    </div>
  );
}
