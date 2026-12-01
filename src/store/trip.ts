import { create } from "zustand";
import type { TripPoint } from "../lib/places";
import type { TripSummary } from "../lib/trips";

/**
 * The trip being planned (Itinéraire tab). From = the user's position by default, resolved only
 * when a search starts. Memory only: never saved or sent anywhere but M.
 */
/** When to travel: now, or leave at / arrive by a chosen day and minute (Grenoble wall clock). */
export type TripWhen = { kind: "now" } | { kind: "depart" | "arrive"; date: string; minutes: number };

interface TripState {
  from: TripPoint | null;
  to: TripPoint | null;
  setFrom: (p: TripPoint | null) => void;
  setTo: (p: TripPoint | null) => void;
  swap: () => void;
  /** The trip open in detail, drawn on the map (null when none is open). */
  drawn: TripSummary | null;
  setDrawn: (t: TripSummary | null) => void;
  /** Part 4: leave at / arrive by, a date. Bike and walk are the trip
   * sheet's "Ou" line (it replaced a bike toggle). */
  when: TripWhen;
  setWhen: (w: TripWhen) => void;
  /** The trip being followed after "Démarrer", frozen: the list keeps refreshing under it. */
  following: TripSummary | null;
  setFollowing: (t: TripSummary | null) => void;
  /** The Itinéraire tab's last query ("?trajet=0&suivi=1", "" = the list): the tab bar reopens
   * it, so leaving the tab mid-trip never drops the followed trip. */
  lastSearch: string;
  setLastSearch: (s: string) => void;
}

export const useTrip = create<TripState>()((set) => ({
  from: { kind: "me" },
  to: null,
  setFrom: (from) => set({ from }),
  setTo: (to) => set({ to }),
  swap: () => set((s) => ({ from: s.to, to: s.from })),
  drawn: null,
  setDrawn: (drawn) => set({ drawn }),
  when: { kind: "now" },
  setWhen: (when) => set({ when }),
  following: null,
  setFollowing: (following) => set({ following }),
  lastSearch: "",
  setLastSearch: (lastSearch) => set({ lastSearch }),
}));

// Development only: lets the real-browser tests set a time without driving the wheel picker.
if (import.meta.env.DEV) (window as unknown as { __mAltTrip?: typeof useTrip }).__mAltTrip = useTrip;

