/**
 * **One sheet height for the whole app** (was one height per kind of
 * sheet): Carte, Itinéraire, Horaires and what opens in them (a stop, a line, a trip, a place) all
 * keep the height the user last dragged the sheet to, medium at first. A few moments raise it for
 * a while (search, a line from Horaires, the fiche horaire, a trip: large; Démarrer: medium; an
 * open disruption banner: as high as its message needs);
 * leaving them returns to this height, unless the user dragged meanwhile. Memory only.
 *
 * Also the last height shown, in px: a new screen's sheet starts there and slides to its own, so
 * switching tabs never jumps.
 */
let shared = 1;
let lastPx: number | null = null;

export function sharedSheetHeight(): number {
  return shared;
}

export function setSharedSheetHeight(snap: number) {
  shared = snap;
}

export function lastSheetPx(): number | null {
  return lastPx;
}

export function rememberSheetPx(px: number) {
  lastPx = px;
}

/** Tests start each case at medium, with no sheet shown before. */
export function forgetSheetHeight() {
  shared = 1;
  lastPx = null;
}
