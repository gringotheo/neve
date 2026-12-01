import { describe, expect, it } from "vitest";
import { gbfsTime, parseCitiz, parseVoi, withCamVideos } from "./sharedMobility";
import { buildPoiGeoJSON, citizFree, parsePois, type CamPoi } from "./poi";
import {
  CAM_POINTS,
  CAM_VIDEOS,
  CITIZ_PLANS,
  CITIZ_STATIONS,
  CITIZ_TYPES,
  CITIZ_UPDATED,
  CITIZ_VEHICLES,
  VOI_PLANS,
  VOI_VEHICLES,
} from "../test/fixtures";

const citiz = () => parseCitiz(CITIZ_STATIONS, CITIZ_VEHICLES, CITIZ_TYPES, CITIZ_PLANS, CITIZ_UPDATED);

describe("Citiz (M's GBFS feed)", () => {
  it("a station with its cars: free first, then booked, then out of service; town from the address", () => {
    const randon = citiz().find((s) => s.id === "727")!;
    expect(randon).toMatchObject({ name: "Randon", city: "Grenoble", address: "23 Rue Ravier Piquet, 38000 Grenoble", capacity: 4 });
    expect(randon.cars.map((c) => [c.model, c.state])).toEqual([
      ["Renault Clio Hybride", "free"],
      ["Smart ForFour", "booked"],
      ["Dacia Sandero", "off"],
      ["Toyota Yaris", "off"],
    ]);
    // Counted from the cars (fresh), not from the station's counter (often from 2024).
    expect(citizFree(randon)).toBe(1);
    expect(randon.cars[0]).toMatchObject({ propulsion: "hybrid", fuel: 0.28 });
    expect(randon.at).toBe(Date.parse(CITIZ_UPDATED));
  });

  it("price: the cheapest car's first band (Smart: 1.25 € / 15 min + 0.44 € / km), read from the bands, not the text", () => {
    expect(citiz().find((s) => s.id === "727")!.price).toEqual({ perStep: 1.25, minutes: 15, perKm: 0.44 });
  });

  it("fuel 0 % means unknown: hidden; the 300 km range placeholder is never kept", () => {
    const [v] = CITIZ_VEHICLES;
    const [s] = parseCitiz(CITIZ_STATIONS.slice(0, 1), [{ ...v, current_fuel_percent: 0 }], CITIZ_TYPES, CITIZ_PLANS, CITIZ_UPDATED);
    expect(s.cars[0].fuel).toBeNull();
    expect(JSON.stringify(s)).not.toContain("300000");
  });

  it("a station M sends without an address: name as sent (double spaces cleaned), no town, no car, no price", () => {
    const s = citiz().find((x) => x.id === "722")!;
    expect(s.name).toBe("Albert 1er de Belgique /!\\ station déportée au parking P+R Vallier Catane - NIVEAU 6");
    expect(s.city).toBeUndefined();
    expect(s.cars).toEqual([]);
    expect(s.price).toBeNull();
  });

  it("its pin shows the number of free cars, even 0", () => {
    const pins = buildPoiGeoJSON(citiz(), undefined, 0).features.map((f) => [f.properties.key, f.properties.icon, f.properties.label]);
    expect(pins).toEqual([
      ["citiz:727", "citiz", "1"],
      ["citiz:722", "citiz", "0"],
    ]);
  });
});

describe("Voi (M's GBFS feed)", () => {
  it("only vehicles you can hire now: the booked and the broken ones are left out", () => {
    const list = parseVoi(VOI_VEHICLES, VOI_PLANS);
    expect(list.map((v) => v.vehicle)).toEqual(["scooter", "bike"]);
    expect(list[0]).toMatchObject({ rangeKm: 41, unlock: 0.49, perMinute: 0.25, name: "" });
    expect(list[0].appUrl).toMatch(/^https:\/\//);
  });

  it("a bike gets the bike pin, a scooter the scooter one", () => {
    const icons = buildPoiGeoJSON(parseVoi(VOI_VEHICLES, VOI_PLANS), undefined, 0).features.map((f) => f.properties.icon);
    expect(icons).toEqual(["voi", "voiBike"]);
  });

  it("without Voi's prices the vehicle still shows, without prices", () => {
    expect(parseVoi(VOI_VEHICLES, [])[0]).toMatchObject({ unlock: null, perMinute: null, rangeKm: 41 });
  });
});

describe("webcams", () => {
  const cams = parsePois("cam", CAM_POINTS) as CamPoi[];

  it("places and names as M sends them", () => {
    expect(cams.map((c) => [c.id, c.name, c.city])).toEqual([
      ["Rondeau_S", "Le Rondeau - Direction Sisteron", "Échirolles"],
      ["Vizille", "Vizille - Direction Grenoble", "Vizille"],
    ]);
  });

  it("each gets its video of the moment, as a full address on M's API; one without says so (null)", () => {
    const [rondeau, vizille] = withCamVideos(cams, CAM_VIDEOS);
    expect(rondeau.video).toEqual({ url: "https://data.mobilites-m.fr/api/cam/video?name=Rondeau_S.mp4", at: 1795107270_000 });
    expect(vizille.video).toBeNull();
  });
});

describe("gbfsTime", () => {
  it("reads Citiz's ISO dates and Voi's seconds", () => {
    expect(gbfsTime("2026-11-19T17:54:22+01:00")).toBe(Date.parse("2026-11-19T16:54:22Z"));
    expect(gbfsTime(1795104958)).toBe(1795104958000);
    expect(gbfsTime("nonsense")).toBeNull();
    expect(gbfsTime(undefined)).toBeNull();
  });
});
