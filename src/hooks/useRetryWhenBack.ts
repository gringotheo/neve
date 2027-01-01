import { useCallback, useEffect, useRef } from "react";
import { askIfMAnswers } from "../api/client";
import { savedAtOf } from "../lib/savedCopy";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { PmgError } from "../auth/pmg";
import { AuthError } from "../auth/keycloak";
import { useConnection } from "../store/connection";

/** No answer at all (offline, or the session couldn't be renewed for lack of network). */
export function noNetwork(e: unknown): boolean {
  return (e instanceof PmgError && e.status === 0) || (e instanceof AuthError && e.kind === "failed");
}

/** At most one retry per this gap: a server that stays down while others answer isn't hammered. */
const MIN_GAP_MS = 10_000;

/**
 * While `needed` (the screen shows something kept from when there was no network), runs `retry`
 * as soon as the network is back: when any request answers live again, or when the phone says
 * it is online (so a screen recovers even if nothing else in the app is asking M).
 * `retry` must be stable (a query's `refetch`, or a `useCallback`).
 */
export function useRetryWhenBack(needed: boolean, retry: () => void): void {
  const offline = useConnection((s) => s.offline);
  const last = useRef(0);
  useEffect(() => {
    if (!needed) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      last.current = Date.now();
      retry();
    };
    const soon = () => {
      clearTimeout(timer);
      const wait = last.current + MIN_GAP_MS - Date.now();
      if (wait <= 0) run();
      else timer = setTimeout(run, wait);
    };
    if (!offline) soon();
    const back = () => {
      if (useConnection.getState().offline) soon();
    };
    window.addEventListener("online", back);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", back);
    };
  }, [needed, offline, retry]);
}

/**
 * Loads these queries again once the network is back, when `failed` (one of them couldn't load
 * for lack of network): only the ones in error, only while they are on screen.
 */
export function useReloadWhenBack(keys: readonly QueryKey[], failed: boolean): void {
  const queryClient = useQueryClient();
  const keyList = JSON.stringify(keys);
  const reload = useCallback(() => {
    for (const queryKey of JSON.parse(keyList) as QueryKey[]) {
      void queryClient.refetchQueries({ queryKey, type: "active", predicate: (q) => q.state.status === "error" });
    }
  }, [queryClient, keyList]);
  useRetryWhenBack(failed, reload);
}

/** While "Hors ligne" shows, how often the app checks whether M answers again. */
const CHECK_EVERY_MS = 30_000;

const askM = () => void askIfMAnswers().catch(() => undefined);

/**
 * Once for the whole app. While it says "Hors ligne", asks M one tiny question when the phone
 * says it is online and every 30 s (at most once per 10 s): the first answer clears "Hors ligne"
 * everywhere, and the screens' own retries follow. Without it, a screen already showing saved
 * data asked M nothing, so the note stayed until another page was opened. A tunnel or a Wi-Fi
 * without internet never says "online": the 30 s check covers them.
 * Once M answers, what is on screen from the saved copy is asked again, so old times go too.
 */
export function useCheckWhenOffline(check: () => void = askM): void {
  const offline = useConnection((s) => s.offline);
  const queryClient = useQueryClient();
  const last = useRef(0);
  const wasOffline = useRef(offline);

  useEffect(() => {
    if (!offline) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      last.current = Date.now();
      check();
    };
    const soon = () => {
      clearTimeout(timer);
      const wait = last.current + MIN_GAP_MS - Date.now();
      if (wait <= 0) run();
      else timer = setTimeout(run, wait);
    };
    const every = setInterval(soon, CHECK_EVERY_MS);
    window.addEventListener("online", soon);
    return () => {
      clearTimeout(timer);
      clearInterval(every);
      window.removeEventListener("online", soon);
    };
  }, [offline, check]);

  useEffect(() => {
    if (wasOffline.current && !offline) {
      void queryClient.refetchQueries({ type: "active", predicate: (q) => savedAtOf(q.state.data) !== undefined });
    }
    wasOffline.current = offline;
  }, [offline, queryClient]);
}
