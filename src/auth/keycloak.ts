// Authorization Code + PKCE flow against the Passmobilite Keycloak realm.
// No client secret (public SPA client).
// Tokens stay on the device until "Se déconnecter"; the access token
// is refreshed on demand with the refresh token. PKCE hashes with lib/sha256 (no crypto.subtle,
// which plain http lacks: the phone test runs on http).

import { OIDC } from "../config";
import { base64url, pkceChallenge } from "../lib/sha256";
import { forgetSavedTickets } from "../lib/savedTickets";
import { goTo } from "../lib/goTo";
import { useConnection } from "../store/connection";

const STORE_KEY = "m_tokens";
const VERIFIER_KEY = "m_pkce_verifier";
const STATE_KEY = "m_oauth_state";
// Set while M has not confirmed a sign-out: nothing personal, a random mark.
const UNCONFIRMED_KEY = "m_logout_unconfirmed";

export interface Tokens {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_at: number; // epoch ms
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in: number;
}

// localStorage can throw (private mode, storage blocked): login then just doesn't stick.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}
function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

/** Random URL-safe string (getRandomValues works on plain http too). */
function randomString(bytes = 48): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return base64url(arr);
}

/** The Keycloak login URL for a fresh PKCE pair (saved for the callback). */
export function buildLoginUrl(): string {
  const verifier = randomString(); // 64 chars, RFC 7636 wants 43–128
  const state = randomString(24);
  write(VERIFIER_KEY, verifier);
  write(STATE_KEY, state);
  const q = new URLSearchParams({
    client_id: OIDC.clientId,
    response_type: "code",
    scope: OIDC.scope,
    redirect_uri: OIDC.redirectUri,
    state,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: "S256",
  });
  // M may still have the old session open: it must ask for the password.
  if (read(UNCONFIRMED_KEY)) q.set("prompt", "login");
  return `${OIDC.authEndpoint}?${q.toString()}`;
}

/** Kick off login: send the browser to Keycloak. */
export function login(): void {
  sessionNumber++; // a logout still running must not send the rider elsewhere now
  goTo(buildLoginUrl());
}

export class AuthError extends Error {
  /** "denied" = the user cancelled on M's page; "failed" = anything else. */
  readonly kind: "denied" | "failed";
  constructor(kind: "denied" | "failed", message: string) {
    super(message);
    this.kind = kind;
    this.name = "AuthError";
  }
}

// React StrictMode runs effects twice in dev: a code can only be exchanged once, so the
// second call reuses the first one's promise.
let pendingCallback: { search: string; promise: Promise<Tokens> } | null = null;

/** Handle the redirect back (`?code=&state=` in `search`): exchange the code for tokens. */
export function handleCallback(search: string): Promise<Tokens> {
  if (pendingCallback?.search === search) return pendingCallback.promise;
  const promise = exchange(search);
  pendingCallback = { search, promise };
  return promise;
}

async function exchange(search: string): Promise<Tokens> {
  const params = new URLSearchParams(search);
  const error = params.get("error");
  if (error) throw new AuthError(error === "access_denied" ? "denied" : "failed", error);
  const code = params.get("code");
  const returnedState = params.get("state");
  const expectedState = read(STATE_KEY);
  const verifier = read(VERIFIER_KEY);
  if (!code) throw new AuthError("failed", "No authorization code in callback");
  if (!returnedState || returnedState !== expectedState)
    throw new AuthError("failed", "OAuth state mismatch");
  if (!verifier) throw new AuthError("failed", "Missing PKCE verifier");

  const res = await fetch(OIDC.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: OIDC.clientId,
      code,
      redirect_uri: OIDC.redirectUri,
      code_verifier: verifier,
    }),
  });
  remove(VERIFIER_KEY);
  remove(STATE_KEY);
  if (!res.ok) throw new AuthError("failed", `Token exchange failed: ${res.status}`);
  const tokens = persist((await res.json()) as TokenResponse);
  remove(UNCONFIRMED_KEY);
  return tokens;
}

// Screens follow the session through `subscribe` (useSession): logging in, out, or M ending it.
/** `dropped`: the session that was here is gone, with everything read under it. */
type Listener = (dropped: boolean) => void;
const listeners = new Set<Listener>();
export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
function notify(dropped = false): void {
  for (const fn of listeners) fn(dropped);
}

function persist(data: TokenResponse): Tokens {
  const tokens: Tokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    id_token: data.id_token,
    expires_at: Date.now() + data.expires_in * 1000,
  };
  write(STORE_KEY, JSON.stringify(tokens));
  notify();
  return tokens;
}

export function getStoredTokens(): Tokens | null {
  const raw = read(STORE_KEY);
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Partial<Tokens>;
    return typeof t.access_token === "string" && typeof t.expires_at === "number"
      ? (t as Tokens)
      : null;
  } catch {
    return null;
  }
}

// Moves on when a session is dropped, so what was asked for under it is not kept or written back.
let sessionNumber = 0;

/**
 * Call before asking M for something on the rider's behalf: the answer is only ours to use while
 * this still says true (same session, still on this device).
 */
export function sessionGuard(): () => boolean {
  const asked = sessionNumber;
  return () => asked === sessionNumber && read(STORE_KEY) !== null;
}

let pendingRefresh: Promise<string | null> | null = null;

/**
 * A valid access token, refreshed if it expires within 30 s. Null = logged out (no tokens, or
 * M refused the refresh token: the session ended on M's side, so the local tokens are dropped).
 */
