/** The bridge the iPhone app adds to the page; absent in a browser. */
interface NativeApp {
  nativePromise?: (plugin: string, method: string, options: Record<string, string>) => Promise<unknown>;
}

/**
 * In the iPhone app the page runs under the clock, so the clock and battery follow the app's
 * theme, not the phone's: light writing on a dark page ("DARK"), dark on a light one ("LIGHT").
 */
export function setClockStyle(dark: boolean): void {
  const app = (window as Window & { Capacitor?: NativeApp }).Capacitor;
  // Silent if it fails: the clock then keeps the phone's colour.
  app?.nativePromise?.("SystemBars", "setStyle", { style: dark ? "DARK" : "LIGHT" }).catch(() => undefined);
}
