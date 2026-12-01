import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "./safeStorage";
import { moveItem } from "../lib/reorder";

interface FavoritesState {
  stops: string[]; // cluster codes
  lines: string[]; // route ids
  toggleStop: (code: string) => void;
  toggleLine: (id: string) => void;
  /** Favourites edit mode: the stop at `from` goes to `to`, the rest follow. */
  moveStop: (from: number, to: number) => void;
  hasStop: (code: string) => boolean;
  hasLine: (id: string) => boolean;
}

export const useFavorites = create<FavoritesState>()(
  persist(
    (set, get) => ({
      stops: [],
      lines: [],
      toggleStop: (code) =>
        set((s) => ({
          stops: s.stops.includes(code)
            ? s.stops.filter((c) => c !== code)
            : [...s.stops, code],
        })),
      toggleLine: (id) =>
        set((s) => ({
          lines: s.lines.includes(id)
            ? s.lines.filter((l) => l !== id)
            : [...s.lines, id],
        })),
      moveStop: (from, to) => set((s) => ({ stops: moveItem(s.stops, from, to) })),
      hasStop: (code) => get().stops.includes(code),
      hasLine: (id) => get().lines.includes(id),
    }),
    { name: "m_favorites", storage: safeStorage }
  )
);
