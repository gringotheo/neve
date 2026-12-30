// Shared by the specs (screens.ts, families.ts, press-own.spec.ts) and by e2e/tools/probe.setup.mjs:
// data every browser check needs, set up from the real-response fixtures in src/test. One place,
// so a screen test, a press test and a manual probe all see the same page.
import type { Page } from "@playwright/test";
import { AIRWEB_PASS, AIR_GRENOBLE, PLAN, apiFetch, stopTimes } from "../src/test/fixtures";
import { mockAccount } from "./mockAccount";

export { mockAccount };

/** Favourites for tests that need home cards and "Mes lignes" (storage can't be set by the engines). */
export async function seedFavourites(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("m_favorites", JSON.stringify({ state: { stops: ["SEM:GENVH"], lines: ["SEM:A"] }, version: 0 }))
  );
}

/** Signed in with the one real-shaped pass. */
export const mockSignedIn = (page: Page) => mockAccount(page, [AIRWEB_PASS]);

/** Grenoble's air quality, so the home row shows at any hour. */
export async function mockAir(page: Page) {
  await page.route("https://data.mobilites-m.fr/api/dyn/indiceAtmoCommunal/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(AIR_GRENOBLE) })
  );
}

/** Victor Hugo's stop times request (one regex, shared with the live-refresh screen). */
export const STOPTIMES_URL = /\/clusters\/SEM%3AGENVH\/stoptimes/;

/** Victor Hugo's departures. M's live answer is an empty list at night, which hides every row. */
export async function mockStop(page: Page) {
  await page.route(STOPTIMES_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(stopTimes(Date.now() / 1000)) })
  );
}

export async function seedFavouritesAndStop(page: Page) {
  await seedFavourites(page);
  await mockStop(page);
}

/** Answers from the fixtures for only these paths; everything else goes on to M's API. */
async function mockFromFixtures(page: Page, paths: string[]) {
  const answer = apiFetch();
  await page.route(/data\.mobilites-m\.fr\/api\//, async (route) => {
    const url = route.request().url();
    if (!paths.some((p) => url.includes(p))) return route.fallback();
    const res = await answer(url);
    return route.fulfill({ status: 200, contentType: "application/json", body: await res.text() });
  });
}

/** Current disruptions (the ⚠ on badges): live data that changes by the hour. */
export const mockEvents = (page: Page) => mockFromFixtures(page, ["/dyn/evt/json"]);

/** A line's screen: its disruptions and its timetable (the fiche) answer the same at any hour. */
export const mockLine = (page: Page) => mockFromFixtures(page, ["/dyn/evt/json", "/ficheHoraires/json"]);

/** Citiz stations and cars: live, a station can have no car, and then its card draws no list. */
export const mockCitiz = (page: Page) => mockFromFixtures(page, ["/gbfs/citiz_grenoble/"]);

/** Itinéraire with a trip answered: the planner is mocked, the stop search is the live one. */
export async function mockTrips(page: Page) {
  await page.route(/\/routers\/default\/plan/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ plan: { itineraries: PLAN } }) })
  );
}

/** From and To picked through the page (they live in memory only), then the trip list. */
export async function findTrips(page: Page) {
  await page.goto("/itineraire");
  const from = page.getByRole("searchbox", { name: "Départ" });
  await from.click();
  await from.fill("victor hugo");
  await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
  const to = page.getByRole("searchbox", { name: "Arrivée" });
  await to.click();
  await to.fill("bibliotheque universitaire droit");
  await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
  await page.locator(".trip-card").first().waitFor({ timeout: 20_000 });
}
