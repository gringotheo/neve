import type { Page } from "@playwright/test";
import { test, expect } from "./test";

// Turning a phone swaps the phone and wide layouts: the map and what you were doing stay.

const UPRIGHT = { width: 390, height: 844 };
const SIDEWAYS = { width: 844, height: 390 };

type MapHandle = {
  loaded(): boolean;
  isMoving(): boolean;
  getZoom(): number;
  getCenter(): { lng: number; lat: number };
  getPadding(): { left: number; bottom: number };
  panBy(offset: [number, number], options: { duration: number }): void;
  zoomTo(zoom: number, options: { duration: number }): void;
};

async function waitForMap(page: Page) {
  await page.waitForFunction(() => {
    const m = (window as unknown as { __mAltMap?: MapHandle }).__mAltMap;
    return !!m && m.loaded() && !m.isMoving();
  }, undefined, { timeout: 30_000 });
}

const camera = (page: Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __mAltMap: MapHandle }).__mAltMap;
    const c = m.getCenter();
    return { lng: c.lng.toFixed(5), lat: c.lat.toFixed(5), zoom: m.getZoom().toFixed(3) };
  });

const padding = (page: Page) => page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.getPadding());

/** A line is framed once the zoom has left the map's opening one: tiles answer at once, so the
 * map can be ready and still before that. */
async function lineFramed(page: Page) {
  await waitForMap(page);
  await expect.poll(async () => (await camera(page)).zoom, { timeout: 30_000 }).not.toBe("12.500");
}

/** Marks the canvas: a remade map has a new one without the mark. */
const mark = (page: Page) => page.locator(".maplibregl-canvas").evaluate((el) => el.setAttribute("data-first", ""));

const sheetY = async (page: Page) => Math.round((await page.locator(".sheet").boundingBox())!.y);

/** The sheet's top once it has stopped sliding. */
async function settledSheetY(page: Page) {
  let last = NaN;
  await expect
    .poll(async () => {
      const before = last;
      last = await sheetY(page);
      return last === before;
    }, { intervals: [200] })
    .toBe(true);
  return last;
}

/** The map moved by hand and zoomed in one: a turn that framed the subject again would show. */
const moveAway = (page: Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __mAltMap: MapHandle }).__mAltMap;
    m.panBy([60, 40], { duration: 0 });
    m.zoomTo(m.getZoom() + 1, { duration: 0 });
  });

/** Sideways and back, twice: same canvas and camera, nothing of the sheet left on the panel. */
async function turnTwice(page: Page, kept: () => Promise<void>, { move = false } = {}) {
  await waitForMap(page);
  const y = await settledSheetY(page);
  await waitForMap(page); // the map moves with the sheet
  if (move) await moveAway(page);
  await waitForMap(page);
  await mark(page);
  const was = await camera(page);
  for (let i = 0; i < 2; i++) {
    await page.setViewportSize(SIDEWAYS);
    await expect(page.locator(".desktop-panel")).toBeVisible();
    await expect.poll(async () => (await padding(page)).left).toBeGreaterThan(300);
    expect((await padding(page)).bottom).toBe(0);
    await expect(page.locator(".sheet, [data-sheet-host], [data-sheet-size], [style*='--sheet-visible']")).toHaveCount(0);
    await kept();
    expect(await camera(page)).toEqual(was);

    await page.setViewportSize(UPRIGHT);
    await expect(page.locator(".sheet[data-placed]")).toBeVisible();
    expect(await sheetY(page)).toBe(y); // at once: no slide
    await settledSheetY(page);
    await waitForMap(page);
    await kept();
    expect(await camera(page)).toEqual(was);
    expect((await padding(page)).left).toBe(0);
    await expect(page.locator(".maplibregl-canvas[data-first]")).toHaveCount(1);
  }
  // The handle still works.
  const size = await page.locator(".sheet").getAttribute("data-snap");
  await page.locator(".sheet-handle").click();
  await expect(page.locator(".sheet")).not.toHaveAttribute("data-snap", size!);
}

const typed = (page: Page, name: string, text: string) => async () => {
  await expect(page.getByRole("searchbox", { name })).toHaveValue(text);
};

test("Carte: the typed search is kept", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const name = "Chercher un arrêt, une ligne";
  await page.getByRole("searchbox", { name }).fill("Victor");
  await turnTwice(page, typed(page, name, "Victor"));
});

