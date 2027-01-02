import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import AxeBuilder from "@axe-core/playwright";
import { mockCitiz } from "./mocks";

// Extra layers on the real map (live M API + OpenFreeMap): unit tests use a map stand-in, so only these
// prove the new layers are really drawn (the "black map" lesson).

type MapHandle = {
  queryRenderedFeatures(opts: { layers: string[] }): unknown[];
  getLayer(id: string): unknown;
  getStyle(): { layers: { id: string }[] };
  jumpTo(o: object): void;
  project(lngLat: [number, number]): { x: number; y: number };
  loaded(): boolean;
  isMoving(): boolean;
};

async function waitForMap(page: Page) {
  await page.waitForFunction(
    () => {
      const m = (window as unknown as { __mAltMap?: MapHandle }).__mAltMap;
      return !!m && m.loaded() && !m.isMoving();
    },
    undefined,
    { timeout: 30_000 }
  );
}

const rendered = (page: Page, layers: string[]) =>
  page.evaluate((ids) => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.queryRenderedFeatures({ layers: ids }).length, layers);

async function switchOn(page: Page, names: string[]) {
  await page.getByRole("button", { name: "Sur la carte" }).click();
  for (const name of names) await page.getByRole("switch", { name }).click();
  await page.keyboard.press("Escape");
}

const axe = (page: Page, include: string) =>
  new AxeBuilder({ page }).include(include).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();

test("Citiz, Voi and road traffic switched on are drawn on the real map, traffic under the lines", async ({ page }) => {
  // Live feeds (Voi is 955 kB): more time when the whole suite runs in parallel (timed out once).
  test.setTimeout(90_000);
  await page.goto("/");
  await waitForMap(page);
  await switchOn(page, ["Autopartage Citiz", "Vélos et trottinettes Voi", "Trafic routier"]);
  // Grenoble centre at zoom 14.5: Citiz pills (free cars), Voi vehicles, detailed traffic.
  await page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.jumpTo({ center: [5.7245, 45.1885], zoom: 14.5 }));
  await waitForMap(page);
  await expect.poll(() => rendered(page, ["pois-citiz-live"]), { timeout: 40_000 }).toBeGreaterThan(0);
  await expect.poll(() => rendered(page, ["pois-voi"]), { timeout: 40_000 }).toBeGreaterThan(0);
  // Traffic: zoomed out the coarse sections, zoomed in the detailed ones (live levels vary).
  await page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.jumpTo({ center: [5.73, 45.17], zoom: 12 }));
  await waitForMap(page);
  await expect.poll(() => rendered(page, ["traffic-0", "traffic-1"]), { timeout: 40_000 }).toBeGreaterThan(0);
  // Drawn under the transit lines.
  const order = await page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.getStyle().layers.map((l) => l.id));
  expect(order.indexOf("traffic-1")).toBeLessThan(order.indexOf("lines-coach"));
});

test("a Citiz pin tap opens its card", async ({ page }) => {
  await mockCitiz(page);
  await page.goto("/");
  await waitForMap(page);
  await switchOn(page, ["Autopartage Citiz"]);
  // Randon (station 727), where the fixtures have a free car.
  const randon: [number, number] = [5.738570213317871, 45.19882583618164];
  await page.evaluate((c) => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.jumpTo({ center: c, zoom: 15.5 }), randon);
  await waitForMap(page);
  await expect.poll(() => rendered(page, ["pois-citiz-live"]), { timeout: 20_000 }).toBeGreaterThan(0);
  const pt = await page.evaluate((c) => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.project(c), randon);
  const box = (await page.locator(".map-gl").boundingBox())!;
  await page.mouse.click(box.x + pt.x + 2, box.y + pt.y);
  await expect(page.getByRole("heading", { level: 2, name: "Randon" })).toBeVisible();
  await expect(page).toHaveURL(/lieu=citiz%3A727/);
  const cars = page.getByRole("list", { name: "Voitures" });
  await expect(cars).toBeVisible();
  await expect(cars.locator('li[data-state="free"]')).toBeVisible();
});

test("a webcam's video loads only on the tap, then plays", async ({ page }) => {
  const videos: string[] = [];
  page.on("request", (r) => r.url().includes("/cam/video") && videos.push(r.url()));
  await page.goto("/?lieu=cam%3ARondeau_S");
  await expect(page.getByRole("heading", { level: 2, name: "Le Rondeau - Direction Sisteron" })).toBeVisible();
  const play = page.getByRole("button", { name: /^Lire la vidéo de / });
  // Live: a camera can have no video right now; then the card says so and nothing loads.
  if (!(await play.isVisible({ timeout: 5_000 }).catch(() => false))) {
    await expect(page.getByText("Pas d'image en ce moment")).toBeVisible();
    expect(videos).toEqual([]);
    return;
  }
  await page.waitForTimeout(500);
  expect(videos).toEqual([]);
  await play.click();
  const video = page.locator("video.poi-video");
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 15_000 }).toBeGreaterThan(1);
});

for (const scheme of ["light", "dark"] as const) {
  test(`no accessibility violations on the cards and the air sheet (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const path of ["/?lieu=citiz%3A727", "/?lieu=cam%3ARondeau_S"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
      await page.waitForTimeout(800);
      const r = await axe(page, ".poi-summary");
      expect(r.violations.map((v) => [path, v.id]), JSON.stringify(r.violations.map((v) => v.nodes.map((n) => n.target)))).toEqual([]);
    }
    await page.goto("/");
    // The air row lives in the home sheet's large size.
    await page.locator(".sheet-handle").click();
    const row = page.getByRole("button", { name: /^Qualité de l'air : / });
    await expect(row).toBeVisible({ timeout: 20_000 });
    let r = await axe(page, ".air-row");
    expect(r.violations.map((v) => v.id)).toEqual([]);
    await row.click();
    await expect(page.getByRole("dialog", { name: "Qualité de l'air" })).toBeVisible();
    r = await axe(page, ".modal-panel");
    expect(r.violations.map((v) => v.id), JSON.stringify(r.violations.map((v) => v.nodes.map((n) => n.target)))).toEqual([]);
    // Canvas AqSheet: Atmo's forecast folds to 3 lines; "Lire plus" opens it (live text: only
    // when it is longer than 3 lines, as Atmo's usually is).
    const comment = page.locator(".air-comment");
    const more = page.getByRole("button", { name: "Lire plus" });
    if (await more.isVisible()) {
      const folded = (await comment.boundingBox())!.height;
      await more.click();
      await expect(page.getByRole("button", { name: "Lire moins" })).toHaveAttribute("aria-expanded", "true");
      expect((await comment.boundingBox())!.height).toBeGreaterThan(folded);
    }
  });
}
