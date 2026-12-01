import { describe, expect, it } from "vitest";
import { summarizeAir, textOn } from "./air";
import { AIR_GRENOBLE } from "../test/fixtures";

describe("air quality (Atmo via M)", () => {
  const air = summarizeAir(AIR_GRENOBLE)!;

  it("today and the next days, Atmo's words and colours as sent", () => {
    expect(air.town).toBe("Grenoble");
    expect(air.days).toEqual([
      { date: "2026-11-19", index: 2, label: "Moyen", color: "#50ccaa" },
      { date: "2026-11-20", index: 2, label: "Moyen", color: "#50ccaa" },
      { date: "2026-11-21", index: 2, label: "Moyen", color: "#50ccaa" },
    ]);
    expect(air.pollutants).toEqual(["O3", "NO2"]);
  });

  it("the comment on one line (M's line break folded), advice for today's level", () => {
    expect(air.comment).toMatch(/^Jeudi 19 novembre, la qualité de l’air .* bassin grenoblois\. La qualité/);
    expect(air.advice.map((a) => a.category)).toEqual(["Déplacements", "Personnes sensibles", "Activités physiques", "Air intérieur", "Conseil du jour"]);
  });

  it("no usable answer: nothing (the home row stays hidden)", () => {
    expect(summarizeAir(undefined)).toBeNull();
    expect(summarizeAir({ definitions: [], indices: [] })).toBeNull();
  });

  it("the level's text reads on its colour: dark on Atmo's light ones, white on the dark ones", () => {
    expect(textOn("#50ccaa")).toBe("#16323a");
    expect(textOn("#f0e641")).toBe("#16323a");
    expect(textOn("#960032")).toBe("#ffffff");
    expect(textOn("#872181")).toBe("#ffffff");
  });
});
