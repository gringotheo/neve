import { afterEach, describe, expect, it, vi } from "vitest";
import { airwebFetch, PmgError } from "./pmg";
import { forgetTokens } from "./keycloak";
import { useConnection } from "../store/connection";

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
      // Personal answers are not left in the browser's cache.
      expect.objectContaining({ cache: "no-store", headers: expect.objectContaining({ Authorization: "Bearer A" }) })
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

  it("drops an answer that arrives after the sign-out", async () => {
    answer("[]");
    let send!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (send = r))));
    const late = airwebFetch("/shop/customer/wallet/tickets");
    await new Promise((r) => setTimeout(r, 0));
    forgetTokens();
    send(new Response('[{"a":1}]'));
    await expect(late).rejects.toMatchObject({ status: 401 });
  });

  it("stops a request still running at sign-out, without calling it a lost network", async () => {
    answer("[]");
    const aborted = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_, reject) =>
            init.signal!.addEventListener("abort", () => {
              aborted();
              reject(new Error("aborted"));
            })
          )
      )
    );
    const running = airwebFetch("/shop/customer/orders");
    await new Promise((r) => setTimeout(r, 0));
    forgetTokens();
    expect(aborted).toHaveBeenCalled();
    await expect(running).rejects.toMatchObject({ status: 401 });
    expect(useConnection.getState().offline).toBe(false);
  });
});
