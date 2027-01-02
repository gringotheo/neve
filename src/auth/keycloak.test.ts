import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OIDC } from "../config";
import { goTo } from "../lib/goTo";
import { saveTickets } from "../lib/savedTickets";
import { pkceChallenge } from "../lib/sha256";
import { useConnection } from "../store/connection";
import {
  AuthError,
  buildLoginUrl,
  forgetTokens,
  getAccessToken,
  getStoredTokens,
  handleCallback,
  hasSession,
  login,
  logout,
  sessionGuard,
  subscribe,
} from "./keycloak";

vi.mock("../lib/goTo", () => ({ goTo: vi.fn() }));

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

describe("logout", () => {
  const session = (over: Record<string, unknown> = {}) =>
    localStorage.setItem(
      "m_tokens",
      JSON.stringify({ access_token: "A", refresh_token: "R", id_token: "I", expires_at: Date.now() + 3_600_000, ...over })
    );
  /** M's answer to the logout call, held until the test gives it. */
  function heldFetch() {
    let answer!: (r: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
    vi.stubGlobal("fetch", fetchMock);
    return { fetchMock, answer: (r: Response) => answer(r) };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const leftFor = () => new URL(vi.mocked(goTo).mock.calls[0][0]);
  const refused = () => new Response("{}", { status: 400 });
  const confirmed = () => new Response(null, { status: 204 });
  const asksPassword = () => new URL(buildLoginUrl()).searchParams.get("prompt") === "login";
  const noNetwork = () => vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
  const offlineWays = [
    ["the browser says it is offline", () => void vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)],
    ["the app has seen no network", () => useConnection.setState({ offline: true })],
  ] as const;

  beforeEach(() => {
    vi.mocked(goTo).mockClear();
    window.history.replaceState(null, "", "/titres");
  });
  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, "", "/");
  });

  it("drops the tokens and the kept tickets at once, ends M's session without leaving the page", async () => {
    session();
    saveTickets([]);
    const m = heldFetch();
    const changed = vi.fn();
    const off = subscribe(changed);
    logout();
    off();
    expect(hasSession()).toBe(false);
    expect(localStorage.getItem("m_tokens")).toBeNull();
    expect(localStorage.getItem("m_alt_tickets")).toBeNull();
    expect(changed).toHaveBeenCalled();

    const [url, init] = m.fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OIDC.logoutEndpoint);
    expect(init).toMatchObject({ method: "POST", keepalive: true });
    expect(init.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
    expect(Object.fromEntries(new URLSearchParams(init.body as URLSearchParams))).toEqual({
      client_id: OIDC.clientId,
      refresh_token: "R",
    });
    m.answer(new Response(null, { status: 204 }));
    await settle();
    expect(goTo).not.toHaveBeenCalled();
  });

  const expectMsPage = async () => {
    await vi.waitFor(() => expect(goTo).toHaveBeenCalledTimes(1));
    const url = leftFor();
    expect(`${url.origin}${url.pathname}`).toBe(OIDC.logoutEndpoint);
    expect(url.searchParams.get("id_token_hint")).toBe("I");
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe(`${window.location.origin}/titres`);
  };

  it("goes through M's page when M refuses", async () => {
    session();
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(refused())));
    logout();
    await expectMsPage();
  });

  it("goes through M's page when there is no answer", async () => {
    session();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    logout();
    await expectMsPage();
  });

  it("stays on Compte when M takes more than 5 s", async () => {
    vi.useFakeTimers();
    session();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))))
      )
    );
    logout();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(vi.mocked(fetch).mock.calls[0][1]!.signal!.aborted).toBe(true);
    expect(goTo).not.toHaveBeenCalled();
    expect(asksPassword()).toBe(true);
  });

  it("goes straight through M's page without a refresh token", () => {
    session({ refresh_token: undefined });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    logout();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(leftFor().searchParams.get("id_token_hint")).toBe("I");
  });

  it.each([
    ["signed in again", () => session({ refresh_token: "R2" })],
    ["pressed Se connecter", () => login()],
    ["gone to another page", () => window.history.pushState(null, "", "/reglages")],
    ["tapped somewhere", () => void document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))],
    ["pressed a key", () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }))],
  ])("does not pull a rider who has %s to M's logout page", async (_, moveOn) => {
    session();
    const m = heldFetch();
    logout();
    moveOn();
    vi.mocked(goTo).mockClear();
    m.answer(refused());
    await settle();
    expect(goTo).not.toHaveBeenCalled();
  });

  it("asks for the password next time until M has confirmed the sign-out", async () => {
    expect(asksPassword()).toBe(false);
    session();
    const m = heldFetch();
    logout();
    // Already so while the call runs: the app may be closed before the answer.
    expect(asksPassword()).toBe(true);
    m.answer(confirmed());
    await settle();
    expect(asksPassword()).toBe(false);
    expect(new URL(buildLoginUrl()).searchParams.has("prompt")).toBe(false);
  });

  it("keeps asking after M refuses, also with no id token to go through M's page", async () => {
    session({ id_token: undefined });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(refused())));
    logout();
    await settle();
    expect(goTo).not.toHaveBeenCalled();
    expect(asksPassword()).toBe(true);
  });

  it("keeps asking when an earlier sign-out is confirmed after a later one started", async () => {
    session();
    const first = heldFetch();
    logout();
    session();
    heldFetch();
    logout();
    first.answer(confirmed());
    await settle();
    expect(asksPassword()).toBe(true);
  });

  it("stops asking once the rider has signed in again", async () => {
    session();
    noNetwork();
    logout();
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(tokenAnswer())));
    const { state } = startLogin();
    await handleCallback(`?code=${uniqueCode()}&state=${state}`);
    expect(asksPassword()).toBe(false);
  });

  it.each(offlineWays)("stays on Compte when the call fails and %s", async (_, goOffline) => {
    session();
    noNetwork();
    goOffline();
    logout();
    await settle();
    expect(goTo).not.toHaveBeenCalled();
    expect(asksPassword()).toBe(true);
  });

  it.each(offlineWays)("stays on Compte without a refresh token when %s", (_, goOffline) => {
    session({ refresh_token: undefined });
    goOffline();
    logout();
    expect(goTo).not.toHaveBeenCalled();
    expect(asksPassword()).toBe(true);
  });

  it("stops listening for taps and keys once M has answered", async () => {
    session();
    const m = heldFetch();
    const add = vi.spyOn(window, "addEventListener");
    logout();
    const signals = add.mock.calls
      .filter(([type]) => type === "pointerdown" || type === "keydown")
      .map(([, , options]) => (options as AddEventListenerOptions).signal!);
    expect(signals).toHaveLength(2);
    m.answer(confirmed());
    await settle();
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it("does not crash when storage is blocked", () => {
    for (const method of ["getItem", "setItem", "removeItem"] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    expect(() => logout()).not.toThrow();
    expect(() => buildLoginUrl()).not.toThrow();
  });

  it("does not write back a token whose refresh answers after the sign-out", async () => {
    session({ expires_at: Date.now() - 1 });
    const m = heldFetch();
    const token = getAccessToken();
    const answerRefresh = m.answer;
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))));
    logout();
    answerRefresh(tokenAnswer({ access_token: "LATE" }));
    expect(await token).toBeNull();
    expect(localStorage.getItem("m_tokens")).toBeNull();
  });
});

