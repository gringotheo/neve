import { createContext } from "react";

/**
 * Lets something in a sheet's content that opens in place (a disruption banner) ask the sheet to
 * rise until all of it shows. Returns the release, to call once it closes (`closed`: by the user,
 * the content goes back where it was) or leaves the page.
 * Null outside a bottom sheet (the wide layout): nothing to do there.
 */
export const SheetRaise = createContext<((el: Element) => (closed?: boolean) => void) | null>(null);
