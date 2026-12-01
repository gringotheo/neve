import { create } from "zustand";
import type { UserPosition } from "../map/TransitMap";

/**
 * The user's position, shared by the map (blue dot, re-centre) and the home sheet (nearby
 * stops). Set only after a tap on "Me localiser". Kept in memory only, never saved or sent
 * anywhere (privacy-first): a reload forgets it.
 */
interface PositionState {
  position: UserPosition | null;
  /** Changes each time the user asks to be located, to re-centre the map. */
  request: number;
  /** `recenter: false`: a new position without moving the map (trip search). */
  setPosition: (p: UserPosition, recenter?: boolean) => void;
  /** Follow mode on: the map keeps the dot in view until the user pans it. */
  following: boolean;
  /** Where the follow mode draws the dot: on the line while on board (null = `position`). */
  followDot: UserPosition | null;
  setFollow: (following: boolean, followDot?: UserPosition | null) => void;
  /** Follow mode: metres per second over the last fixes, null until known. */
  speed: number | null;
  setSpeed: (speed: number | null) => void;
}

export const usePosition = create<PositionState>()((set) => ({
  position: null,
  request: 0,
  setPosition: (position, recenter = true) => set((s) => ({ position, request: recenter ? s.request + 1 : s.request })),
  following: false,
  followDot: null,
  setFollow: (following, followDot = null) => set({ following, followDot }),
  speed: null,
  setSpeed: (speed) => set({ speed }),
}));
