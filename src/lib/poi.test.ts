import { describe, expect, it } from "vitest";
import type { PointFeature } from "../api/types";
import { AGENCIES, BIKE_AGENCIES, BIKE_LOCKERS, CARPOOLS, IRVE, PARKINGS, parkingLive } from "../test/fixtures";
import { buildPoiGeoJSON, parkingFree, parsePoiKey, parsePois, type ParkingPoi } from "./poi";

describe("parsePois", () => {
  it("reads car parks as sent, position from the geometry", () => {
    const [allevard, hoche, chavant] = parsePois("parking", PARKINGS) as ParkingPoi[];
    expect(hoche).toMatchObject({
      kind: "parking",
      id: "38185-P-003",
      name: "Hoche - Centre", // all capitals → normal case (Q1 B)
      lon: 5.726327,
      lat: 45.185748,
      places: 660,
      prPlaces: 0,
      free: false,
      covered: true,
      price1h: 2,
      price24h: 21.8,
    });
    expect(allevard).toMatchObject({ free: true, covered: false });
    expect(chavant.prPlaces).toBe(0); // no nb_pr at all in M's answer
  });

  it("sums up an EV station's plugs", () => {
    expect(parsePois("ev", IRVE)[0]).toMatchObject({
      kind: "ev",
      name: "COGNIN LES GORGES - Place de L'Eglise", // mixed case: as sent
      city: "Cognin-les-Gorges",
      plugs: 2,
      maxKw: 22,
      plugTypes: ["type2", "ef"],
      operator: "eborn",
      hours: "24/7",
    });
  });

  it("reads bike lockers, bike agencies, car-pool points and M agencies", () => {
    expect(parsePois("bikeLocker", BIKE_LOCKERS)[0]).toMatchObject({ name: "Catane P+R", city: "Grenoble", places: 40, lockerType: "Consigne collective" });
    expect(parsePois("bikeAgency", BIKE_AGENCIES)[0]).toMatchObject({ name: "Mvélo+ Campus", city: "Saint-Martin-d'Hères" });
    expect(parsePois("carpool", CARPOOLS)[0]).toMatchObject({ name: "La Croix Rolland 2", address: undefined, places: 1 });
    const agency = parsePois("agency", AGENCIES)[0];
    expect(agency).toMatchObject({ phone: "0438703870" });
    expect(agency.kind === "agency" && agency.hours).toEqual([
      "8:00-18:30", "8:00-18:30", "8:00-18:30", "8:00-18:30", "8:00-18:30", "9:00-17:00", "Fermée",
    ]);
  });

  it("skips points without a position or a name, and cleans double spaces only", () => {
    const raw: PointFeature<unknown>[] = [
      { ...BIKE_AGENCIES[0], geometry: undefined },
      { ...BIKE_AGENCIES[0], properties: { ...BIKE_AGENCIES[0].properties, LIBELLE: "  " } },
      { ...BIKE_AGENCIES[0], properties: { ...BIKE_AGENCIES[0].properties, LIBELLE: "Mvélo+  Gare" } },
    ];
    expect(parsePois("bikeAgency", raw).map((p) => p.name)).toEqual(["Mvélo+ Gare"]);
  });
});

describe("parkingFree", () => {
  const now = Date.UTC(2026, 10, 18, 12);
  const live = parkingLive(now);
  it("gives the free places and when M measured them", () => {
    expect(parkingFree(live["38185-P-003"], now)).toEqual({ free: 389, at: now - 30 * 60_000 });
  });
  it("is null when M sends no number, or it's over an hour old", () => {
    expect(parkingFree(live["38006-P-001"], now)).toBeNull();
    expect(parkingFree(live["38185-P-009"], now)).toBeNull();
    expect(parkingFree(undefined, now)).toBeNull();
  });
});

describe("pins", () => {
  const now = Date.UTC(2026, 10, 18, 12);
  it("put live free places on a car park's pin only when M sends a fresh count", () => {
    const pois = [...parsePois("parking", PARKINGS), ...parsePois("ev", IRVE)];
    const fc = buildPoiGeoJSON(pois, parkingLive(now), now);
    expect(fc.features.map((f) => [f.properties.key, f.properties.label])).toEqual([
      ["parking:38006-P-001", ""], // no live data
      ["parking:38185-P-003", "389"],
      ["parking:38185-P-009", ""], // two hours old
      ["ev:FREBNPBEPXE", ""],
    ]);
    expect(fc.features[1].geometry.coordinates).toEqual([5.726327, 45.185748]);
  });
  it("read a ?lieu= key back, ids with colons included", () => {
    expect(parsePoiKey("parking:38185-P-003")).toEqual({ kind: "parking", id: "38185-P-003" });
    expect(parsePoiKey("ev:a:b")).toEqual({ kind: "ev", id: "a:b" });
    expect(parsePoiKey("bogus:1")).toBeNull();
    expect(parsePoiKey("parking:")).toBeNull();
    expect(parsePoiKey(null)).toBeNull();
  });
});
