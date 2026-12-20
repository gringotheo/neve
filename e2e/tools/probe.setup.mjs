// This file belongs to the project (seeded once, never overwritten by the kit).
// probe.mjs (plain node) and press-families.spec.ts (Playwright) call setup() before opening the
// page. It reuses the mocks the specs use (e2e/mocks.ts, from the real-response fixtures in
// src/test), so a probe shows the same page the tests see.
//   --signed-in            the account with one pass
//   --favourites 1         Victor Hugo + line A as favourites (home cards, "Mes lignes")
//   --lang fr|en           app language (settings store)
//   --now 2023-09-30T10:00 the page clock starts there (longest date label: "sam. 30 sept.")
//   --stop 1 / --air 1     Victor Hugo's departures / Grenoble's air quality from the fixtures
import { createServer } from "vite";

let loaded;
let viteServer;

/**
 * Playwright imports TypeScript itself; plain node can't, so there the mocks go through Vite's
 * server-side loader (no browser, no HMR).
 */
async function mocks() {
  if (loaded) return loaded;
  try {
    loaded = await import("../mocks.ts");
  } catch (e) {
    // Plain node can't load .ts; any other failure is a real error.
    if (e?.code !== "ERR_UNKNOWN_FILE_EXTENSION") throw e;
    viteServer = await createServer({
      configFile: false,
      logLevel: "silent",
      appType: "custom",
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
    });
    loaded = await viteServer.ssrLoadModule(new URL("../mocks.ts", import.meta.url).pathname);
  }
  return loaded;
}

export async function setup({ page, signedIn, options }) {
  const m = await mocks();
  if (signedIn) await m.mockSignedIn(page);
  if (options.favourites) await m.seedFavourites(page);
  if (options.stop) await m.mockStop(page);
  if (options.air) await m.mockAir(page);
  if (options.lang) {
    await page.addInitScript((language) => localStorage.setItem("m_alt_settings", JSON.stringify({ state: { language }, version: 0 })), options.lang);
  }
  if (options.now) await page.clock.install({ time: new Date(options.now) });
}

/** Nothing calls this: probe.mjs ends with process.exit and a Playwright worker exits on its own. */
export async function closeMocks() {
  await viteServer?.close();
}
