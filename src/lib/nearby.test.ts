import { describe, expect, it } from "vitest";
import type { Cluster } from "../api/types";
import { distanceM, formatDistance, isDataLessStop, isNearLine, nearestStops, pickNearby } from "./nearby";

const stop = (code: string, lat: number, lon: number, visible = true): Cluster => ({
  id: code,
  code,
  city: "Grenoble",
  name: code,
  lat,
  lon,
  visible,
});

describe("distanceM", () => {
  it("measures Victor Hugo → Chavant (~600 m on a map)", () => {
    const d = distanceM({ lat: 45.1891, lon: 5.7252 }, { lat: 45.1868, lon: 5.7322 });
    expect(d).toBeGreaterThan(550);
    expect(d).toBeLessThan(650);
  });
  it("is 0 for the same point", () => {
    expect(distanceM({ lat: 45.19, lon: 5.72 }, { lat: 45.19, lon: 5.72 })).toBe(0);
  });
});

describe("nearestStops", () => {
  const here = { lat: 45.19, lon: 5.72 };
  const stops = [
    stop("far", 45.2, 5.72), // ~1.1 km
    stop("b", 45.192, 5.72), // ~220 m
    stop("a", 45.1905, 5.72), // ~55 m
    stop("hidden", 45.19, 5.7201, false),
    stop("c", 45.193, 5.72), // ~330 m
    stop("d", 45.194, 5.72), // ~440 m
  ];

  it("lists the 3 nearest visible stops, closest first", () => {
    expect(nearestStops(stops, here).map((n) => n.stop.code)).toEqual(["a", "b", "c"]);
  });
  it("leaves out stops beyond 1 km", () => {
    expect(nearestStops(stops, here, 10).map((n) => n.stop.code)).not.toContain("far");
  });
  it("returns nothing when no stop is close", () => {
    expect(nearestStops(stops, { lat: 45.76, lon: 4.84 })).toEqual([]);
  });
});

describe("formatDistance", () => {
  it("rounds metres to 10 m, never 0", () => {
    expect(formatDistance(83, "fr")).toBe("80 m");
    expect(formatDistance(2, "fr")).toBe("10 m");
    expect(formatDistance(994, "fr")).toBe("990 m");
  });
  it("switches to km with the locale's decimal sign", () => {
    expect(formatDistance(1240, "fr")).toBe("1,2 km");
    expect(formatDistance(1240, "en")).toBe("1.2 km");
    expect(formatDistance(1000, "fr")).toBe("1 km");
  });
});


describe("data-less stops (SNCF RE coaches, no times in M)", () => {
  const coach = (n: string) => ({ id: `SNC:${n}`, mode: "BUS" as const, shortName: n });
  const tram = { id: "SEM:A", mode: "TRAM" as const, shortName: "A" };
  const train = { id: "SNC:C1", mode: "RAIL" as const, shortName: "C1" };

  it("is a stop served only by E-numbered SNCF coaches", () => {
    expect(isDataLessStop([coach("E01"), coach("E02"), coach("E08"), coach("E09")])).toBe(true);
  });
  it("keeps stops with any other line, P64, trains, or no known lines", () => {
    expect(isDataLessStop([coach("E01"), tram])).toBe(false);
    expect(isDataLessStop([coach("P64")])).toBe(false);
    expect(isDataLessStop([train])).toBe(false);
    expect(isDataLessStop([])).toBe(false);
  });

  const c = (code: string) => ({ stop: { code } });
  it("picks the 3 nearest, skipping data-less stops", () => {
    const routes = new Map([
      ["a", [tram]],
      ["b", [coach("E01")]],
      ["c", []],
      ["d", [train]],
      ["e", [tram]],
    ]);
    expect(pickNearby([c("a"), c("b"), c("c"), c("d"), c("e")], routes).map((x) => x.stop.code)).toEqual(["a", "c", "d"]);
  });
  it("waits at the first stop whose lines are loading, so cards never jump", () => {
    const routes = new Map([["a", [tram]], ["b", undefined], ["c", [tram]]]);
    expect(pickNearby([c("a"), c("b"), c("c")], routes).map((x) => x.stop.code)).toEqual(["a"]);
  });
});

describe("isNearLine", () => {
  // A straight east-west line 2.4 km long through Grenoble (lon 5.70 → 5.73, lat 45.19).
  const line = [[[5.7, 45.19], [5.73, 45.19]]];
  it("is near when the user is beside the middle of a long straight piece", () => {
    expect(isNearLine(line, { lat: 45.195, lon: 5.715 }, 1000)).toBe(true); // ~560 m north of the middle
  });
  it("is far beyond the distance", () => {
    expect(isNearLine(line, { lat: 45.21, lon: 5.715 }, 1000)).toBe(false); // ~2.2 km north
    expect(isNearLine(line, { lat: 45.19, lon: 5.76 }, 1000)).toBe(false); // ~2.4 km past the end
  });
});