test("Carte: the open stop is kept", async ({ page }) => {
  await page.goto("/?arret=SEM%3AGENVH");
  const title = page.getByRole("heading", { level: 2, name: "Victor Hugo" });
  await expect(title).toBeVisible();
  await turnTwice(page, () => expect(title).toBeVisible(), { move: true });
});

test("Itinéraire: the typed text is kept, with the focus", async ({ page }) => {
  await page.goto("/itineraire");
  await waitForMap(page);
  const field = page.getByRole("searchbox", { name: "Arrivée" });
  await field.fill("victor");
  await turnTwice(page, async () => {
    await expect(field).toHaveValue("victor");
    await expect(field).toBeFocused();
  });
});

test("Itinéraire: the open trip is kept", async ({ page }) => {
  await page.goto("/itineraire");
  await page.getByRole("searchbox", { name: "Départ" }).fill("victor hugo");
  await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
  await page.getByRole("searchbox", { name: "Arrivée" }).fill("bibliotheque universitaire droit");
  await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
  await page.getByRole("region", { name: "Trajets" }).getByRole("listitem").first().getByRole("button").first().click({ timeout: 20_000 });
  await expect(page).toHaveURL(/trajet=0/);
  const title = page.locator(".route-panel h2").first();
  await expect(title).toBeVisible();
  const text = await title.innerText();
  await turnTwice(page, async () => {
    await expect(page).toHaveURL(/trajet=0/);
    await expect(title).toHaveText(text, { useInnerText: true });
  });
});

test("Horaires: the typed text is kept", async ({ page }) => {
  await page.goto("/horaires");
  await waitForMap(page);
  const field = page.locator(".schedule-search-row input");
  await field.fill("C1");
  await turnTwice(page, () => expect(field).toHaveValue("C1"));
});

test("Horaires: the open line is kept", async ({ page }) => {
  await page.goto("/horaires/SEM%3AA");
  const head = page.locator(".line-title h2");
  await expect(head).toBeVisible();
  await lineFramed(page);
  await turnTwice(page, () => expect(head).toBeVisible(), { move: true });
});

test("a line opened sideways and turned before the map is ready is still framed", async ({ page }) => {
  const framed = async () => {
    await waitForMap(page);
    await settledSheetY(page);
    await waitForMap(page);
    return camera(page);
  };
  await page.goto("/horaires/SEM%3AA");
  await lineFramed(page);
  const upright = await framed();

  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/styles/positron", async (route) => {
    await gate;
    await route.fallback(); // on to the saved files
  });
  await page.setViewportSize(SIDEWAYS);
  const asked = page.waitForRequest("**/styles/positron");
  await page.reload();
  await asked; // the map is there, waiting for its style
  await page.setViewportSize(UPRIGHT);
  await expect(page.locator(".sheet[data-placed]")).toBeVisible();
  release();
  await expect.poll(async () => Number((await framed()).zoom), { timeout: 30_000 }).toBeCloseTo(Number(upright.zoom), 1);
  const turned = await framed();
  expect(Number(turned.lng)).toBeCloseTo(Number(upright.lng), 2);
  expect(Number(turned.lat)).toBeCloseTo(Number(upright.lat), 2);
});

for (const path of ["/titres", "/reglages"]) {
  test(`${path}: turning keeps the page and the map already made`, async ({ page }) => {
    await page.goto("/");
    await waitForMap(page);
    await mark(page);
    // Reached inside the app (a reload would make a new map): the tab, or the map's gear.
    await page.locator(path === "/titres" ? `.tabbar a[href="/titres"]` : ".map-settings").click();
    const title = page.getByRole("heading", { level: 1, name: path === "/titres" ? "Compte" : "Réglages" });
    await expect(title).toBeVisible();
    await title.evaluate((el) => el.setAttribute("data-first", ""));
    for (const size of [SIDEWAYS, UPRIGHT, SIDEWAYS, UPRIGHT]) {
      await page.setViewportSize(size);
      await expect(page.locator(size === SIDEWAYS ? ".desktop-panel" : ".phone-stage")).toBeVisible();
      await expect(page.locator("#main h1[data-first]")).toHaveCount(1);
    }
    await expect(page.locator(".maplibregl-canvas[data-first]")).toHaveCount(1);
    await expect(page.locator(".phone-map")).toHaveAttribute("inert");
  });
}
