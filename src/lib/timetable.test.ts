import { describe, expect, it } from "vitest";
import { addDays, clockOf, daysBetween, pageBefore, fromWallMs, directionName, mergePlatforms, nextTimesPerStop, terminusOf, timeAt, wallAt, wallMs } from "./timetable";
import type { TimetableDirection } from "../api/types";

describe("timetable time helpers", () => {
  it("reads the Grenoble wall clock, winter and summer", () => {
    expect(wallAt(Date.UTC(2026, 10, 16, 16, 12, 30))).toEqual({ date: "2026-11-16", minutes: 17 * 60 + 12, seconds: 61950 });
    expect(wallAt(Date.UTC(2026, 6, 1, 22, 30))).toMatchObject({ date: "2026-07-02", minutes: 30 });
  });

  it("writes the wall clock as UTC for M's time= (the §1h trap), and back", () => {
    const w = { date: "2026-11-16", minutes: 17 * 60 + 12 };
    expect(wallMs(w)).toBe(Date.UTC(2026, 10, 16, 17, 12));
    expect(fromWallMs(wallMs(w))).toEqual(w);
  });

  it("adds and counts days across months", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(daysBetween("2026-11-30", "2026-12-01")).toBe(1);
    expect(daysBetween("2026-11-17", "2026-11-17")).toBe(0);
  });

  it("prints clock times, past midnight too", () => {
    expect(clockOf(61500)).toBe("17:05");
    expect(clockOf(88200)).toBe("00:30");
  });

  it("treats M's '|' as a stop the trip doesn't serve", () => {
    expect(timeAt("|")).toBeNull();
    expect(timeAt(300)).toBe(300);
  });

  it("finds the next 2 times at each stop, skipping gone and missing ones", () => {
    const dir = {
      trips: [],
      arrets: [
        { stopId: "a", name: "La Poya", city: "Fontaine", trips: [100, 400, 700], parentStation: { code: "A", name: "", city: "" } },
        { stopId: "b", name: "L'Étoile", city: "Le Pont-de-Claix", trips: [300, "|", 900, 1200], parentStation: { code: "B", name: "", city: "" } },
      ],
    } as TimetableDirection;
    expect(nextTimesPerStop(dir, 350)).toEqual([[400, 700], [900, 1200]]);
    expect(terminusOf(dir)).toBe("L'Étoile");
  });
});

describe("mergePlatforms", () => {
  const stop = (stopId: string, code: string, name: string, trips: (number | string)[]) => ({
    stopId,
    name,
    city: "Grenoble",
    trips,
    parentStation: { code, name, city: "Grenoble" },
  });

  it("keeps one row for a stop M sends once per platform (tram C, Chavant)", () => {
    const d: TimetableDirection = {
      trips: [{ tripId: "a" }, { tripId: "b" }],
      arrets: [
        stop("SEM:2241", "SEM:GENGHV", "Grenoble Hôtel de Ville", [76560, 77580]),
        stop("SEM:2273", "SEM:GENCHV", "Chavant", ["|", 77880]),
        stop("SEM:2255", "SEM:GENCHV", "Chavant", [76680, "|"]),
        stop("SEM:2239", "SEM:GENRIV", "Gustave Rivet", [76800, 78000]),
      ],
    };
    const out = mergePlatforms(d);
    expect(out.arrets.map((a) => a.name)).toEqual(["Grenoble Hôtel de Ville", "Chavant", "Gustave Rivet"]);
    expect(out.arrets[1].trips).toEqual([76680, 77880]);
  });

  it("never merges different stops, even with the same name", () => {
    const d: TimetableDirection = {
      trips: [{ tripId: "a" }],
      arrets: [stop("TAG:1", "SEM:GENVERD", "Verdun – Préfecture", [1]), stop("GSV:2", "GSV:VERD", "Verdun – Préfecture", [2])],
    };
    expect(mergePlatforms(d)).toBe(d);
  });
});

describe("directionName", () => {
  const stop = (name: string, trips: (number | string)[]) => ({
    stopId: name,
    name,
    city: "Grenoble",
    trips,
    parentStation: { code: name, name, city: "Grenoble" },
  });
  const dir = (...arrets: ReturnType<typeof stop>[]) => ({ arrets }) as unknown as TimetableDirection;

  it("names the end most trips reach, not the page's last stop (tram C)", () => {
    // 4 trips end at Condillac, 1 goes on to Plaine des Sports: a short extension, left out.
    const d = dir(
      stop("Le Prisme", [1, 2, 3, 4, 5]),
      stop("Université – Condillac", [11, 12, 13, 14, 15]),
      stop("Plaine des Sports", ["|", "|", "|", "|", 25])
    );
    expect(terminusOf(d)).toBe("Plaine des Sports");
    expect(directionName(d)).toBe("Université – Condillac");
  });

  it("names both ends of a real branch, the commoner first (line 15)", () => {
    const d = dir(
      stop("Verdun – Préfecture", [1, 2, 3, 4, 5, 6, 7]),
      stop("Les Arnauds", [11, "|", 13, "|", 15, "|", 17]),
      stop("Chenevières", ["|", 22, "|", 24, "|", 26, "|"])
    );
    expect(directionName(d)).toBe("Les Arnauds / Chenevières");
  });

  it("one odd trip on a small page is not a branch (the fiche's 3 trips)", () => {
    const d = dir(stop("Victor Hugo", [1, 2, 3]), stop("Chavant", [11, "|", 13]));
    expect(directionName(d)).toBe("Chavant");
  });

  it("falls back to the last stop when no trip has a time", () => {
    expect(directionName(dir(stop("A", ["|"]), stop("B", ["|"])))).toBe("B");
  });
});

describe("pageBefore (M's page after the day's last departure)", () => {
  it("is true when every time is before the one asked, false otherwise", () => {
    // Bus 15 at 21:36: M sent that morning's 05:57.
    expect(pageBefore([{ trips: ["|", 21420, "|"] }], 21 * 3600 + 36 * 60)).toBe(true);
    // The other direction still had 22:00.
    expect(pageBefore([{ trips: [79200, "|", "|"] }], 21 * 3600 + 36 * 60)).toBe(false);
    // Nothing at all: not a wrapped page.
    expect(pageBefore([{ trips: ["|"] }], 3600)).toBe(false);
  });
});
