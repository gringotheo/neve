import { describe, expect, it } from "vitest";
import { FELIX_POULAT, PLACES } from "../test/fixtures";
import { pointLabel, rankPlaces, splitHouseNumber, townsByStopName } from "./places";

describe("splitHouseNumber (M answers 204 to '12 rue …')", () => {
  it("splits a leading house number off", () => {
    expect(splitHouseNumber("4 rue Félix Poulat")).toEqual({ number: "4", rest: "rue Félix Poulat" });
    expect(splitHouseNumber("12bis, avenue Alsace")).toEqual({ number: "12 bis", rest: "avenue Alsace" });
  });
  it("leaves other queries alone", () => {
    expect(splitHouseNumber(" biblio ")).toEqual({ number: null, rest: "biblio" });
    expect(splitHouseNumber("8 mai 1945")).toEqual({ number: "8", rest: "mai 1945" });
  });
});

describe("rankPlaces", () => {
  it("puts the Grenoble area first (M lists Chartreuse first)", () => {
    const names = rankPlaces(PLACES, null).map((p) => p.name);
    expect(names[names.length - 1]).toBe("Chemin De La Bibliothèque");
    expect(names.slice(0, 2)).toContain("Bibliothèque Universitaire Droit et Lettres");
  });
  it("gives a place its point and town", () => {
    const bu = rankPlaces(PLACES, null).find((p) => p.name.startsWith("Bibliothèque Universitaire"))!;
    expect(bu).toMatchObject({ kind: "place", town: "Saint-Martin-d'Hères", lat: 45.190713836, lon: 5.772029518 });
  });
  it("puts a known house number at its door", () => {
    expect(rankPlaces([FELIX_POULAT], "4")[0]).toMatchObject({
      kind: "address",
      name: "4 Rue Félix Poulat",
      lat: 45.19044,
      lon: 5.726429,
    });
  });
  it("keeps the street when the number is unknown", () => {
    expect(rankPlaces([FELIX_POULAT], "99")[0]).toMatchObject({ name: "Rue Félix Poulat", lat: 45.190128 });
  });
  it("lists the same name + town once", () => {
    expect(rankPlaces([FELIX_POULAT, FELIX_POULAT], null)).toHaveLength(1);
  });
});

describe("pointLabel: the town only when the name alone could mean several places", () => {
  const towns = townsByStopName([
    { name: "Victor Hugo", city: "Grenoble" },
    { name: "SNCF", city: "Voiron" },
    { name: "SNCF", city: "Moirans" },
  ]);
  const stop = (name: string, town: string) => ({ kind: "stop" as const, code: "x", name, town, lat: 0, lon: 0 });
  it("a unique stop: its name", () => expect(pointLabel(stop("Victor Hugo", "Grenoble"), "Ma position", towns)).toBe("Victor Hugo"));
  it("a stop name found in several towns: with its town", () =>
    expect(pointLabel(stop("SNCF", "Voiron"), "Ma position", towns)).toBe("SNCF, Voiron"));
  it("a street: always with its town", () =>
    expect(pointLabel({ kind: "address", id: "1", name: "Rue Victor Hugo", town: "Sassenage", lat: 0, lon: 0 }, "Ma position", towns)).toBe(
      "Rue Victor Hugo, Sassenage"
    ));
  it("a place: its name; the user: the screen's words", () => {
    expect(pointLabel({ kind: "place", id: "1", name: "Musée de Grenoble", town: "Grenoble", lat: 0, lon: 0 }, "Ma position", towns)).toBe(
      "Musée de Grenoble"
    );
    expect(pointLabel({ kind: "me" }, "Ma position", towns)).toBe("Ma position");
  });
});
