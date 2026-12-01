import { describe, expect, it } from "vitest";
import { buildLinesGeoJSON, buildStopsGeoJSON, codeToRouteId } from "./networkGeo";
import { CLUSTERS, LINE_SHAPES, ROUTES } from "../test/fixtures";

describe("buildLinesGeoJSON", () => {
  const fc = buildLinesGeoJSON(LINE_SHAPES, ROUTES);

  it("keeps only shapes that match a known line and have geometry", () => {
    expect(fc.features.map((f) => f.properties.id)).toEqual(["SEM:A", "SEM:16"]);
  });

  it("carries the official colour and the map group", () => {
    const tram = fc.features[0].properties;
    expect(tram).toEqual({ id: "SEM:A", name: "A", color: "#3376B8", group: "tram" });
    expect(fc.features[1].properties.group).toBe("bus");
  });

  it("decodes every part of a line", () => {
    expect(fc.features[1].geometry.coordinates).toHaveLength(2);
    expect(fc.features[0].geometry.coordinates[0][0][0]).toBeCloseTo(5.67225, 5);
  });

  it("maps shape codes to route ids", () => {
    expect(codeToRouteId("SEM_A")).toBe("SEM:A");
    expect(codeToRouteId("C38_T40")).toBe("C38:T40");
  });
});

describe("buildStopsGeoJSON", () => {
  it("makes one point per visible stop, in [lon, lat] order", () => {
    const fc = buildStopsGeoJSON(CLUSTERS);
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].geometry.coordinates).toEqual([5.7252, 45.1891]);
    expect(fc.features[0].properties).toEqual({ code: "SEM:GENVH", name: "Victor Hugo", city: "Grenoble" });
  });
});
