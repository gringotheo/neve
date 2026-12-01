import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { TripPoint } from "../lib/places";
import { safeStorage } from "./safeStorage";

type Saved = Exclude<TripPoint, { kind: "me" }>;

/** The last destinations picked in Itinéraire, newest first. */
export const RECENTS_MAX = 3;

const keyOf = (p: Saved) => (p.kind === "stop" ? `stop:${p.code}` : `${p.kind}:${p.id}`);

/** Adds `p` on top, without a twin, keeping the newest `RECENTS_MAX`. Pure, unit-tested. */
export function pushRecent(list: Saved[], p: Saved): Saved[] {
  return [p, ...list.filter((x) => keyOf(x) !== keyOf(p))].slice(0, RECENTS_MAX);
}

interface RecentsState {
  places: Saved[];
  add: (p: TripPoint) => void;
}

/** On this device only (listed on the privacy page); never sent anywhere. */
export const useRecents = create<RecentsState>()(
  persist(
    (set) => ({
      places: [],
      add: (p) => {
        if (p.kind !== "me") set((s) => ({ places: pushRecent(s.places, p) }));
      },
    }),
    { name: "m_alt_recents", storage: safeStorage }
  )
);
