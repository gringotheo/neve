import { describe, expect, it } from "vitest";
import { compareRoutes, groupOf, MAP_GROUPS, shapeFor, shapeRulesFromConfig } from "./lineGroups";
import { badgeText } from "./lineBadge";
import { ROUTES, ROUTE_TYPES } from "../test/fixtures";

const byShort = (s: string) => ROUTES.find((r) => r.shortName === s)!;

describe("groupOf (what the map shows by default)", () => {
  it("puts each line type in its map group", () => {
    expect(groupOf({ type: "TRAM" })).toBe("tram");
    expect(groupOf({ type: "CHRONO" })).toBe("chrono");
    expect(groupOf({ type: "CHRONO_PERI" })).toBe("chrono");
    expect(groupOf({ type: "PROXIMO" })).toBe("bus");
    expect(groupOf({ type: "FLEXO" })).toBe("bus");
    expect(groupOf({ type: "C38_AUTRE" })).toBe("coach");
    expect(groupOf({ type: "MCO" })).toBe("coach");
    expect(groupOf({ type: "SCOL" })).toBe("school");
    expect(groupOf({ type: "SNC" })).toBe("other");
  });
});

describe("badge shapes from M's routestypes config", () => {
  const rules = shapeRulesFromConfig(ROUTE_TYPES);

  it("follows the official shape per line type", () => {
    expect(shapeFor(byShort("A"), rules)).toBe("circle");
    expect(shapeFor(byShort("C3"), rules)).toBe("circle");
    expect(shapeFor(byShort("16"), rules)).toBe("rounded");
    expect(shapeFor(byShort("T40"), rules)).toBe("rectangle");
  });

  it("falls back to rounded when the config names no shape (SNCF, school)", () => {
    expect(shapeFor(byShort("C1"), rules)).toBe("rounded");
    expect(shapeFor(byShort("101"), rules)).toBe("rounded");
    expect(shapeFor(byShort("A"))).toBe("rounded"); // config not loaded yet
  });

  it("lets a per-line override win over the type", () => {
    const withOverride = shapeRulesFromConfig([{ type: "TRAM", logo_shape: "circle", logo_shapes: { "SEM:A": "square" } }]);
    expect(shapeFor(byShort("A"), withOverride)).toBe("square");
  });
});

describe("compareRoutes", () => {
  it("lists trams, then Chrono, then buses, then coaches", () => {
    const sorted = [byShort("T40"), byShort("16"), byShort("A"), byShort("C3")].sort(compareRoutes);
    expect(sorted.map((r) => r.shortName)).toEqual(["A", "C3", "16", "T40"]);
  });

  it("sorts numbers naturally (2 before 10)", () => {
    const two = { ...byShort("16"), id: "SEM:2", shortName: "2" };
    const ten = { ...byShort("16"), id: "SEM:10", shortName: "10" };
    expect([ten, two].sort(compareRoutes).map((r) => r.shortName)).toEqual(["2", "10"]);
  });
});

describe("badgeText", () => {
  it("shows the last letter for tram relief buses, like the official app", () => {
    expect(badgeText("NAVE", "SEM", "NAVETTE")).toBe("E");
  });
});

describe("the cable car", () => {
  it("is its own map group, on by default and at every zoom", () => {
    expect(groupOf({ type: "BUL" })).toBe("cable");
    expect(MAP_GROUPS.find((g) => g.group === "cable")).toMatchObject({ labelKey: "layers.cable", defaultOn: true, minZoom: 0 });
  });
});
