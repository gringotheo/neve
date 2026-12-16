// Every interactive component type and how it answers a press. This file belongs to the
// project: a new interactive type is added here in the same change (the code-reviewer checks).
// Engine: press-families.spec.ts presses one element per selector and fails if a member
// behaves differently from its family.
//   squash: the element itself scales down (computed transform) while pressed
//   layer:  a ::before / ::after layer shows (its opacity goes up) while pressed
//   none:   nothing changes on press
// A member that needs data sets it up in `before` (favourites, mocked departures or air quality,
// shared with the screen tests in mocks.ts) or with `signedIn` (probe.setup.mjs mocks the
// account). What the engine can't see, a grey background or a press during a cascade, is in
// press-own.spec.ts.
import type { BrowserContext, Page } from "@playwright/test";
import { mockAir, mockStop, seedFavourites, seedFavouritesAndStop } from "./mocks";

export { seedFavourites };

export type Family = {
  family: string;
  expected: "squash" | "layer" | "none";
  /** Each selector is one member; `screen` is the path where it can be found. */
  members: {
    name: string;
    selector: string;
    screen: string;
    signedIn?: boolean;
    before?: (page: Page, context: BrowserContext) => Promise<unknown>;
  }[];
};

export const FAMILIES: Family[] = [
  {
    // Cards and rows of scrolling lists: grey layer after the hold, never a squash.
    family: "layer",
    expected: "layer",
    members: [
      { name: "search result", selector: ".result", screen: "/itineraire" },
      { name: "favourite card", selector: ".tile", screen: "/", before: seedFavouritesAndStop },
      { name: "line row", selector: ".line-row", screen: "/horaires", before: seedFavourites },
      { name: "air quality row", selector: "button.air-row", screen: "/", before: mockAir },
      { name: "departure row", selector: "a.stop-row", screen: "/?arret=SEM:GENVH", before: mockStop },
    ],
  },
  {
    // Buttons and links drawn as buttons: they squash.
    family: "squash",
    expected: "squash",
    members: [
      { name: "map gear link", selector: "a.map-settings", screen: "/" },
      { name: "tab", selector: ".tab", screen: "/" },
      { name: "back link", selector: "a.icon-button", screen: "/reglages" },
      { name: "line logo link", selector: "a.badge-link", screen: "/horaires" },
      { name: "text link", selector: "a.text-button", screen: "/titres/connexion?error=access_denied" },
      { name: "plain button", selector: "button.primary-button", screen: "/titres/connexion?error=access_denied" },
      { name: "external account link", selector: "a.account-external", screen: "/titres", signedIn: true },
    ],
  },
  {
    // ListGroup rows and the map button block: the element's own background goes grey at once
    // (clipped by a rounded parent, so no squash and no layer). The engine reads that as "none";
    // press-own.spec.ts checks the grey itself.
    family: "highlight",
    expected: "none",
    members: [
      { name: "settings row", selector: ".list-row-inner.interactive", screen: "/reglages" },
      { name: "404 row", selector: ".list-row-inner.interactive", screen: "/nope" },
      { name: "map button", selector: ".map-button", screen: "/" },
    ],
  },
];
