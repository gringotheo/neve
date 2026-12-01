import { describe, expect, it } from "vitest";
import { follow, isSideways, swipeResult } from "./swipe";

describe("isSideways", () => {
  it("waits for a real move", () => {
    expect(isSideways(4, 3)).toBeNull();
  });
  it("sideways when clearly horizontal, not for a scroll", () => {
    expect(isSideways(-30, 5)).toBe(true);
    expect(isSideways(10, 40)).toBe(false);
    expect(isSideways(20, 18)).toBe(false); // diagonal: left to the scroll
  });
});

describe("swipeResult", () => {
  it("left = later, right = earlier", () => {
    expect(swipeResult(-60, true, true)).toBe("later");
    expect(swipeResult(60, true, true)).toBe("earlier");
  });
  it("springs back when short or when there is nothing that way", () => {
    expect(swipeResult(-20, true, true)).toBeNull();
    expect(swipeResult(-60, true, false)).toBeNull();
    expect(swipeResult(60, false, true)).toBeNull();
  });
});

describe("follow", () => {
  it("follows half the move, capped", () => {
    expect(follow(-40, true)).toBe(-20);
    expect(follow(400, true)).toBe(72);
  });
  it("barely moves toward a wall", () => {
    expect(follow(100, false)).toBe(15);
  });
});
