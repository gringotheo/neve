import type { PinIcon } from "./poi";

/** A pin's picture, plus the road-traffic tile of the layer sheet (traffic has no pins). */
export type GlyphKey = PinIcon | "traffic";

/**
 * Pin look per layer: a rounded tile in the layer's
 * colour with a white glyph. Paths only (24×24), so the map and React (`<path>`)
 * draw the very same shapes. White on each colour passes 4.5:1.
 */
export interface GlyphPart {
  d: string;
  /** Filled, or stroked at this width. */
  stroke?: number;
  /** Moved then scaled: [x, y, scale] (a smaller bike under a roof or an awning). */
  at?: [number, number, number];
}

/** The bike with its rider, same path as `BikeIcon` (Itinéraire's bike button). */
const APP_BIKE =
  "M15.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM5 12c-2.8 0-5 2.2-5 5s2.2 5 5 5 5-2.2 5-5-2.2-5-5-5zm0 8.5c-1.9 0-3.5-1.6-3.5-3.5s1.6-3.5 3.5-3.5 3.5 1.6 3.5 3.5-1.6 3.5-3.5 3.5zm5.8-10 2.4-2.4.8.8c1.3 1.3 3 2.1 5.1 2.1V9c-1.5 0-2.7-.6-3.6-1.5l-1.9-1.9c-.5-.4-1-.6-1.6-.6s-1.1.2-1.4.6L7.8 8.4c-.4.4-.6.9-.6 1.4 0 .6.2 1.1.6 1.4L11 14v5h2v-6.2l-2.2-2.3zM19 12c-2.8 0-5 2.2-5 5s2.2 5 5 5 5-2.2 5-5-2.2-5-5-5zm0 8.5c-1.9 0-3.5-1.6-3.5-3.5s1.6-3.5 3.5-3.5 3.5 1.6 3.5 3.5-1.6 3.5-3.5 3.5z";

export const POI_GLYPHS: Record<GlyphKey, GlyphPart[]> = {
  parking: [{ d: "M9 18V6h4.2a3.6 3.6 0 0 1 0 7.2H9", stroke: 2.6 }],
  ev: [{ d: "M13.5 3 6 13.5h5L10 21l8-10.5h-5z" }],
  // a bike under a roof (locker), a bike
  // under a shop awning (agency). Bikes to redo with the app's BikeIcon.
  // Picked on the icon page, built on the app's own bike (`BikeIcon`):
  // a bike under a roof (lockers), a bike with a € (rental agencies).
  bikeLocker: [{ d: "M2 8.5 12 3l10 5.5", stroke: 2.2 }, { d: APP_BIKE, at: [3.4, 7.6, 0.68] }],
  bikeAgency: [
    { d: APP_BIKE, at: [4, 4, 0.8] },
    { d: "M7.8 2.4a2.9 2.9 0 1 0 0 4.8M1.6 4h4.2M1.6 5.6h4.2", stroke: 1.4 },
  ],
  // Picked on the icon page: two people.
  carpool: [
    { d: "M5 7a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M13.8 7a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0" },
    { d: "M3.5 19c0-3.6 1.8-6 4.1-6s4.1 2.4 4.1 6zM12.3 19c0-3.6 1.8-6 4.1-6s4.1 2.4 4.1 6z" },
  ],
  agency: [
    { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0", stroke: 2 },
    { d: "M12 11v5.5", stroke: 2.4 },
    { d: "M10.6 7.8a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0" },
  ],
  // A car (Citiz car-sharing), a scooter / the app's bike (Voi),
  // a video camera (webcams), a road (traffic, layer sheet only).
  citiz: [
    { d: "M5 15.5V12l1.8-4.2A2 2 0 0 1 8.6 6.5h6.8a2 2 0 0 1 1.8 1.3L19 12v3.5", stroke: 2 },
    { d: "M4 12.5h16v4H4zM6.4 18a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M14.4 18a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0" },
  ],
  voi: [
    { d: "M15 5h3l-2 10M6 17h10", stroke: 2.2 },
    { d: "M3.7 17.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0M14.7 17.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0" },
  ],
  voiBike: [{ d: APP_BIKE, at: [2.4, 2.4, 0.8] }],
  cam: [{ d: "M3 9a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM16 11l5-3v8l-5-3z" }],
  traffic: [{ d: "M8 3 5 21M16 3l3 18M12 4v3M12 10.5v3M12 17v3", stroke: 2 }],
};

export const POI_COLORS: Record<GlyphKey, string> = {
  parking: "#2463a8",
  ev: "#6b4fb3",
  bikeLocker: "#1f7573",
  bikeAgency: "#155e5c",
  carpool: "#4b5d63",
  agency: "#16323a",
  // White on each passes 4.5:1 (Voi's coral darkened from the canvas #d9434f, 4.4:1).
  citiz: "#b4532a",
  voi: "#c93a46",
  voiBike: "#c93a46",
  cam: "#5b6b8c",
  traffic: "#3d4f57",
};
