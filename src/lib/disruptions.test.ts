import { describe, expect, it } from "vitest";
import { byRoute, currentDisruptions, mentionsStop, rankForStop, routeIdOfEventLine, sortableNow } from "./disruptions";
import { EVENTS } from "../test/fixtures";

// 2026-11-16 13:00 Grenoble time (12:00 UTC).
const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);

describe("disruptions", () => {
  it("turns M's line codes into route ids", () => {
    expect(routeIdOfEventLine("SEM_C3")).toBe("SEM:C3");
    expect(routeIdOfEventLine("C38_VIL01")).toBe("C38:VIL01");
  });

  it("reads the clock in Grenoble time, whatever the device's zone", () => {
    expect(sortableNow(NOW)).toBe("202611161300");
    expect(sortableNow(Date.UTC(2026, 6, 1, 22, 30))).toBe("202607020030"); // summer time
  });

  it("keeps only current transit events, split into title, dates and message", () => {
    const list = currentDisruptions(Object.values(EVENTS), NOW);
    expect(list).toEqual([
      {
        code: "SEM_1_C3",
        routeIds: ["SEM:C3"],
        title: "fermeture de voiries Rue Aimé Pupin, Grenoble",
        when: "jusqu'au 01/01/2099 03:00",
        body: "La ligne C3 est déviée en direction de Victor Hugo entre les arrêts Edmond Esmonin et Vigny.",
      },
    ]);
  });

  it("drops an event once it is over", () => {
    expect(currentDisruptions(Object.values(EVENTS), Date.UTC(2099, 0, 1, 3, 0))).toHaveLength(1); // A starts, C3 ends at 03:00 Paris
    expect(currentDisruptions([EVENTS.SEM_1_C3], Date.UTC(2099, 0, 1, 2, 30))).toHaveLength(0);
  });

  it("indexes them by route", () => {
    const map = byRoute(currentDisruptions(Object.values(EVENTS), NOW));
    expect([...map.keys()]).toEqual(["SEM:C3"]);
  });

  it("finds the ones that name the stop (whole words, any accents or case)", () => {
    const [c3] = currentDisruptions(Object.values(EVENTS), NOW);
    expect(mentionsStop(c3, "Victor Hugo")).toBe(true);
    expect(mentionsStop(c3, "VICTOR-HUGO")).toBe(true);
    expect(mentionsStop(c3, "Vigny")).toBe(true);
    expect(mentionsStop(c3, "Hugo B")).toBe(false);
    expect(mentionsStop(c3, "Gares")).toBe(false);
    const far = { ...c3, code: "far", body: "Travaux à Voreppe." };
    expect(rankForStop([far, c3], "Victor Hugo")).toEqual({ near: [c3], other: [far] });
  });
});
