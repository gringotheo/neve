import { nativeApp } from "./nativeApp";

/**
 * In the iPhone app the page runs under the clock, so the clock and battery follow the app's
 * theme, not the phone's: light writing on a dark page ("DARK"), dark on a light one ("LIGHT").
 */
export function setClockStyle(dark: boolean): void {
  // Silent if it fails: the clock then keeps the phone's colour.
  nativeApp()?.nativePromise?.("SystemBars", "setStyle", { style: dark ? "DARK" : "LIGHT" }).catch(() => undefined);
}
