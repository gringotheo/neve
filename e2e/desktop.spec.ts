import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import AxeBuilder from "@axe-core/playwright";
import { AIRWEB_CARNET, AIRWEB_PASS } from "../src/test/fixtures";
import { mockAccount } from "./mockAccount";

// Wide layout (window ≥ 700 px): the map fills the window, the screens open
// in a 400 px panel on the left, and the map stays the same across tabs.

test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false });

type MapHandle = { loaded(): boolean; isMoving(): boolean; __probe?: string };

async function waitForMap(page: Page) {
  await page.waitForFunction(() => {
    const m = (window as unknown as { __mAltMap?: MapHandle }).__mAltMap;
    return !!m && m.loaded() && !m.isMoving();
  }, undefined, { timeout: 30_000 });
}

test("the map fills the window and the screen sits in a panel on the left", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const map = await page.locator(".map-gl").boundingBox();
  expect(map?.width).toBe(1440);
  expect(map?.height).toBe(900);

  const panel = await page.locator(".desktop-panel").boundingBox();
  expect(panel?.x).toBe(16);
  expect(panel?.y).toBe(16);
  expect(panel?.width).toBe(400);
  // The tabs are at the top of the panel, above the search field.
  const tabs = await page.getByRole("navigation", { name: "Navigation principale" }).boundingBox();
  const search = await page.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" }).boundingBox();
  expect(tabs!.y).toBeLessThan(search!.y);
  // Top right: Réglages above layers + locate. Bottom right: + / − alone.
  const profile = await page.getByRole("link", { name: "Réglages" }).boundingBox();
  expect(profile!.x).toBe(1440 - 16 - 46);
  expect(profile!.y).toBe(16);
  let above = profile!.y + profile!.height;
  for (const name of ["Sur la carte", "Me localiser"]) {
    const box = await page.getByRole("button", { name, exact: true }).boundingBox();
    expect(box!.x).toBe(1440 - 16 - 46);
    expect(box!.y).toBeGreaterThanOrEqual(above);
    above = box!.y + box!.height;
  }
  const zoomOut = await page.getByRole("button", { name: "Dézoomer", exact: true }).boundingBox();
  expect(zoomOut!.x).toBe(1440 - 16 - 46);
  expect(zoomOut!.y + zoomOut!.height).toBe(900 - 16);
  // The map credits ⓘ sit in the window's bottom left corner, the panel stopping 8 px above them
  // (was just right of the panel).
  const credits = await page.locator(".maplibregl-ctrl-attrib").boundingBox();
  expect(credits!.x).toBe(16);
  expect(credits!.y + credits!.height).toBe(900 - 16);
  const panelBox = await page.locator(".desktop-panel").boundingBox();
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(credits!.y - 8);
});

test("+ and − zoom the map one level", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const zoom = () => page.evaluate(() => (window as unknown as { __mAltMap: { getZoom(): number } }).__mAltMap.getZoom());
  const start = await zoom();
  await page.getByRole("button", { name: "Zoomer", exact: true }).click();
  await waitForMap(page);
  expect(await zoom()).toBeCloseTo(start + 1, 1);
  await page.getByRole("button", { name: "Dézoomer" }).click();
  await waitForMap(page);
  expect(await zoom()).toBeCloseTo(start, 1);
});

test("the map stays the same when switching tabs", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  await page.evaluate(() => {
    (window as unknown as { __mAltMap: MapHandle }).__mAltMap.__probe = "first map";
  });
  await page.getByRole("link", { name: "Horaires" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Horaires" })).toBeVisible();
  await expect(page.locator(".map-gl")).toBeVisible();
  await page.getByRole("link", { name: "Carte" }).click();
  const probe = await page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.__probe);
  expect(probe).toBe("first map");
});

test("a stop opens in the panel next to the map", async ({ page }) => {
  await page.goto("/?arret=SEM%3AGENVH");
  const heading = page.getByRole("heading", { level: 2, name: "Victor Hugo" });
  await expect(heading).toBeVisible();
  const box = await heading.boundingBox();
  expect(box!.x).toBeLessThan(416);
});

test("the lines card opens next to its button without dimming the map", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); // measure the card, not its opening animation
  await page.goto("/");
  await waitForMap(page);
  const button = page.getByRole("button", { name: "Sur la carte" });
  await button.click();
  const card = page.locator(".modal-panel");
  await expect(card).toBeVisible();
  await expect.poll(async () => (await card.boundingBox())?.width).toBe(360); // after the opening animation
  const box = await card.boundingBox();
  expect(box!.y).toBe(16);
  expect(box!.x + box!.width).toBe(1440 - 76);
  const backdrop = await page.locator(".modal-backdrop").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(backdrop).toBe("rgba(0, 0, 0, 0)");
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(button).toBeFocused();
});

