import { describe, expect, it } from "vitest";
import { pushRecent } from "./recents";

const stop = (code: string) => ({ kind: "stop" as const, code, name: code, town: "Grenoble", lat: 45, lon: 5 });

describe("pushRecent", () => {
  it("puts the newest first, keeps 3, no twins", () => {
    let list = pushRecent([], stop("A"));
    list = pushRecent(list, stop("B"));
    list = pushRecent(list, stop("C"));
    list = pushRecent(list, stop("A"));
    expect(list.map((p) => p.name)).toEqual(["A", "C", "B"]);
    list = pushRecent(list, stop("D"));
    expect(list.map((p) => p.name)).toEqual(["D", "A", "C"]);
  });
});
