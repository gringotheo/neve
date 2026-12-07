// Authorization Code + PKCE flow against the Passmobilite Keycloak realm.
// No client secret (public SPA client).
// Tokens stay on the device until "Se déconnecter"; the access token
// is refreshed on demand with the refresh token. PKCE hashes with lib/sha256 (no crypto.subtle,
// which plain http lacks: the phone test runs on http).

import { OIDC } from "../config";
import { base64url, pkceChallenge } from "../lib/sha256";
import { forgetSavedTickets } from "../lib/savedTickets";

const STORE_KEY = "m_tokens";
const VERIFIER_KEY = "m_pkce_verifier";
const STATE_KEY = "m_oauth_state";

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
  return `${OIDC.authEndpoint}?${q.toString()}`;
}

/** Kick off login: send the browser to Keycloak. */
export function login(): void {
  window.location.assign(buildLoginUrl());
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
  return persist((await res.json()) as TokenResponse);
}

// Screens follow the session through `subscribe` (useSession): logging in, out, or M ending it.
const listeners = new Set<() => void>();
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
function notify(): void {
  for (const fn of listeners) fn();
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
  pendingRefresh ??= refresh(t.refresh_token).finally(() => {
    pendingRefresh = null;
  });
  return pendingRefresh;
}

async function refresh(refreshToken: string): Promise<string | null> {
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
    // Offline: keep the tokens, the next try may work.
    throw new AuthError("failed", e instanceof Error ? e.message : "network");
  }
  if (!res.ok) {
    forgetTokens();
    return null;
  }
  return persist((await res.json()) as TokenResponse).access_token;
}

/** Drop the tokens on this device only. */
export function forgetTokens(): void {
  remove(STORE_KEY);
  // The tickets kept for offline use go with the session.
  forgetSavedTickets();
  notify();
}

/**
 * Log out: drop the tokens, then end the session on M's side too (so the next login asks for
 * the password again) and come back to Titres.
 */
export function logout(): void {
  const t = getStoredTokens();
  forgetTokens();
  if (t?.id_token) {
    const q = new URLSearchParams({
      client_id: OIDC.clientId,
      id_token_hint: t.id_token,
      post_logout_redirect_uri: `${window.location.origin}${import.meta.env.BASE_URL}titres`,
    });
    window.location.assign(`${OIDC.logoutEndpoint}?${q.toString()}`);
  }
}

/** Has a session on this device (the access token may need a refresh). */
export function hasSession(): boolean {
  const t = getStoredTokens();
  return !!t && (!!t.refresh_token || Date.now() < t.expires_at);
}
