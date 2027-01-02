/** The bridge the iPhone app adds to the page. */
interface NativeApp {
  nativePromise?: (plugin: string, method: string, options: Record<string, string>) => Promise<unknown>;
}

/** `undefined` in a browser. */
export function nativeApp(): NativeApp | undefined {
  const app = (window as Window & { Capacitor?: NativeApp }).Capacitor;
  return app?.nativePromise ? app : undefined;
}