for (const scheme of ["light", "dark"] as const) {
  test(`no accessibility violations on a computer (${scheme})`, async ({ page }) => {
    // Seven page loads and seven accessibility scans in one test: too long for the default limit when the suite runs in parallel.
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const path of ["/", "/?arret=SEM%3AGENVH", "/horaires", "/titres", "/reglages", "/reglages/sources"]) {
      await page.goto(path);
      await expect(page.locator("#main h1")).toBeAttached();
      const results = await new AxeBuilder({ page })
        .include(".desktop-panel")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations, `${path}: ${JSON.stringify(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))}`).toEqual([]);
    }
    await page.goto("/");
    await page.getByRole("button", { name: "Sur la carte" }).click();
    await expect(page.getByRole("switch", { name: "Trams" })).toHaveAccessibleDescription(/A, B/);
    const sheet = await new AxeBuilder({ page })
      .include(".modal-panel")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(sheet.violations, JSON.stringify(sheet.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
  });
}

// Every size uses the whole window: no centred column anywhere.
for (const size of [
  { width: 600, height: 960, layout: "phone" }, // big phone / small tablet, upright
  { width: 699, height: 900, layout: "phone" },
  { width: 700, height: 900, layout: "panel" }, // narrowest panel layout
  { width: 820, height: 1180, layout: "panel" }, // tablet upright
  { width: 884, height: 1104, layout: "panel" }, // foldable, unfolded
  { width: 844, height: 390, layout: "panel" }, // phone sideways
] as const) {
  test(`uses the whole window at ${size.width}×${size.height} (${size.layout} layout)`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/");
    await waitForMap(page);
    const map = await page.locator(".map-gl").boundingBox();
    if (size.layout === "panel") {
      expect(map?.width).toBe(size.width);
      expect(map?.height).toBe(size.height);
      const panel = await page.locator(".desktop-panel").boundingBox();
      expect(panel!.width).toBeLessThanOrEqual(400);
      expect(panel!.width).toBeGreaterThanOrEqual(360);
      // The settings button tops the map controls' column, at the right edge.
      const settings = await page.getByRole("link", { name: "Réglages" }).boundingBox();
      expect(settings!.x).toBe(size.width - 16 - 46);
    } else {
      await expect(page.locator(".desktop-panel")).toHaveCount(0);
      expect(map?.width).toBe(size.width);
      const sheet = await page.locator(".sheet").boundingBox();
      expect(sheet?.x).toBe(0);
      expect(sheet?.width).toBe(size.width);
      const tabs = await page.getByRole("navigation", { name: "Navigation principale" }).boundingBox();
      expect(tabs?.width).toBe(size.width);
    }
  });
}

// Titres signed in on a computer: the list and a ticket open in the left
// panel like every screen, not a centred column, and stay accessible. Airweb is mocked (fake ids).
test("Titres signed in: the tickets and a ticket page sit in the panel", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-19T10:00:00Z"));
  await mockAccount(page, [AIRWEB_CARNET, AIRWEB_PASS]);
  await page.goto("/titres");
  const title = page.getByRole("link", { name: "18-64 ans 30 Jours", exact: true });
  await expect(title).toBeVisible();

  const panel = (await page.locator(".desktop-panel").boundingBox())!;
  for (const card of await page.locator("article.ticket-card").all()) {
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(panel.x);
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
  }
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
  let results = await new AxeBuilder({ page }).include(".desktop-panel").withTags(tags).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);

  await title.click();
  await expect(page.getByRole("heading", { level: 1, name: "18-64 ans 30 Jours" })).toBeVisible();
  results = await new AxeBuilder({ page }).include(".desktop-panel").withTags(tags).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

// A trip (or line) is framed in the map right of the panel, never under it.
test("a trip is framed right of the panel, none of it hidden underneath", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/itineraire");
  await waitForMap(page);
  const from = page.getByRole("searchbox", { name: "Départ" });
  await from.click();
  await from.fill("victor hugo");
  await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
  const to = page.getByRole("searchbox", { name: "Arrivée" });
  await to.click();
  await to.fill("bibliotheque universitaire droit");
  await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
  await page.locator(".trip-card").first().click({ timeout: 20_000 });
  await page.waitForTimeout(300);
  await waitForMap(page);
  const panel = (await page.locator(".desktop-panel").boundingBox())!;
  const xs = await page.evaluate(async () => {
    type FC = { features: { geometry: { type: string; coordinates: unknown } }[] };
    const m = (window as unknown as {
      __mAltMap: { getSource(id: string): { getData(): Promise<FC> }; project(c: [number, number]): { x: number } };
    }).__mAltMap;
    const out: number[] = [];
    for (const f of (await m.getSource("trip").getData()).features) {
      const g = f.geometry;
      const pts = g.type === "LineString" ? (g.coordinates as [number, number][]) : g.type === "Point" ? [g.coordinates as [number, number]] : [];
      for (const c of pts) out.push(m.project(c).x);
    }
    return out;
  });
  expect(xs.length).toBeGreaterThan(1);
  expect(Math.min(...xs)).toBeGreaterThan(panel.x + panel.width);
  expect(Math.max(...xs)).toBeLessThan(1440);
});
