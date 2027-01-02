// Client for the pmgback ticketing/account backend.
// Requires BOTH a Keycloak access token (the logged-in user) AND the x-apikey the DSI
// authorised (VITE_PMG_APIKEY). pmgback checks the key before the path: without it, every
// path answers 401 "Failed to resolve API Key" (checked with curl).

import { AIRWEB, PMG } from "../config";
import { REQUEST_TIMEOUT_MS } from "../api/client";
import { getAccessToken, sessionGuard, subscribe } from "./keycloak";
import { noteLiveAnswer, noteNoNetwork } from "../store/connection";

export class PmgError extends Error {
  /** 0 = no answer (offline or timed out). */
  readonly status: number;
  /** pmgback's own error number when it sends one (412 + 9001 = "phone cannot be deleted"). */
  readonly code: number | string | null;
  constructor(status: number, message: string, code: number | string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "PmgError";
  }
}

export const hasPmgKey = (): boolean => PMG.apiKey !== "";

interface SendInit {
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** A JSON body (address, list of trip ids), or a multipart form (student proof, as M's site
   * sends it); none = no body. */
  body?: unknown;
}

/** A JSON answer from one of M's account servers with the user's token (GET unless told). */
async function accountFetch<T>(url: string, extraHeaders: Record<string, string>, init: SendInit = { method: "GET" }): Promise<T> {
  const stillOurs = sessionGuard();
  const signedOut = () => new PmgError(401, "Signed out");
  const token = await getAccessToken();
  if (!token) throw new PmgError(401, "Not logged in");

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  // Signing out stops what is still running.
  const unsubscribe = subscribe(() => {
    if (!stillOurs()) ctrl.abort();
  });
  let res: Response;
  try {
    const form = typeof FormData !== "undefined" && init.body instanceof FormData;
    const json = init.body !== undefined && !form;
    res = await fetch(url, {
      method: init.method,
      signal: ctrl.signal,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(json ? { "Content-Type": "application/json" } : {}),
        ...extraHeaders,
      },
      // A form sets its own multipart Content-Type (with the boundary).
      body: form ? (init.body as FormData) : json ? JSON.stringify(init.body) : undefined,
    });
  } catch (e) {
    if (!stillOurs()) throw signedOut();
    noteNoNetwork();
    throw new PmgError(0, e instanceof Error ? e.message : "network");
  } finally {
    clearTimeout(timer);
    unsubscribe();
  }
  // An answer, whatever it says: the network is back.
  noteLiveAnswer();
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    let code: number | string | null = null;
    try {
      const j = (await res.json()) as { fault?: { faultstring?: string }; message?: string; code?: number | string };
      code = typeof j.code === "number" || typeof j.code === "string" ? j.code : null;
      message = j.fault?.faultstring ?? j.message ?? (code !== null ? String(code) : message);
    } catch {
      /* not JSON */
    }
    throw new PmgError(res.status, message, code);
  }
  // pmgback answers some reads with 200 and an empty body (`/v1/payment/me/info` with no card,
  // seen live): that is "nothing", not an error.
  const text = res.status === 204 ? "" : await res.text();
  // Too late: nothing of the old account is handed on.
  if (!stillOurs()) throw signedOut();
  if (!text.trim()) return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new PmgError(res.status, "Not JSON");
  }
}

/** pmgback (M's account server): needs the token AND the x-apikey. */
export function pmgFetch<T>(path: string): Promise<T> {
  if (!hasPmgKey()) return Promise.reject(new PmgError(401, "Missing VITE_PMG_APIKEY"));
  return accountFetch<T>(`${PMG.baseUrl}${path}`, { "x-apikey": PMG.apiKey });
}

/**
 * A change on pmgback (the DSI's written OK). Values go in the query string
 * exactly as M's own site sends them; `body` only where M sends one.
 */
export function pmgSend<T = unknown>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  params: Record<string, string> = {},
  body?: unknown
): Promise<T> {
  if (!hasPmgKey()) return Promise.reject(new PmgError(401, "Missing VITE_PMG_APIKEY"));
  const q = new URLSearchParams(params).toString();
  return accountFetch<T>(`${PMG.baseUrl}${path}${q ? `?${q}` : ""}`, { "x-apikey": PMG.apiKey }, { method, body });
}

/** Airweb (M's ticketing provider, the tickets): the token only. */
export function airwebFetch<T>(path: string): Promise<T> {
  return accountFetch<T>(`${AIRWEB.baseUrl}${path}`, {});
}
