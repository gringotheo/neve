import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getStoredTokens, hasSession, subscribe } from "../auth/keycloak";

/** True while this device holds an M session (re-renders on login, logout, or M ending it). */
export function useSession(): boolean {
  return useSyncExternalStore(subscribe, hasSession, () => false);
}

/**
 * Nothing of an account stays in memory once its session ends, signed out here or ended by M:
 * the page doesn't reload, so its cached answers are removed (which also cancels the running ones).
 */
export function useForgetAccount(): void {
  const client = useQueryClient();
  useEffect(
    () =>
      subscribe((dropped) => {
        if (!dropped) return;
        for (const queryKey of [["account"], ["airweb"]]) {
          // Another account already stored (changed in another tab): empty and read again.
          if (getStoredTokens()) void client.resetQueries({ queryKey });
          else client.removeQueries({ queryKey });
        }
        // Changes keep what was typed (phone, address, plate).
        client.getMutationCache().clear();
      }),
    [client]
  );
}
