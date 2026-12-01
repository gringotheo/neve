import { describe, expect, it } from "vitest";
import type { Route } from "../api/types";
import { mainLines, rankStopsByLines } from "./bigStops";

const route = (id: string, type: string) => ({ id, type }) as Route;

describe("mainLines", () => {
  it("keeps the main network's tram, Chrono and Proximo lines only", () => {
    const routes = [route("SEM:A", "TRAM"), route("SEM:C1", "CHRONO"), route("SEM:C10", "CHRONO_PERI"), route("SEM:15", "PROXIMO"), route("SEM:101", "SCOL"), route("SEM:41", "FLEXO"), route("C38:T83", "TRAM")];
    expect(mainLines(routes).map((r) => r.id)).toEqual(["SEM:A", "SEM:C1", "SEM:C10", "SEM:15"]);
  });
});

describe("rankStopsByLines", () => {
  it("ranks stops by the number of lines serving them", () => {
    const ranked = rankStopsByLines([["GARE", "CHAV", "VH"], ["GARE", "VH"], ["GARE"], ["CHAV", "X"]], 3);
    expect(ranked[0]).toBe("GARE");
    expect(ranked.slice(1).sort()).toEqual(["CHAV", "VH"]);
  });

  it("counts a line once per stop, even when it lists the stop twice", () => {
    expect(rankStopsByLines([["A", "A", "A"], ["B"], ["B"]], 1)).toEqual(["B"]);
  });

  it("keeps the first-seen order on ties and stops at the count", () => {
    expect(rankStopsByLines([["A", "B", "C"]], 2)).toEqual(["A", "B"]);
  });
});