export function getAccessToken(): Promise<string | null> {
  const t = getStoredTokens();
  if (!t) return Promise.resolve(null);
  if (Date.now() < t.expires_at - 30_000) return Promise.resolve(t.access_token);
  if (!t.refresh_token) {
    forgetTokens();
    return Promise.resolve(null);
  }
  if (pendingRefresh) return pendingRefresh;
  const running: Promise<string | null> = refresh(t.refresh_token).finally(() => {
    if (pendingRefresh === running) pendingRefresh = null;
  });
  pendingRefresh = running;
  return running;
}

async function refresh(refreshToken: string): Promise<string | null> {
  const stillOurs = sessionGuard();
  let res: Response;
  try {
    res = await fetch(OIDC.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: OIDC.clientId,
        refresh_token: refreshToken,
      }),
    });
  } catch (e) {
    if (!stillOurs()) return null;
    // Offline: keep the tokens, the next try may work.
    throw new AuthError("failed", e instanceof Error ? e.message : "network");
  }
  if (!stillOurs()) return null;
  if (!res.ok) {
    forgetTokens();
    return null;
  }
  const data = (await res.json()) as TokenResponse;
  if (!stillOurs()) return null;
  // The logout page needs the id token, which a refresh answer may leave out.
  return persist({ ...data, id_token: data.id_token ?? getStoredTokens()?.id_token }).access_token;
}

/** Lets go of the session held in memory. The storage is the caller's business. */
function dropSession(): void {
  sessionNumber++;
  pendingRefresh = null;
  pendingCallback = null;
  notify(true);
}

/** Drop the tokens on this device only. */
export function forgetTokens(): void {
  remove(STORE_KEY);
  // The tickets kept for offline use go with the session.
  forgetSavedTickets();
  dropSession();
}

/** The account stored tokens belong to (`sub`), or null if it can't be read. */
function accountOf(raw: string): string | null {
  try {
    const t = JSON.parse(raw) as Tokens;
    const claims = (t.id_token ?? t.access_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { sub } = JSON.parse(atob(claims)) as { sub?: unknown };
    return typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}

// Another tab signed out or changed account. It has already written the storage, which may hold
// the next account by now, so only memory is cleared. A plain token refresh there changes nothing.
window.addEventListener("storage", (e) => {
  if (e.key !== null && e.key !== STORE_KEY) return;
  if (e.key !== null && e.newValue !== null) {
    const before = e.oldValue === null ? null : accountOf(e.oldValue);
    const after = accountOf(e.newValue);
    if (before === null || after === null || before === after) return;
  }
  dropSession();
});

const LOGOUT_TIMEOUT_MS = 5_000;

/** Ends the session on M's side without leaving the page. Only "ended" is a confirmation. */
async function endSession(refreshToken: string): Promise<"ended" | "refused" | "failed" | "timeout"> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LOGOUT_TIMEOUT_MS);
  try {
    const res = await fetch(OIDC.logoutEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: OIDC.clientId, refresh_token: refreshToken }),
      // Still sent if the app is closed right after the tap.
      keepalive: true,
      signal: ctrl.signal,
    });
    return res.ok ? "ended" : "refused";
  } catch {
    return ctrl.signal.aborted ? "timeout" : "failed";
  } finally {
    clearTimeout(timer);
  }
}

/** M's pages would not load: going there would leave the rider on a dead page. */
const knownOffline = () => navigator.onLine === false || useConnection.getState().offline;

/** M's own logout page, which comes back to Compte. It needs the id token to do so. */
function leaveForLogoutPage(idToken: string | undefined): void {
  if (!idToken) return;
  const q = new URLSearchParams({
    client_id: OIDC.clientId,
    id_token_hint: idToken,
    post_logout_redirect_uri: `${window.location.origin}${import.meta.env.BASE_URL}titres`,
  });
  goTo(`${OIDC.logoutEndpoint}?${q.toString()}`);
}

/**
 * Log out: drop the tokens at once, then end the session on M's side too, in the background. Until
 * M confirms, the next sign-in asks for the password. If M refuses, or the call fails while online,
 * or there is no refresh token to send, go through M's logout page, unless the rider has moved on
 * in the meantime: a tap or a key, signing in again, or another page.
 */
export function logout(): void {
  const t = getStoredTokens();
  forgetTokens();
  if (!t) return;
  const mark = randomString(8);
  write(UNCONFIRMED_KEY, mark);
  if (!t.refresh_token) {
    if (!knownOffline()) leaveForLogoutPage(t.id_token);
    return;
  }
  const asked = sessionNumber;
  const from = window.location.pathname;
  // A tap or a key counts too: beside the panel, the map is used without changing page.
  let used = false;
  const watch = new AbortController();
  for (const type of ["pointerdown", "keydown"])
    window.addEventListener(type, () => (used = true), { capture: true, signal: watch.signal });
  void endSession(t.refresh_token).then((outcome) => {
    watch.abort();
    if (outcome === "ended") {
      // A later sign-out has its own mark, still to be confirmed.
      if (read(UNCONFIRMED_KEY) === mark) remove(UNCONFIRMED_KEY);
      return;
    }
    if (outcome === "timeout" || (outcome === "failed" && knownOffline())) return;
    const movedOn =
      used || asked !== sessionNumber || getStoredTokens() !== null || window.location.pathname !== from;
    if (!movedOn) leaveForLogoutPage(t.id_token);
  });
}

/** Has a session on this device (the access token may need a refresh). */
export function hasSession(): boolean {
  const t = getStoredTokens();
  return !!t && (!!t.refresh_token || Date.now() < t.expires_at);
}
