import { describe, expect, it } from "vitest";
import { PLAN, ROUTES, TRAM_B } from "../test/fixtures";
import { clockAt, orderTrips, routesByGtfs, summarise, trimWalksAtStops, tripGeoJSON, type TripLeg } from "./trips";

const byGtfs = routesByGtfs([...ROUTES, TRAM_B]);
const [walk, tram] = PLAN.map((it) => summarise(it, byGtfs));

describe("summarise (M's planner → a card)", () => {
  it("finds our tram B from the planner's GTFS id SEM:92", () => {
    const ride = tram.legs.find((l) => l.kind === "ride");
    expect(ride).toMatchObject({ kind: "ride", shortName: "B", color: "479A45" });
    expect(ride?.kind === "ride" && ride.route?.id).toBe("SEM:B");
  });
  it("gives walking minutes (never 0) and the trip's duration", () => {
    expect(tram.legs.map((l) => (l.kind === "ride" ? l.shortName : `${l.kind} ${l.minutes}`))).toEqual(["walk 2", "B", "walk 3"]);
    expect(tram.minutes).toBe(22);
    expect(walk).toMatchObject({ walkOnly: true, minutes: 55 });
    expect(Math.round(walk.walkMeters)).toBe(4229);
  });
  it("keeps the line M names when we don't list it", () => {
    const t = summarise(PLAN[1], routesByGtfs([]));
    expect(t.legs.find((l) => l.kind === "ride")).toMatchObject({ route: null, shortName: "B" });
  });
});

describe("orderTrips", () => {
  it("puts walking last when transit is faster (M put it first)", () => {
    expect(orderTrips([walk, tram]).map((t) => t.minutes)).toEqual([22, 55]);
  });
  it("puts walking first when it's the fastest", () => {
    const shortWalk = { ...walk, minutes: 9 };
    expect(orderTrips([tram, shortWalk])[0].walkOnly).toBe(true);
  });
  it("lists the same trip once", () => {
    expect(orderTrips([tram, tram])).toHaveLength(1);
  });
  it("keeps at most 4 trips with lines, plus walking (I4)", () => {
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...tram, key: `t${n}`, minutes: 20 + n }));
    const out = orderTrips([...many, walk]);
    expect(out.map((t) => t.minutes)).toEqual([21, 22, 23, 24, 55]);
  });
});

describe("trimWalksAtStops", () => {
  const ride = tram.legs[1];
  it("drops the walk to the platform when the trip starts or ends at the stop picked", () => {
    const out = trimWalksAtStops(tram, "Victor Hugo", "Université - Bibliothèques");
    expect(out.legs.map((l) => l.kind)).toEqual(["ride"]);
    expect(out.start).toBe(ride.start);
    expect(out.end).toBe(ride.end);
    expect(out.minutes).toBe(17);
  });
  it("keeps the walk when the line leaves from another stop, or when a place was picked", () => {
    expect(trimWalksAtStops(tram, "Chavant", null)).toBe(tram);
    expect(trimWalksAtStops(tram, null, null)).toBe(tram);
  });
});

describe("clockAt", () => {
  it("is Grenoble time", () => {
    expect(clockAt(Date.UTC(2026, 10, 17, 13, 31))).toBe("14:31"); // winter: UTC+1
    expect(clockAt(Date.UTC(2026, 6, 17, 13, 31))).toBe("15:31"); // summer: UTC+2
  });
});

describe("trip steps and drawing (part 3)", () => {
  it("names stops without M's town prefix, and the trip's ends as null", () => {
    const ride = tram.legs.find((l) => l.kind === "ride")!;
    expect(ride.from.name).toBe("Victor Hugo");
    expect(ride.to.name).toBe("Université – Bibliothèques");
    expect(tram.legs[0].from.name).toBeNull(); // "Origin"
  });
  it("decodes each leg's path for the map", () => {
    expect(tram.legs.every((l) => l.path.length >= 2)).toBe(true);
    const [lon, lat] = tram.legs[1].path[0];
    expect(lon).toBeCloseTo(5.725, 2);
    expect(lat).toBeCloseTo(45.19, 2);
  });
  it("draws walks, the ride in its colour, its two stops, the start and the end", () => {
    const fc = tripGeoJSON(tram);
    const kinds = fc.features.map((f) => f.properties?.kind);
    expect(kinds.filter((k) => k === "walk")).toHaveLength(2);
    expect(fc.features.find((f) => f.properties?.kind === "ride")?.properties?.color).toBe("#479A45");
    expect(kinds.filter((k) => k === "stop")).toHaveLength(2);
    expect(kinds).toContain("start");
    expect(kinds).toContain("end");
  });
});

describe("bike (part 4)", () => {
  // M's planner with mode=BICYCLE answers one leg "BICYCLE" (checked live: 19 min, Victor Hugo → campus).
  const ride = { ...PLAN[0], legs: PLAN[0].legs.map((l) => ({ ...l, mode: "BICYCLE", duration: 1140, distance: 4100 })), duration: 1140 };
  const bike = summarise(ride, byGtfs);
  it("is a bike-only trip with its distance", () => {
    expect(bike).toMatchObject({ bikeOnly: true, walkOnly: false, minutes: 19 });
    expect(bike.legs[0]).toMatchObject({ kind: "bike", minutes: 19, meters: 4100 });
    expect(Math.round(bike.bikeMeters)).toBe(4100);
  });
  it("is drawn as a bike line", () => {
    expect(tripGeoJSON(bike).features[0].properties?.kind).toBe("bike");
  });
});

describe("ride stops passed (follow mode)", () => {
  it("keeps where each stop passed is and its time, when M sends them", () => {
    const it0 = structuredClone(PLAN[1]);
    const tram = it0.legs[1];
    tram.intermediateStops = tram.intermediateStops!.map((s, i) => ({ ...s, lat: 45.19 + i / 1000, lon: 5.73, departure: tram.startTime + i * 60_000 }));
    const ride = summarise(it0, routesByGtfs([...ROUTES, TRAM_B])).legs[1] as Extract<TripLeg, { kind: "ride" }>;
    expect(ride.viaStops).toHaveLength(ride.via.length);
    expect(ride.viaStops![1]).toMatchObject({ name: "Sainte-Claire – Les Halles", town: "Grenoble", at: tram.startTime + 60_000 });
    expect(ride.viaStops![1].lat).toBeCloseTo(45.191, 6);
  });
  it("leaves them out when M sends names only", () => {
    const ride = summarise(PLAN[1], routesByGtfs([...ROUTES, TRAM_B])).legs[1] as Extract<TripLeg, { kind: "ride" }>;
    expect(ride.viaStops).toBeUndefined();
  });
});
