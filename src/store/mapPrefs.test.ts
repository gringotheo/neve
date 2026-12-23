import { describe, expect, it } from "vitest";
import { MAP_GROUP_DEFAULTS, POI_DEFAULTS, useMapPrefs } from "./mapPrefs";

describe("map preferences", () => {
  it("keeps saved choices, fills new groups and drops removed ones", async () => {
    // Saved by an older version: buses off, plus the removed "school" group, no service layers.
    localStorage.setItem(
      "m_alt_map",
      JSON.stringify({ state: { visible: { tram: true, bus: false, school: true } }, version: 0 })
    );
    await useMapPrefs.persist.rehydrate();
    expect(useMapPrefs.getState().visible).toEqual({ ...MAP_GROUP_DEFAULTS, bus: false });
    expect(useMapPrefs.getState().pois).toEqual(POI_DEFAULTS);
  });

  it("starts every service layer off and remembers a switch", async () => {
    localStorage.setItem("m_alt_map", JSON.stringify({ state: { pois: { parking: true, scooters: true } }, version: 0 }));
    await useMapPrefs.persist.rehydrate();
    expect(Object.values(POI_DEFAULTS).every((on) => !on)).toBe(true);
    expect(useMapPrefs.getState().pois).toEqual({ ...POI_DEFAULTS, parking: true });
  });
});

describe("map preferences saved before the cable car had a switch", () => {
  it("keep their choices and show the cable car", async () => {
    localStorage.setItem(
      "m_alt_map",
      JSON.stringify({ state: { visible: { tram: false, chrono: true, bus: false, coach: true } }, version: 0 })
    );
    await useMapPrefs.persist.rehydrate();
    expect(useMapPrefs.getState().visible).toEqual({ tram: false, chrono: true, bus: false, coach: true, cable: true });
  });
});
