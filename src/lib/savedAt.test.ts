import { describe, expect, it } from "vitest";
import { savedWhen } from "./savedAt";

describe("how old saved data is", () => {
  const now = Date.UTC(2026, 11, 7, 13, 40); // 14:40 in Grenoble
  it("says the hour alone the same day", () => {
    expect(savedWhen(Date.UTC(2026, 11, 7, 13, 32), now, "fr")).toEqual({ time: "14:32", date: null });
  });
  it("adds the day when it's older", () => {
    expect(savedWhen(Date.UTC(2026, 11, 5, 17, 3), now, "fr")).toEqual({ time: "18:03", date: "5 déc." });
  });
});
