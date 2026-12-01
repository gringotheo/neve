import { create } from "zustand";
import type { SheetSize } from "../lib/sheetSizes";

/**
 * How much of the map the phone's bottom sheet covers once it has settled: the map frames
 * what the sheet is about in the part left visible; a large sheet counts as medium.
 */
interface SheetFrameState {
  /** px of the map covered by the sheet, at most the medium height; null without a sheet (computer). */
  bottom: number | null;
  size: SheetSize | null;
  setFrame: (bottom: number, size: SheetSize) => void;
}

export const useSheetFrame = create<SheetFrameState>()((set) => ({
  bottom: null,
  size: null,
  setFrame: (bottom, size) => set({ bottom, size }),
}));
