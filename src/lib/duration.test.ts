import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import i18n from "../i18n";
import { durationText, hoursMinutes } from "./duration";

describe("trip durations", () => {
  it("splits from 60 minutes on", () => {
    expect(hoursMinutes(45)).toEqual({ h: 0, m: 45 });
    expect(hoursMinutes(67)).toEqual({ h: 1, m: 7 });
    expect(hoursMinutes(120)).toEqual({ h: 2, m: 0 });
  });

  it("writes '45 min', '1 h 7 min', '1 h 48 min', '2 h'", () => {
    const t = i18n.getFixedT("fr") as TFunction;
    expect(durationText(t, 45)).toBe("45 min");
    expect(durationText(t, 67)).toBe("1 h 7 min");
    expect(durationText(t, 108)).toBe("1 h 48 min");
    expect(durationText(t, 120)).toBe("2 h");
  });
});
