# Névé

A fast, calm public-transport app for the Grenoble area (SMMAG / M network), as a progressive
web app. Built on M's open data API (`data.mobilites-m.fr`). Not an official M app.

## What it does

- **Carte**: every line in its official colours, stops, car parks, bikes, car-share, scooters,
  traffic and webcams (MapLibre, OpenFreeMap base map). Favourite stops with live departures
  and when to leave.
- **Horaires**: live departures with crowding, line screens and full timetables.
- **Itinéraire**: journeys by transit, bike or on foot, with the route on the map.
- **Compte**: sign in with your M account to see your tickets, profile, discounts and purchases.
  Buying and validating tickets open the official M app.
- French and English, light and dark, installable, works offline with the last data seen.
- Privacy first: no analytics, no tracking, no cookies. Fonts are self-hosted.

## Run it

```bash
# Node 22
npm ci
cp .env.example .env.local   # optional: only the account features need a key
npm run dev                  # http://localhost:5180
```

| Command | What it does |
|---|---|
| `npm test` | Unit + accessibility tests (Vitest, axe) |
| `npm run test:e2e` | Real-browser tests (Playwright, live M data) |
| `npx tsc -b` / `npx eslint .` | Types / lint |
| `npm run build` | Production build in `dist/` |

## Publishing

`.github/workflows/pages.yml` checks every push and publishes `main` on GitHub Pages
(Settings > Pages > Source: GitHub Actions). The account features need the repository secret
`VITE_PMG_APIKEY`; everything else works without it.

## Layout

```
src/
  api/         fetch + response types
  auth/        M sign-in (Keycloak, PKCE) and account clients
  hooks/       data hooks (TanStack Query)
  lib/         pure logic, unit-tested
  components/  shared UI
  screens/     the app's screens
  map/         MapLibre map (lazy-loaded)
  store/       local state (Zustand)
  layout/      the app frame (tab bar, map kept alive behind the tabs)
  styles/      design tokens and CSS
  i18n/        French + English strings
  test/        fixtures copied from real M answers
e2e/           Playwright tests
```

## How it works

- **No server of its own.** The app is static files (GitHub Pages). The browser talks
  directly to M's open API (`data.mobilites-m.fr/api`) and to OpenFreeMap for the base map.
- **Map.** MapLibre GL, loaded after the first screen so the app opens fast. Lines are drawn
  from M's line shapes in their official colours; stops, car parks, bikes, car-share, scooters,
  traffic and webcams are optional layers, fetched only when switched on.
- **Live times.** Departures come from M's real-time stop times and refresh every 30 s while
  the screen is visible. A time that stops updating is marked as such, never shown as live.
- **Journeys.** M's trip planner (`/routers/default/plan`) gives the trips; the app adds the
  live departure of the boarding stop and the bike / walking alternatives.
- **Follow mode ("Démarrer").** The phone's position is asked only on that tap. The app tracks
  which step you are on (walking, waiting, on board, last walk), matches your vehicle by M's trip
  id, and moves the arrival hour with the live times. Your position is never stored, and is
  sent only to M's planner when a trip starts from "Ma position".
- **Offline.** A service worker keeps the app and the last data seen: line shapes for two
  weeks, other M answers for a day (live times always come from the network).
- **Account (optional).** Sign-in uses M's own login (Keycloak, PKCE) and needs
  `VITE_PMG_APIKEY` / `VITE_OIDC_CLIENT_ID` in `.env.local`. Tickets come from Airweb, M's
  ticketing provider; buying and validating open the official M app. Tokens stay on the device.
- **Storage.** Favourites, recent searches and settings live in the browser's local storage.

## Data

- Transport data: M (SMMAG), open data on `data.mobilites-m.fr` under the EUPL licence.
- Base map: OpenFreeMap, data © OpenStreetMap contributors (ODbL).
- Line logos follow M's official geometry.

## Licence

Code: MIT (see `LICENSE`). Transport data stays under M's EUPL licence (above).
