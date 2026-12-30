// Every screen of the app, for the screenshot run (/verify) and the layout-shift test.
// This file belongs to the project: add a screen the day it's built, and the states it can
// change on its own (no user input). Kit engines that read it: screenshots.spec.ts,
// no-layout-shift.spec.ts.
import type { Page } from "@playwright/test";
import { AIRWEB_CARNET, AIRWEB_EXPIRED, AIRWEB_PASS, AIRWEB_UNUSED, stopTimes } from "../src/test/fixtures";
import type { AirwebTicket } from "../src/api/types";
import { STOPTIMES_URL, mockAccount, mockEvents, mockLine, mockSignedIn, mockStop, seedFavouritesAndStop } from "./mocks";

export type StateFlip = {
  name: string;
  /** Runs before the page loads (e.g. hold the API so the loading state shows). */
  before?: (page: Page) => Promise<unknown>;
  /** The change itself, with no user input (go offline, release the API, a live refresh). */
  flip: (page: Page) => Promise<unknown>;
};

export type Screen = {
  name: string;
  path: string;
  /** Wait until the screen is ready (data drawn). Default: network idle. */
  ready?: (page: Page) => Promise<unknown>;
  /** States that change on their own. Default: offline then back online. */
  states?: StateFlip[];
  /** Sizes to run at (keys of SIZES). Default: the engine's LAYOUT_SIZES. */
  sizes?: string[];
  /** The element from which the page may grow: it and what is below may change, nothing above moves. */
  growsBelow?: string;
};

/** Sizes the project checks. "phone" is always shot; the others for changed screens. */
export const SIZES: Record<string, { width: number; height: number }> = {
  phone: { width: 390, height: 844 },
  computer: { width: 1440, height: 900 },
  "small-phone": { width: 375, height: 667 },
  "smallest-phone": { width: 360, height: 640 },
};

/** The main blocks whose boxes must not move on a state change. Mark extra ones `data-block`. */
export const BLOCKS = "main > *, [data-block]";

// Ready-made state flips.
export const offline: StateFlip = {
  name: "offline",
  flip: async (page) => {
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  },
};
export const backOnline: StateFlip = {
  name: "back online",
  before: async (page) => page.context().setOffline(false),
  flip: async (page) => {
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.waitForTimeout(300);
    await page.context().setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
  },
};
/** Loading → data: holds requests matching `url` until the flip releases them. */
export function loadingToData(url: string | RegExp): StateFlip {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  return {
    name: `loading → data (${url})`,
    before: (page) => page.route(url, async (route) => { await gate; await route.continue(); }),
    flip: async () => release(),
  };
}

const signedIn = mockSignedIn;

/** A state that first needs the page set up (sign-in, favourites) before it loads. */
const after = (setup: (page: Page) => Promise<unknown>, state: StateFlip): StateFlip => ({
  ...state,
  before: async (page) => {
    await setup(page);
    await state.before?.(page);
  },
});
const withSetup = (setup: (page: Page) => Promise<unknown>): StateFlip[] => [offline, backOnline].map((st) => after(setup, st));

/**
 * A stop's departures with the next one flipping between "À l'approche" and minutes on a live
 * refresh (the answer is mocked; the fake clock jumps past the 30 s refresh).
 */
const STOP_CODE = "SEM:GENVH";
function stopRefresh(): StateFlip {
  let late = false;
  return {
    name: "live refresh (approaching → minutes)",
    before: async (page) => {
      await page.clock.install();
      await page.route(STOPTIMES_URL, (route) => {
        const list = stopTimes(Date.now() / 1000);
        if (late) {
          // L'Étoile's next tram moves from 20 s away to 5 min away, crowding kept.
          const first = list.find((p) => p.pattern.id.startsWith("SEM:A:1"))!.times[0];
          for (const k of ["scheduledArrival", "scheduledDeparture", "realtimeArrival", "realtimeDeparture"] as const) first[k] += 295;
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(list) });
      });
    },
    flip: async (page) => {
      late = true;
      await page.clock.runFor(31_000);
    },
  };
}

/** Requests stay held (nothing ever answers) and the network drops: rows keep their height. */
const offlineWhileLoading: StateFlip = {
  name: "offline before the first answer",
  before: async (page) => {
    await signedIn(page);
    await page.route(/airweb\.fr|pmgback\.mobilites-m\.fr/, () => new Promise<void>(() => {}));
  },
  flip: offline.flip,
};

/**
 * Tickets arriving: the account's answers are held, then released. The ticket and the clock are
 * pinned, so the card's shape (validated, riding, expired...) is the same on every run. The gate
 * is per page: the same state runs at several sizes in parallel.
 */
