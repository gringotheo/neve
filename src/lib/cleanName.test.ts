import { describe, expect, it } from "vitest";
import { cleanName } from "../api/client";

describe("cleanName (kept)", () => {
  it("turns M's double spaces into one", () => {
    expect(cleanName(" Chamrousse  École ")).toBe("Chamrousse École");
  });
});
