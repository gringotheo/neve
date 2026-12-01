import { describe, expect, it } from "vitest";
import type { StyleSpecification } from "maplibre-gl";
import { PALETTES, basePaintFor, tintStyle } from "./mapStyle";

// A cut-down copy of OpenFreeMap "positron" with its real layer ids.
const BASE = {
  version: 8,
  sources: {
    openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    ne2_shaded: { type: "raster", url: "https://example.org/ne2" },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "rgb(242,243,240)" } },
    { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": "grey" } },
    { id: "highway_major_casing", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": "grey", "line-width": 2 } },
    { id: "highway_major_inner", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": "#fff" } },
    { id: "railway_dashline", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": "#fafafa" } },
    { id: "highway-shield-non-us", type: "symbol", source: "openmaptiles", "source-layer": "transportation" },
    { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place", paint: { "text-color": "#000" } },
  ],
} as unknown as StyleSpecification;

describe("tintStyle (Glacier base map)", () => {
  for (const theme of ["light", "dark"] as const) {
    const p = PALETTES[theme];
    const tinted = tintStyle(BASE, p);
    const layer = (id: string) => tinted.layers.find((l) => l.id === id)! as { paint?: Record<string, unknown>; layout?: Record<string, unknown> };

    it(`recolours land, water, roads and labels (${theme})`, () => {
      expect(layer("background").paint!["background-color"]).toBe(p.land);
      expect(layer("water").paint!["fill-color"]).toBe(p.water);
      expect(layer("highway_major_casing").paint!["line-color"]).toBe(p.roadCasing);
      expect(layer("highway_major_inner").paint!["line-color"]).toBe(p.road);
      expect(layer("railway_dashline").paint!["line-color"]).toBe(p.railDash);
      expect(layer("label_city").paint!["text-color"]).toBe(p.labelPlace);
    });

    it(`keeps non-colour paint values (${theme})`, () => {
      expect(layer("highway_major_casing").paint!["line-width"]).toBe(2);
    });

    it(`hides road shields and drops the unused relief source (${theme})`, () => {
      expect(layer("highway-shield-non-us").layout!.visibility).toBe("none");
      expect(tinted.sources.ne2_shaded).toBeUndefined();
    });
  }

  it("does not modify the original style", () => {
    tintStyle(BASE, PALETTES.dark);
    expect((BASE.layers[0] as unknown as { paint: Record<string, string> }).paint["background-color"]).toBe(
      "rgb(242,243,240)"
    );
    expect(BASE.sources.ne2_shaded).toBeDefined();
  });

  it("leaves unknown layer types alone", () => {
    expect(basePaintFor({ id: "hillshade", type: "hillshade" }, PALETTES.light)).toBeNull();
  });
});
