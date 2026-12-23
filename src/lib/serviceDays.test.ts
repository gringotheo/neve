import { describe, expect, it } from "vitest";
import { gbDate, noServiceCheck, serviceCheck } from "./serviceDays";
import { CABLE_CALENDAR, ROUTE_CALENDAR_A } from "../test/fixtures";

describe("line calendar (M's routes/SEM:A/calendar)", () => {
  it("M's instants are Grenoble's midnights", () => {
    expect(gbDate("2026-11-16T23:00:00.000Z")).toBe("2026-11-17");
    expect(gbDate("2026-06-30T22:00:00.000Z")).toBe("2026-07-01"); // summer time
  });

  it("tram A runs every day of the period: no day greyed", () => {
    const noService = noServiceCheck(ROUTE_CALENDAR_A);
    for (const d of ["2026-11-17", "2026-11-22", "2026-12-25", "2026-12-31"]) expect(noService(d)).toBe(false);
  });

  it("a day missing from the list inside the period has no service; outside the period M says nothing", () => {
    const xmas = ROUTE_CALENDAR_A.calendar.find((d) => gbDate(d) === "2026-12-25")!;
    const noService = noServiceCheck({ ...ROUTE_CALENDAR_A, calendar: ROUTE_CALENDAR_A.calendar.filter((d) => d !== xmas) });
    expect(noService("2026-12-25")).toBe(true);
    expect(noService("2026-12-24")).toBe(false);
    expect(noService("2027-01-15")).toBe(false);
    expect(noService("2026-11-01")).toBe(false);
  });

  it("no answer or an empty one: never greys anything", () => {
    expect(noServiceCheck(undefined)("2026-12-25")).toBe(false);
    expect(noServiceCheck({ ...ROUTE_CALENDAR_A, calendar: [] })("2026-12-25")).toBe(false);
  });
});

describe("does the line run that day? (M's routes/BUL:BUL/calendar)", () => {
  const check = serviceCheck(CABLE_CALENDAR);

  it("runs on a listed day, closed on a Monday the list skips", () => {
    expect(check("2026-12-13")).toBe("runs");
    expect(check("2026-12-14")).toBe("closed");
    expect(check("2026-12-15")).toBe("runs");
  });

  it("unknown outside the period, without an answer or with an empty one", () => {
    expect(check("2025-11-30")).toBe("unknown");
    expect(check("2027-01-04")).toBe("unknown");
    expect(serviceCheck(undefined)("2026-12-14")).toBe("unknown");
    expect(serviceCheck({ ...CABLE_CALENDAR, calendar: [] })("2026-12-14")).toBe("unknown");
  });
});
