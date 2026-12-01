import { describe, expect, it } from "vitest";
import type { DepartureRow } from "./departures";
import { leaveIn, reachable, walkMinutes } from "./leave";

const row = (key: string, ...mins: number[]): DepartureRow =>
  ({ key, routeId: key, route: undefined, headsign: key, town: null, times: mins.map((m) => ({ at: 1000 + m * 60, realtime: true })) }) as unknown as DepartureRow;

describe("walkMinutes", () => {
  it("1.3 × the straight line at 4.5 km/h, rounded up, at least 1 min", () => {
    expect(walkMinutes(0)).toBe(1);
    expect(walkMinutes(290)).toBe(6); // 377 m on foot / 75 m per min = 5.03 → 6
    expect(walkMinutes(288)).toBe(5); // 374 m → 4.99 → 5
  });
  it("too far (over 1.5 km) or nonsense = no walking time", () => {
    expect(walkMinutes(1501)).toBeNull();
    expect(walkMinutes(Number.NaN)).toBeNull();
    expect(walkMinutes(-3)).toBeNull();
  });
});

describe("leaveIn (1 min margin)", () => {
  it("a tram in 8 min with a 5 min walk: leave in 2 min; in 6 min: now; in 5 min or less: too late", () => {
    expect(leaveIn(1000 + 8 * 60, 1000, 5)).toBe(2);
    expect(leaveIn(1000 + 6 * 60, 1000, 5)).toBe(0);
    expect(leaveIn(1000 + 5 * 60, 1000, 5)).toBe(-1);
    expect(leaveIn(1000 + 30, 1000, 5)).toBeLessThan(0); // "À l'approche"
  });
});

describe("reachable", () => {
  it("leaves out what you can't catch, takes each line's next catchable one, soonest 2", () => {
    // 5 min walk. C3 in 2 and 12 → 12; B in 4 → none; A in 9 → 9; 13 in 20.
    const rows = [row("C3", 2, 12), row("B", 4), row("A", 9), row("13", 20)];
    const got = reachable(rows, 1000, 5);
    expect(got.map((r) => [r.row.key, r.leave])).toEqual([
      ["A", 3],
      ["C3", 6],
    ]);
  });
  it("nothing catchable = empty", () => {
    expect(reachable([row("C3", 1, 3)], 1000, 5)).toEqual([]);
  });
});
