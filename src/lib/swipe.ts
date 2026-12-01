/**
 * Horizontal swipe on the fiche horaire: left = later departures,
 * right = earlier, like the ‹ › buttons. Pure decision, unit-tested; the hook does the DOM.
 */

/** A move this far sideways (px) on release pages; less springs back. */
export const SWIPE_PAGE = 48;
/** Before this (px) nothing is decided: a tap or a tiny wobble stays a tap. */
export const SWIPE_START = 10;

/** Is this move a sideways swipe (vs a vertical scroll)? Decided once, at the start. */
export function isSideways(dx: number, dy: number): boolean | null {
  if (Math.hypot(dx, dy) < SWIPE_START) return null; // not yet
  return Math.abs(dx) > Math.abs(dy) * 1.5;
}

/** On release: "later" (finger went left), "earlier" (right), or null (spring back). */
export function swipeResult(dx: number, canEarlier: boolean, canLater: boolean): "earlier" | "later" | null {
  if (dx <= -SWIPE_PAGE && canLater) return "later";
  if (dx >= SWIPE_PAGE && canEarlier) return "earlier";
  return null;
}

/** How far the card follows the finger: half the move, softer at the end, never past 72 px. */
export function follow(dx: number, allowed: boolean): number {
  const k = allowed ? 0.5 : 0.15; // nothing that way: it barely moves (a "wall")
  const v = dx * k;
  return Math.sign(v) * Math.min(Math.abs(v), 72);
}
