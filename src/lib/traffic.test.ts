import { describe, expect, it } from "vitest";
import { buildTrafficGeoJSON, trafficLevel } from "./traffic";
import { TRAFFIC_LEVELS, TRAFFIC_SHAPES } from "../test/fixtures";

describe("road traffic (real answers)", () => {
  const fc = buildTrafficGeoJSON(TRAFFIC_SHAPES, TRAFFIC_LEVELS);

  it("draws only measured sections M shows publicly: no level 0, no visible_internet 0", () => {
    // N1_ARTE041101 is measured 0 (not drawn); N1_501 is kept off M's site (visible_internet 0).
    expect(fc.features.map((f) => f.properties)).toEqual([
      { id: "N1_CLE_02", level: 1, detail: 1 },
      { id: "N0_DDE_006", level: 2, detail: 0 },
    ]);
  });

  it("worst on top (drawn last), shapes decoded to [lon, lat] around Grenoble", () => {
    const [lon, lat] = fc.features[0].geometry.coordinates[0];
    expect(lon).toBeGreaterThan(5.5);
    expect(lon).toBeLessThan(6);
    expect(lat).toBeGreaterThan(45);
    expect(lat).toBeLessThan(45.4);
  });

  it("without live levels yet, nothing is drawn (never an invented level)", () => {
    expect(buildTrafficGeoJSON(TRAFFIC_SHAPES, undefined).features).toEqual([]);
  });

  it("a section's level is its last measure", () => {
    expect(trafficLevel({ x: [{ time: 1, nsv_id: 3 }, { time: 2, nsv_id: 1 }] }, "x")).toBe(1);
    expect(trafficLevel({ x: [{ time: 1, nsv_id: 7 }] }, "x")).toBeNull();
    expect(trafficLevel(TRAFFIC_LEVELS, "unknown")).toBeNull();
  });
});
