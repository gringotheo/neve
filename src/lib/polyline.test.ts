import { describe, expect, it } from "vitest";
import { decodePolyline } from "./polyline";

describe("decodePolyline", () => {
  it("decodes Google's reference example into [lon, lat] pairs", () => {
    // https://developers.google.com/maps/documentation/utilities/polylinealgorithm
    const points = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(points).toHaveLength(3);
    expect(points[0][0]).toBeCloseTo(-120.2, 5);
    expect(points[0][1]).toBeCloseTo(38.5, 5);
    expect(points[1][0]).toBeCloseTo(-120.95, 5);
    expect(points[1][1]).toBeCloseTo(40.7, 5);
    expect(points[2][0]).toBeCloseTo(-126.453, 5);
    expect(points[2][1]).toBeCloseTo(43.252, 5);
  });

  it("decodes the start of tram A from the M API (Fontaine, La Poya)", () => {
    const [first] = decodePolyline("}pzrGqzra@d@o@");
    expect(first[0]).toBeCloseTo(5.67225, 5);
    expect(first[1]).toBeCloseTo(45.19711, 5);
  });

  it("returns nothing for an empty string", () => {
    expect(decodePolyline("")).toEqual([]);
  });
});
