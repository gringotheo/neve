// Every interactive component type and how it answers a press. This file belongs to the
// project: a new interactive type is added here in the same change (the code-reviewer checks).
// Engine: press-families.spec.ts presses one element per selector and fails if a member
// behaves differently from its family.
//   squash: the element itself scales down (computed transform) while pressed
//   layer:  a ::before / ::after layer shows (its opacity goes up) while pressed
//   none:   nothing changes on press
import type { Page } from "@playwright/test";

/** Favourites for tests that need home cards and "Mes lignes" (storage can't be set by the engines). */
export async function seedFavourites(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("m_favorites", JSON.stringify({ state: { stops: ["SEM:GENVH"], lines: ["SEM:A"] }, version: 0 }))
  );
}

export type Family = {
  family: string;
  expected: "squash" | "layer" | "none";
  /** Each selector is one member; `screen` is the path where it can be found. */
  members: { name: string; selector: string; screen: string }[];
};

// Only members that need no seeded storage, no sign-in and no live data are listed here: the kit
// engine can't set any of that up. Members that do (favourite cards, Mes lignes, the air row,
// links on signed-in pages), the squash family and the background check live in press-own.spec.ts.
export const FAMILIES: Family[] = [
  {
    // Cards and rows of scrolling lists: grey layer after the hold, never a squash.
    family: "layer",
    expected: "layer",
    members: [
      { name: "search result", selector: ".result", screen: "/itineraire" },
    ],
  },
  {
    // ListGroup rows: the row's own background goes grey at once (clipped by the rounded group,
    // so no squash and no layer). The engine reads that as "none"; press-own.spec.ts checks the grey.
    family: "highlight",
    expected: "none",
    members: [
      { name: "settings row", selector: ".list-row-inner.interactive", screen: "/reglages" },
      { name: "404 row", selector: ".list-row-inner.interactive", screen: "/nope" },
    ],
  },
];
