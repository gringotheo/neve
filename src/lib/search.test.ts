import { describe, expect, it } from "vitest";
import type { Cluster, Route } from "../api/types";
import { fold, highlight, matchWords, searchLines, searchStops } from "./search";

// Real names from /points/json and /routes.
const stop = (code: string, name: string, city: string, visible = true): Cluster => ({
  id: code,
  code,
  name,
  city,
  lat: 45.19,
  lon: 5.72,
  visible,
});
const STOPS: Cluster[] = [
  stop("SEM:GENSVT", "Saint-Victor", "Meylan"),
  stop("SEM:GENVHG", "Victor Hugo – Belgrade", "Grenoble"),
  stop("SEM:GENVH", "Victor Hugo", "Grenoble"),
  stop("SE2:VH", "Victor Hugo", "Grenoble", false), // same stop, other network
  stop("C38:1100182", "Victor Hugo", "Grenoble", false),
  stop("SEM:GENCHAV", "Chavant", "Grenoble"),
  stop("SEM:GENHDV", "Hôtel de Ville", "Échirolles"),
  stop("SEM:GENFHV", "Fontaine Hôtel de Ville – La Source", "Fontaine"),
  stop("C38:ROG", "Roguières", "Saint-Victor-de-Cessieu"),
  { ...stop("C38:GSH", "Gare", "Saint-Hilaire-du-Rosier"), epci: undefined },
  { ...stop("SEM:GENGAR", "Gares", "Grenoble"), epci: "LaMetro" },
  { ...stop("SEM:GENSB", "Saint-Bruno", "Grenoble"), epci: "LaMetro" },
];

const route = (id: string, shortName: string, type: string, longName: string): Route => ({
  id,
  gtfsId: id,
  shortName,
  longName,
  color: "000000",
  textColor: "FFFFFF",
  mode: type === "TRAM" ? "TRAM" : "BUS",
  type,
});
const ROUTES: Route[] = [
  route("SEM:C4", "C4", "CHRONO", "Eybens Le Verderet / Grenoble Victor Hugo"),
  route("SEM:C3", "C3", "CHRONO", "Grenoble Victor Hugo / Échirolles Centre du graphisme"),
  route("SEM:A", "A", "TRAM", "Le Pont-de-Claix L'Étoile / Fontaine La Poya"),
  route("SEM:C1", "C1", "CHRONO", "Montbonnot-Saint-Martin Pré de l'Eau / Grenoble Cité Jean Macé"),
  route("SNC:C1", "C1", "SNC", "Grenoble / Chambéry"),
  route("SEM:C12", "C12", "CHRONO_PERI", "Goncelin Gare / Gare Routière"),
];

describe("fold", () => {
  it("ignores accents, case and punctuation, keeping positions", () => {
    expect(fold("Échirolles")).toBe("echirolles");
    expect(fold("Victor Hugo – Belgrade")).toBe("victor hugo   belgrade");
    expect(fold("L'Étoile")).toHaveLength("L'Étoile".length);
  });
});

describe("matchWords", () => {
  it("needs every query word to start a word", () => {
    expect(matchWords("Saint-Victor", ["vict"])).toEqual([[6, 10]]);
    expect(matchWords("Victor Hugo", ["ictor"])).toBeNull();
  });
  it("lets a word match the town instead", () => {
    expect(matchWords("Hôtel de Ville", ["hotel", "echi"], "Échirolles")).toEqual([[0, 5]]);
    expect(matchWords("Hôtel de Ville", ["hotel", "meyl"], "Échirolles")).toBeNull();
  });
});

describe("searchStops", () => {
  it("finds 'vict' with the best match first and one result per real stop", () => {
    const names = searchStops(STOPS, "vict").map((r) => `${r.stop.name} · ${r.stop.city}`);
    expect(names).toEqual([
      "Victor Hugo · Grenoble",
      "Victor Hugo – Belgrade · Grenoble",
      "Saint-Victor · Meylan",
      "Roguières · Saint-Victor-de-Cessieu", // only the town matches: last
    ]);
  });
  it("puts Grenoble-area stops first", () => {
    expect(searchStops(STOPS, "gare").map((r) => r.stop.code)).toEqual(["SEM:GENGAR", "C38:GSH"]);
  });
  it("understands 'st' for 'Saint'", () => {
    expect(searchStops(STOPS, "st bruno").map((r) => r.stop.name)).toEqual(["Saint-Bruno"]);
  });
  it("ignores accents in the query and the names", () => {
    expect(searchStops(STOPS, "hotel de ville").map((r) => r.stop.city)).toEqual(["Échirolles", "Fontaine"]);
    expect(searchStops(STOPS, "HÔTEL VILLE ECHIR").map((r) => r.stop.code)).toEqual(["SEM:GENHDV"]);
  });
  it("returns nothing for an empty query", () => {
    expect(searchStops(STOPS, "  ")).toEqual([]);
  });
});

describe("searchLines", () => {
  it("finds a line by its number, exact first", () => {
    expect(searchLines(ROUTES, "c1").map((r) => r.route.id)).toEqual(["SEM:C1", "SNC:C1", "SEM:C12"]);
    expect(searchLines(ROUTES, "A").map((r) => r.route.id)).toEqual(["SEM:A"]);
  });
  it("finds lines through the places in their name", () => {
    const hits = searchLines(ROUTES, "vict");
    expect(hits.map((r) => r.route.id)).toEqual(["SEM:C3", "SEM:C4"]);
    expect(hits[0].ranges).toEqual([[9, 13]]);
  });
});

describe("highlight", () => {
  it("splits text into plain and bold parts", () => {
    expect(highlight("Saint-Victor", [[6, 10]])).toEqual([
      { text: "Saint-", bold: false },
      { text: "Vict", bold: true },
      { text: "or", bold: false },
    ]);
  });
});

describe("searchStops: twin stops (one per network), TAG first", () => {
  const stop = (code: string, name: string, lat = 45.19): Cluster => ({ id: code, code, name, city: "Grenoble", lat, lon: 5.73, visible: true, epci: "LaMetro" });
  it("puts the TAG stop before its twin, whatever the dash", () => {
    const hits = searchStops([stop("GSV:S1969", "Verdun - Préfecture"), stop("SEM:GENVERD", "Verdun – Préfecture")], "verdun");
    expect(hits.map((h) => h.stop.code)).toEqual(["SEM:GENVERD", "GSV:S1969"]);
  });
  it("also when only an article or case differs", () => {
    const hits = searchStops([stop("GSV:S11112", "NEYRPIC BELLEDONNE"), stop("SEM:GENNEB", "Neyrpic – Belledonne")], "neyrpic");
    expect(hits[0].stop.code).toBe("SEM:GENNEB");
  });
  it("keeps the usual order between different stops", () => {
    const hits = searchStops([stop("SEM:B", "Verdun – Préfecture"), stop("C38:A", "Verdun")], "verdun");
    expect(hits.map((h) => h.stop.name)).toEqual(["Verdun", "Verdun – Préfecture"]);
  });
});

describe("searchStops: a dash with spaces doesn't lower a stop", () => {
  it("'vallier catane' finds the TAG 'Vallier – Catane' first, before 'Vallier-Catane'", () => {
    const stop = (code: string, name: string): Cluster => ({ id: code, code, name, city: "Grenoble", lat: 45.18, lon: 5.71, visible: true, epci: "LaMetro" });
    const hits = searchStops([stop("C38:1103718", "Vallier-Catane"), stop("SEM:GENVAL", "Vallier – Catane")], "vallier catane");
    expect(hits[0].stop.code).toBe("SEM:GENVAL");
  });
});
