import { describe, expect, it } from "vitest";
import { noteLiveAnswer, noteNoNetwork, useConnection } from "./connection";

describe("online or not", () => {
  it("goes offline on a missing answer and back on a live one, keeping when M last answered", () => {
    noteLiveAnswer(1_000_000);
    expect(useConnection.getState()).toEqual({ offline: false, liveAt: 1_000_000 });
    noteNoNetwork();
    expect(useConnection.getState().offline).toBe(true);
    noteLiveAnswer(2_000_000);
    expect(useConnection.getState()).toEqual({ offline: false, liveAt: 2_000_000 });
    expect(localStorage.getItem("m_alt_live_at")).toBe("2000000");
  });
});
