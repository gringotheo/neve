import { describe, expect, it } from "vitest";
import { isMapPath } from "./mapPaths";

describe("isMapPath", () => {
  it("is the map tab, the Horaires list and a line opened from it", () => {
    expect(isMapPath("/")).toBe(true);
    expect(isMapPath("/horaires")).toBe(true);
    expect(isMapPath("/horaires/SEM%3AA")).toBe(true);
  });
  it("is not the other tabs", () => {
    expect(isMapPath("/reglages")).toBe(false);
    expect(isMapPath("/horaires/SEM%3AA/x")).toBe(false);
  });
});
