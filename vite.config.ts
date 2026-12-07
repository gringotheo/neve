import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import basicSsl from "@vitejs/plugin-basic-ssl";
import pkg from "./package.json" with { type: "json" };

// Where the app lives on its host: "/" in dev, "/neve/" on GitHub Pages (a project site lives
// under its repository's name). Set by the deploy workflow; everything else reads
// `import.meta.env.BASE_URL` (open-source release, 2026-11-25).
const baseFor = (mode: string) => loadEnv(mode, ".", "BASE_PATH").BASE_PATH || "/";

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  base: baseFor(mode),
  // Shown in Réglages > À propos.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    // GitHub Pages knows only real files: /neve/horaires opened directly gets its 404.html, so
    // that file is the app too (the router then reads the address).
    {
      name: "spa-404",
      apply: "build",
      enforce: "post",
      generateBundle(_, bundle) {
        const page = bundle["index.html"];
        if (page?.type === "asset") this.emitFile({ type: "asset", fileName: "404.html", source: page.source });
      },
    },
    // `npm run dev:phone`: https with a certificate made here, so the iPhone gets a secure
    // context (camera for validating, location) over an SSH tunnel (2026-11-19).
    mode === "phone" && basicSsl(),
    // The PWA plugin is not needed (and only slows down) unit tests.
    mode !== "test" &&
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["favicon.svg", "apple-touch-icon.png"],
        manifest: {
          name: "Névé",
          short_name: "Névé",
          description:
            "Transports de la région grenobloise : carte, départs en temps réel, itinéraires et perturbations.",
          lang: "fr",
          theme_color: "#f3f6f6",
          background_color: "#f3f6f6",
          display: "standalone",
          // "any": the wide layout works sideways too (audit M5, 2026-11-18).
          orientation: "any",
          start_url: baseFor(mode),
          scope: baseFor(mode),
          icons: [
            { src: "icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          ],
        },
        workbox: {
          // The map's worker (.mjs) and the font must be saved with the app: without the worker
          // the map can't start offline at all, not even with the lines already saved.
          globPatterns: ["**/*.{js,mjs,css,html,woff2,svg,png}"],
          // Cache the open transit API so the last known data shows offline.
          runtimeCaching: [
            {
              // Line shapes (0.7 MB) almost never change: the saved copy draws the lines at once,
              // the network refreshes it in the background for the next launch (2026-11-17).
              // Must stay before the general API rule (first match wins).
              urlPattern: /^https:\/\/data\.mobilites-m\.fr\/api\/lines\/poly\b.*/,
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "m-lines",
                expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 14 },
              },
            },
            {
              // Real-time departures never come from the cache: an hour-old answer served as
              // fresh would show old times as live (audit M2, 2026-11-18). Offline, the request
              // fails and the stop keeps its last times, marked as not updated.
              urlPattern: /^https:\/\/data\.mobilites-m\.fr\/api\/routers\/default\/index\/clusters\/[^/]+\/stoptimes\b.*/,
              handler: "NetworkOnly",
            },
            {
              // Live free places in car parks: same reason, an old count must not look live.
              urlPattern: /^https:\/\/data\.mobilites-m\.fr\/api\/dyn\/parking\b.*/,
              handler: "NetworkOnly",
            },
            {
              // A line's whole day (`lib/dayTimetable.ts`): the address names the day, so one saved
              // copy serves that whole day offline. Asked once per line and day.
              urlPattern: /^https:\/\/data\.mobilites-m\.fr\/api\/ficheHoraires\/json\?(?=.*nbTrips=500\b).*/,
              handler: "CacheFirst",
              options: {
                cacheName: "m-day",
                expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 2 },
              },
            },
            {
              urlPattern: /^https:\/\/data\.mobilites-m\.fr\/api\/.*/,
              handler: "NetworkFirst",
              options: {
                cacheName: "m-api",
                networkTimeoutSeconds: 4,
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 },
                plugins: [
                  {
                    // The saved copy carries the time it was saved: an answer with this header came
                    // from the copy (no network), and the app says how old it is.
                    cacheWillUpdate: async ({ response }) => {
                      if (!response || response.status !== 200) return null;
                      const headers = new Headers(response.headers);
                      headers.set("x-saved-at", String(Date.now()));
                      return new Response(await response.blob(), { status: 200, statusText: response.statusText, headers });
                    },
                  },
                ],
              },
            },
            {
              // Base map (OpenFreeMap): style, tiles, fonts, sprites. Reused for 2 weeks.
              urlPattern: /^https:\/\/tiles\.openfreemap\.org\/.*/,
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "map-tiles",
                expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 60 * 24 * 14 },
              },
            },
          ],
        },
      }),
  ],
  server: {
    host: "127.0.0.1",
    port: 5180,
  },
  build: {
    // The map library (MapLibre, ~300 kB gzipped) is one chunk on purpose: it is
    // lazy-loaded after the app frame, so it never delays the first screen.
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    restoreMocks: true,
  },
}));
