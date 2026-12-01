import { afterEach, describe, expect, it, vi } from "vitest";
import { airwebFetch, PmgError } from "./pmg";

function answer(body: string, status = 200) {
  localStorage.setItem(
    "m_tokens",
    JSON.stringify({ access_token: "A", refresh_token: "R", expires_at: Date.now() + 3_600_000 })
  );
  const fetchMock = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("account fetch", () => {
  it("sends the user's token and reads JSON", async () => {
    const f = answer('[{"a":1}]');
    await expect(airwebFetch("/shop/customer/orders")).resolves.toEqual([{ a: 1 }]);
    expect(f).toHaveBeenCalledWith(
      "https://api.grenoble.run.airweb.fr/shop/customer/orders",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer A" }) })
    );
  });

  it("an empty 200 body means nothing (pmgback /payment/me/info with no card), not an error", async () => {
    answer("");
    await expect(airwebFetch("/x")).resolves.toBeNull();
  });

  it("an error keeps its status and M's message (404 'Bills not found')", async () => {
    answer('{"message":"Bills not found"}', 404);
    const e = await airwebFetch("/x").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(PmgError);
    expect(e).toMatchObject({ status: 404, message: "Bills not found" });
  });
});
