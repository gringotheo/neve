import { describe, expect, it } from "vitest";
import { AIRWEB_PASS } from "../test/fixtures";
import type { AirwebTicket } from "../api/types";
import { daysLeft, lastLine, shareLeft, sortTickets, summarizeTicket } from "./tickets";

const at = (iso: string) => Date.parse(iso);
const withState = (over: Partial<NonNullable<AirwebTicket["validationState"]>>): AirwebTicket => ({
  ...AIRWEB_PASS,
  validationState: { ...AIRWEB_PASS.validationState!, ...over },
});

describe("summarizeTicket (real Airweb shape)", () => {
  it("reads the pass: label, network, end, order number", () => {
    const s = summarizeTicket(AIRWEB_PASS, at("2026-11-19T10:00:00Z"));
    expect(s).toMatchObject({
      label: "18-64 ans 30 Jours",
      network: "M réso",
      status: "valid",
      endsAt: at("2026-12-05T01:00:59.999Z"),
      rideEndsAt: null,
      remainingPunches: null,
      orderNumber: "0000-0000-0000",
    });
    expect(s.lastValidationAt).toBe(at("2026-11-05T16:20:00.000Z"));
  });

  it("is 'riding' inside the validation window, with its end", () => {
    const s = summarizeTicket(AIRWEB_PASS, at("2026-11-05T17:00:00Z"));
    expect(s.status).toBe("riding");
    expect(s.rideEndsAt).toBe(at("2026-11-05T17:19:59.999Z"));
  });

  it("is expired after the pass's end", () => {
    expect(summarizeTicket(AIRWEB_PASS, at("2026-12-06T00:00:00Z")).status).toBe("expired");
  });

  it("is 'notStarted' when bought but never validated", () => {
    const s = summarizeTicket(
      withState({ contractStartDate: null, contractEndDate: null, lastValidationAt: null, validationStartDate: null, validationEndDate: null }),
      at("2026-11-19T10:00:00Z")
    );
    expect(s.status).toBe("notStarted");
  });

  it("a carnet with no trip left is expired", () => {
    const s = summarizeTicket(withState({ remainingPunches: 0, contractEndDate: null }), at("2026-11-19T10:00:00Z"));
    expect(s.status).toBe("expired");
  });

  it("falls back to the blueprint name and keeps M's words", () => {
    const t: AirwebTicket = { ...AIRWEB_PASS, contractData: {}, contractBlueprint: { name: "Ticket  1 voyage" } };
    expect(summarizeTicket(t, 0).label).toBe("Ticket 1 voyage");
  });
});

describe("sortTickets", () => {
  it("riding, then valid by soonest end, then not started, then expired newest first", () => {
    const now = at("2026-11-19T10:00:00Z");
    const mk = (id: string, over: Partial<NonNullable<AirwebTicket["validationState"]>>) =>
      summarizeTicket({ ...withState(over), contractId: id }, now);
    const list = [
      mk("old", { contractEndDate: "2026-10-01T00:00:00Z", validationEndDate: null }),
      mk("late", { contractEndDate: "2027-01-01T00:00:00Z", validationEndDate: null }),
      mk("new", { contractStartDate: null, contractEndDate: null, validationEndDate: null }),
      mk("ride", { validationStartDate: "2026-11-19T09:50:00Z", validationEndDate: "2026-11-19T10:50:00Z" }),
      mk("soon", { contractEndDate: "2026-11-25T00:00:00Z", validationEndDate: null }),
      mk("older", { contractEndDate: "2026-09-01T00:00:00Z", validationEndDate: null }),
    ];
    expect(sortTickets(list).map((t) => t.id)).toEqual(["ride", "soon", "late", "new", "old", "older"]);
  });
});

describe("pass details", () => {
  const now = at("2026-11-19T10:00:00Z");
  const s = summarizeTicket(AIRWEB_PASS, now);

  it("reads the last line from the payload (92 on TAG = tram B) and the 30 days", () => {
    expect(s.lastLineGtfsId).toBe("SEM:92");
    expect(s.durationDays).toBe(30);
  });

  it("gives no line for another network, a bad payload or none", () => {
    const other = btoa(JSON.stringify({ lastPunchLocation: { line: "6020", locationNetworkCode: "gbtc/production/3" } }));
    expect(lastLine(other)).toBeNull();
    expect(lastLine("not base64 json")).toBeNull();
    expect(lastLine(undefined)).toBeNull();
  });

  it("counts days left rounded up, and the share left for the bar", () => {
    expect(daysLeft(s.endsAt!, now)).toBe(16);
    expect(daysLeft(s.endsAt!, at("2026-12-05T00:30:00Z"))).toBe(1);
    expect(daysLeft(s.endsAt!, at("2026-12-06T00:00:00Z"))).toBe(0);
    expect(shareLeft(s, now)).toBeCloseTo(0.525, 3);
    expect(shareLeft({ ...s, startsAt: null }, now)).toBeNull();
  });
});
