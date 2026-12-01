import { useSyncExternalStore } from "react";
import { hasSession, subscribe } from "../auth/keycloak";

/** True while this device holds an M session (re-renders on login, logout, or M ending it). */
export function useSession(): boolean {
  return useSyncExternalStore(subscribe, hasSession, () => false);
}
