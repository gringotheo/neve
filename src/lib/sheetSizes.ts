/**
 * The three heights of every bottom sheet. The content has one layout at
 * every height (like Apple / Google Maps): growing the sheet only shows more,
 * so nothing here is read by the content; the map uses the size to frame what the sheet is about.
 */
export type SheetSize = "small" | "medium" | "large";

export const SHEET_SIZES: readonly SheetSize[] = ["small", "medium", "large"];

/** Heights in px of the area above the tab bar (774 px on a 390×844 phone = 21 / 40 / 88 %). */
export const SHEET_PX = { small: 160, medium: 310, large: 681 } as const;
/** Caps on short screens (iPhone SE: medium 298, large 525). */
export const SHEET_CAP = { small: 0.5, medium: 0.5, large: 0.88 } as const;

/** The three heights in px for an area `h` px tall. */
export function sheetHeights(h: number): number[] {
  return SHEET_SIZES.map((s) => Math.floor(Math.min(SHEET_PX[s], h * SHEET_CAP[s])));
}
