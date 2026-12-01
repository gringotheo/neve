import { describe, expect, it } from "vitest";
import { dropIndex, moveItem, shiftFor } from "./reorder";

describe("moveItem", () => {
  it("moves an item down and up, the others keep their order", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
  });
  it("changes nothing for the same place or an index outside the list, and never mutates", () => {
    const list = ["a", "b"];
    expect(moveItem(list, 1, 1)).toEqual(["a", "b"]);
    expect(moveItem(list, 0, 5)).toEqual(["a", "b"]);
    expect(moveItem(list, -1, 0)).toEqual(["a", "b"]);
    expect(moveItem(list, 0, 1)).not.toBe(list);
    expect(list).toEqual(["a", "b"]);
  });
});

describe("dropIndex", () => {
  // Three 60 px rows with a 0 px gap: middles at 30, 90, 150.
  const mids = [30, 90, 150];
  it("stays put until the middle of the next row is reached", () => {
    expect(dropIndex(mids, 0, 30)).toBe(0);
    expect(dropIndex(mids, 0, 89)).toBe(0);
    expect(dropIndex(mids, 0, 90)).toBe(1); // the end of the drag: exactly the last middle
    expect(dropIndex(mids, 0, 91)).toBe(1);
    expect(dropIndex(mids, 0, 400)).toBe(2);
  });
  it("goes up the same way", () => {
    expect(dropIndex(mids, 2, 91)).toBe(2);
    expect(dropIndex(mids, 2, 90)).toBe(1);
    expect(dropIndex(mids, 2, -50)).toBe(0);
  });
});

describe("shiftFor", () => {
  it("slides the passed rows the other way by one step, the rest stay", () => {
    // Row 0 dragged to 2: rows 1 and 2 go up.
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 0, 2, 70))).toEqual([0, -70, -70, 0]);
    // Row 3 dragged to 1: rows 1 and 2 go down.
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 3, 1, 70))).toEqual([0, 70, 70, 0]);
    expect([0, 1, 2].map((i) => shiftFor(i, 1, 1, 70))).toEqual([0, 0, 0]);
  });
});
