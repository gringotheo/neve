import { describe, expect, it } from "vitest";
import { badgeText, lineBadgeGeometry } from "./lineBadge";
import { kindAndName } from "./lineLinks";

// Expected values = the deployed pass.mobilites-m.fr formula at its default size.
describe("lineBadgeGeometry (official M logo sizes)", () => {
  it("draws 1 and 2 characters at the same size in a 40px badge", () => {
    expect(lineBadgeGeometry("A", "circle").fontSize).toBeCloseTo(24.64, 2);
    expect(lineBadgeGeometry("C3", "circle").fontSize).toBeCloseTo(24.64, 2);
  });

  it("shrinks text for 3 and 4 characters", () => {
    expect(lineBadgeGeometry("C10", "circle").fontSize).toBeCloseTo(16.43, 2);
    expect(lineBadgeGeometry("GRES", "rounded").fontSize).toBeCloseTo(12.32, 2);
  });

  it("makes rectangles 1.5x wider, so 3 characters keep the full size", () => {
    const g = lineBadgeGeometry("T40", "rectangle");
    expect(g.width).toBe(60);
    expect(g.height).toBe(40);
    expect(g.fontSize).toBeCloseTo(24.64, 2);
  });

  it("uses the official corner radii", () => {
    expect(lineBadgeGeometry("A", "circle").radius).toBe(20);
    expect(lineBadgeGeometry("16", "rounded").radius).toBe(8);
    expect(lineBadgeGeometry("T40", "rectangle").radius).toBe(8);
    expect(lineBadgeGeometry("X", "square").radius).toBe(0);
  });

  it("scales everything with the height", () => {
    const g = lineBadgeGeometry("A", "rounded", 24);
    expect(g.width).toBe(24);
    expect(g.radius).toBeCloseTo(4.8, 5);
    expect(g.fontSize).toBeCloseTo(0.616 * 24, 5);
  });

  it("never divides by zero on an empty name", () => {
    expect(Number.isFinite(lineBadgeGeometry("", "circle").fontSize)).toBe(true);
  });
});

describe("badgeText", () => {
  it("shows TER for SNCF lines, like the official app", () => {
    expect(badgeText("C1", "SNC")).toBe("TER");
    expect(badgeText("C1", "SNC", "SNC", "RAIL")).toBe("TER");
    // SNCF coaches keep their number: four "TER" at one stop could not be told apart.
    expect(badgeText("E01", "SNC", "SNC", "BUS")).toBe("E01");
    expect(badgeText("C1", "SEM")).toBe("C1");
  });
});

describe("kindAndName", () => {
  it("joins the kind and the logo, once when they say the same", () => {
    expect(kindAndName("Tram", "B")).toBe("Tram B");
    expect(kindAndName("TER", "TER")).toBe("TER");
  });
});
