import { beforeEach, describe, expect, it, vi } from "vitest";
import { OIDC } from "../config";
import { pkceChallenge } from "../lib/sha256";
import {
  AuthError,
  buildLoginUrl,
  getAccessToken,
  getStoredTokens,
  handleCallback,
  hasSession,
  subscribe,
} from "./keycloak";

const tokenAnswer = (over: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({ access_token: "A1", refresh_token: "R1", id_token: "I1", expires_in: 300, ...over }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );

/** Start a login and return the `state` it saved, as Keycloak would send it back. */
function startLogin(): { state: string; challenge: string } {
  const url = new URL(buildLoginUrl());
  return { state: url.searchParams.get("state")!, challenge: url.searchParams.get("code_challenge")! };
}

let n = 0;
const uniqueCode = () => `code-${++n}`;

beforeEach(() => {
  localStorage.clear();
});

describe("buildLoginUrl", () => {
  it("asks Keycloak for a code with an S256 challenge of the saved verifier", () => {
    const url = new URL(buildLoginUrl());
    expect(`${url.origin}${url.pathname}`).toBe(OIDC.authEndpoint);
    expect(url.searchParams.get("client_id")).toBe(OIDC.clientId);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("redirect_uri")).toBe(`${window.location.origin}/titres/connexion`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const verifier = localStorage.getItem("m_pkce_verifier")!;
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(url.searchParams.get("code_challenge")).toBe(pkceChallenge(verifier));
    expect(url.searchParams.get("state")).toBe(localStorage.getItem("m_oauth_state"));
  });
});

describe("handleCallback", () => {
  it("exchanges the code with the verifier and keeps the tokens on the device", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(tokenAnswer()));
    vi.stubGlobal("fetch", fetchMock);
    const { state } = startLogin();
    const verifier = localStorage.getItem("m_pkce_verifier");
    const code = uniqueCode();
    const changed = vi.fn();
    const off = subscribe(changed);

    await handleCallback(`?code=${code}&state=${state}`);
    off();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OIDC.tokenEndpoint);
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe(code);
    expect(body.get("code_verifier")).toBe(verifier);
    expect(getStoredTokens()?.access_token).toBe("A1");
    expect(hasSession()).toBe(true);
    expect(changed).toHaveBeenCalled();
    expect(localStorage.getItem("m_pkce_verifier")).toBeNull();
  });

  it("exchanges a code only once, even if called twice (StrictMode)", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(tokenAnswer()));
    vi.stubGlobal("fetch", fetchMock);
    const { state } = startLogin();
    const search = `?code=${uniqueCode()}&state=${state}`;
    await Promise.all([handleCallback(search), handleCallback(search)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses a state that isn't the one sent", async () => {
    startLogin();
    await expect(handleCallback(`?code=${uniqueCode()}&state=forged`)).rejects.toMatchObject({ kind: "failed" });
    expect(hasSession()).toBe(false);
  });

  it("tells a cancelled login apart", async () => {
    const e = await handleCallback("?error=access_denied&n=1").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AuthError);
    expect((e as AuthError).kind).toBe("denied");
  });

  it("fails when M refuses the code", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 400 }))));
    const { state } = startLogin();
    await expect(handleCallback(`?code=${uniqueCode()}&state=${state}`)).rejects.toMatchObject({ kind: "failed" });
    expect(hasSession()).toBe(false);
  });
});

describe("getAccessToken", () => {
  const store = (over: Record<string, unknown>) =>
    localStorage.setItem("m_tokens", JSON.stringify({ access_token: "OLD", refresh_token: "R0", ...over }));

  it("returns a token that is still valid without asking M", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    store({ expires_at: Date.now() + 120_000 });
    expect(await getAccessToken()).toBe("OLD");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes an expired token once for calls made together", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(tokenAnswer({ access_token: "NEW" })));
    vi.stubGlobal("fetch", fetchMock);
    store({ expires_at: Date.now() - 1 });
    expect(hasSession()).toBe(true); // the refresh token keeps the session
    const [a, b] = await Promise.all([getAccessToken(), getAccessToken()]);
    expect([a, b]).toEqual(["NEW", "NEW"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("logs out on this device when M refuses the refresh token", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 400 }))));
    store({ expires_at: Date.now() - 1 });
    expect(await getAccessToken()).toBeNull();
    expect(hasSession()).toBe(false);
  });

  it("keeps the session when offline", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    store({ expires_at: Date.now() - 1 });
    await expect(getAccessToken()).rejects.toBeInstanceOf(AuthError);
    expect(hasSession()).toBe(true);
  });
});