/** A token for one account, as far as the app reads it. */
const jwt = (sub: string, n = 1) => `h.${btoa(JSON.stringify({ sub, n })).replace(/=+$/, "")}.s`;
const stored = (sub: string, n = 1) =>
  JSON.stringify({ access_token: jwt(sub, n), id_token: jwt(sub, n), refresh_token: `R${n}`, expires_at: Date.now() + 3_600_000 });
const fromOtherTab = (key: string | null, oldValue: string | null, newValue: string | null) =>
  window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: localStorage }));

describe("another tab", () => {
  const watch = () => {
    const ended = vi.fn();
    const off = subscribe((dropped) => dropped && ended());
    const stillOurs = sessionGuard();
    return { ended, stillOurs, off };
  };

  it.each([
    ["signs out", "m_tokens", null],
    ["clears the storage", null, null],
    ["changes account", "m_tokens", "bob"],
  ])("%s: the session is dropped here, and the storage left alone", (_, key, next) => {
    const before = stored("alice");
    const now = stored(next ?? "carol", 2);
    localStorage.setItem("m_tokens", now); // may already hold the next account
    const tab = watch();
    fromOtherTab(key, key && before, next && now);
    tab.off();
    expect(tab.ended).toHaveBeenCalledTimes(1);
    expect(tab.stillOurs()).toBe(false);
    expect(localStorage.getItem("m_tokens")).toBe(now);
  });

  it.each([
    ["refreshes the token", () => ["m_tokens", stored("alice"), stored("alice", 2)] as const],
    ["signs in while this one is signed out", () => ["m_tokens", null, stored("alice")] as const],
    ["stores tokens that can't be read", () => ["m_tokens", stored("alice"), '{"access_token":"x","expires_at":1}'] as const],
    ["writes something else", () => ["m_alt_tickets", "a", null] as const],
  ])("%s: nothing is dropped", (_, event) => {
    const [key, before, after] = event();
    localStorage.setItem("m_tokens", stored("alice", 2));
    const tab = watch();
    fromOtherTab(key, before, after);
    tab.off();
    expect(tab.ended).not.toHaveBeenCalled();
    expect(tab.stillOurs()).toBe(true);
  });

  it("does not hand a refresh of the dropped account to the next one", async () => {
    localStorage.setItem("m_tokens", JSON.stringify({ access_token: "OLD", refresh_token: "R0", expires_at: 1 }));
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    void getAccessToken();
    fromOtherTab("m_tokens", stored("alice"), null);
    void getAccessToken();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("what a session leaves behind", () => {
  it("does not answer a callback from before the sign-out with the old tokens", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(tokenAnswer()));
    vi.stubGlobal("fetch", fetchMock);
    const { state } = startLogin();
    const search = `?code=${uniqueCode()}&state=${state}`;
    await handleCallback(search);
    forgetTokens();
    await expect(handleCallback(search)).rejects.toMatchObject({ kind: "failed" });
  });

  it("keeps the id token when a refresh answers without one", async () => {
    localStorage.setItem(
      "m_tokens",
      JSON.stringify({ access_token: "OLD", refresh_token: "R0", id_token: "I0", expires_at: 1 })
    );
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(tokenAnswer({ id_token: undefined }))));
    await getAccessToken();
    expect(getStoredTokens()?.id_token).toBe("I0");
  });
});