export function ticketArriving(ticket: AirwebTicket, at: string): StateFlip {
  const releases = new WeakMap<Page, () => void>();
  return {
    name: "tickets arrive",
    before: async (page) => {
      const gate = new Promise<void>((r) => releases.set(page, r));
      await page.clock.setFixedTime(new Date(at));
      await mockAccount(page, [ticket]);
      await page.route(/airweb\.fr|pmgback\.mobilites-m\.fr/, async (route) => { await gate; await route.fallback(); });
    },
    flip: async (page) => releases.get(page)?.(),
  };
}

const noNetwork: AirwebTicket = {
  ...AIRWEB_PASS,
  contractData: { gbtc: { ...AIRWEB_PASS.contractData!.gbtc, network: undefined } },
};

/**
 * The placeholder copies an active pass that has been validated: for that ticket nothing may
 * move (the strict screen below). The other shapes have another height; they are in
 * ticket-load.spec.ts, because the engine's `growsBelow` only allows growing and these shrink.
 */
export const TICKET_SHAPES: { name: string; ticket: AirwebTicket; at: string }[] = [
  { name: "riding", ticket: AIRWEB_PASS, at: "2026-11-05T16:42:00Z" },
  { name: "never validated", ticket: AIRWEB_UNUSED, at: "2026-11-05T18:00:00Z" },
  { name: "expired", ticket: AIRWEB_EXPIRED, at: "2026-11-05T18:00:00Z" },
  { name: "carnet", ticket: AIRWEB_CARNET, at: "2026-11-11T18:00:00Z" },
  { name: "no network line", ticket: noNetwork, at: "2026-11-05T18:00:00Z" },
];

const compteReady = async (page: Page) => {
  await page.locator(".ticket-card").first().waitFor();
  await page.locator(".skeleton").first().waitFor({ state: "detached" });
};
const stopReady = (page: Page) => page.locator(".stop-row").first().waitFor();

export const SCREENS: Screen[] = [
  { name: "home (no favourites)", path: "/" },
  { name: "home (favourites)", path: "/", ready: (p) => p.locator(".tile").first().waitFor(), states: withSetup(seedFavouritesAndStop) },
  // M answers [] for this stop at night: its departures are mocked so the rows show at any hour.
  { name: "stop", path: `/?arret=${STOP_CODE}`, ready: stopReady, states: withSetup(mockStop) },
  { name: "stop, live refresh", path: `/?arret=${STOP_CODE}`, ready: stopReady, states: [stopRefresh()] },
  // A code M no longer has: no list entry, no departures, at any hour.
  { name: "stop M no longer lists", path: "/?arret=TPV%3AS0000000", ready: (p) => p.getByRole("heading", { name: "Arrêt introuvable" }).waitFor() },
  // Disruptions and the fiche change by the hour: mocked. The rest of the line is static network data.
  { name: "line", path: "/?ligne=SEM:A", states: withSetup(mockLine) },
  // No stops in M's timetable: its own page, two stations and whether it runs.
  { name: "line, cable car", path: "/?ligne=BUL%3ABUL" },
  // Idle, it reads the static network and the current disruptions: only the latter is mocked.
  { name: "Itinéraire", path: "/itineraire", states: withSetup(mockEvents) },
  { name: "Horaires", path: "/horaires" },
  { name: "Horaires, a line", path: "/horaires/SEM%3AA" },
  { name: "Compte signed out", path: "/titres" },
  { name: "Compte signed in", path: "/titres", ready: compteReady, states: withSetup(signedIn) },
  { name: "Compte signed in, going offline while loading", path: "/titres", ready: (p) => p.locator(".skeleton-ticket").waitFor(), states: [offlineWhileLoading] },
  {
    name: "Compte, ticket arriving (common: validated pass)",
    path: "/titres",
    sizes: ["phone"],
    ready: (p) => p.locator(".skeleton-ticket").waitFor(),
    states: [ticketArriving(AIRWEB_PASS, "2026-11-05T18:00:00Z")],
  },
  {
    // At 360 a loaded "Mon compte" subtitle wraps onto two lines (+18.9 px), which its one-line
    // placeholder can't know: that section and below may grow, the ticket card above must not.
    name: "Compte, ticket arriving (common: validated pass, narrow)",
    path: "/titres",
    sizes: ["smallest-phone"],
    growsBelow: ".settings-section ~ .settings-section",
    ready: (p) => p.locator(".skeleton-ticket").waitFor(),
    states: [ticketArriving(AIRWEB_PASS, "2026-11-05T18:00:00Z")],
  },
  { name: "Compte profile", path: "/titres/profil", ready: (p) => p.locator(".list-group").first().waitFor(), states: withSetup(signedIn) },
  { name: "Compte orders", path: "/titres/achats", ready: (p) => p.locator("h1").first().waitFor(), states: withSetup(signedIn) },
  { name: "Réglages", path: "/reglages" },
  { name: "Confidentialité", path: "/reglages/confidentialite" },
  { name: "Sources", path: "/reglages/sources" },
  { name: "not found", path: "/nope" },
];
