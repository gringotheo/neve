import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { mockSignedIn } from "./mocks";

// The iPhone app shows the site under the clock and, sideways, beside the camera cutout. Chromium
// can pretend to have those insets. Only the map may go under them.
test.use({ timezoneId: "Europe/Paris" });

const UPRIGHT = { top: 47, right: 0, bottom: 34, left: 0 };
const SIDEWAYS = { top: 0, right: 47, bottom: 21, left: 47 };
const SIDEWAYS_WIDER = { top: 0, right: 50, bottom: 21, left: 50 };

async function setInsets(page: Page, insets: typeof UPRIGHT) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets } as never);
}

type MapHandle = { loaded(): boolean; isMoving(): boolean; getPadding(): Record<string, number> };

async function waitForMap(page: Page) {
  await page.waitForFunction(() => {
    const m = (window as unknown as { __mAltMap?: MapHandle }).__mAltMap;
    return !!m && m.loaded() && !m.isMoving();
  }, undefined, { timeout: 30_000 });
}

const padding = (page: Page) => page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.getPadding());
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

/** "Hors ligne" and a status message together (no location permission in a test browser). */
async function pillAndStatus(page: Page) {
  await page.route("https://data.mobilites-m.fr/**", (route) => route.abort("internetdisconnected"));
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("button", { name: "Me localiser", exact: true }).click();
  await expect(page.locator(".offline-pill")).toBeVisible();
  await expect(page.locator(".map-status")).toBeVisible();
}

/** Top edge of every button, link, field and title in sight. */
const topsInSight = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#root button, #root a[href], #root input, #root h1:not(.sr-only)")]
      .filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest("[inert], .skip-link"))
      .map((el) => ({ el: el.outerHTML.slice(0, 80), y: el.getBoundingClientRect().y }))
      .filter((b) => b.y < 47)
  );

for (const scheme of ["light", "dark"] as const) {
  test(`under the clock: the map fills to the top, everything else starts below (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await setInsets(page, UPRIGHT);
    await page.goto("/");
    await waitForMap(page);
    expect((await box(page, ".map-gl")).y).toBe(0);
    expect((await box(page, ".map-settings")).y).toBe(47 + 12);
    expect((await box(page, ".map-buttons")).y).toBe(47 + 12);
    expect((await padding(page)).top).toBe(47);
    expect(await topsInSight(page)).toEqual([]);
    await page.screenshot({ path: `test-results/safe-map-${scheme}.png` });

    // The tallest sheet.
    await page.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" }).click();
    await expect.poll(async () => (await box(page, ".sheet")).y).toBeLessThan(200);
    expect((await box(page, ".sheet")).y).toBeGreaterThanOrEqual(47);
    await page.screenshot({ path: `test-results/safe-sheet-${scheme}.png` });

    await page.goto("/");
    await waitForMap(page);
    await page.getByRole("button", { name: "Sur la carte", exact: true }).click();
    expect((await box(page, ".modal-panel")).y).toBeGreaterThanOrEqual(47);
    await page.keyboard.press("Escape");
    await expect(page.locator(".modal-panel")).toHaveCount(0);

    await pillAndStatus(page);
    expect((await box(page, ".offline-pill")).y).toBe(47 + 12);
    expect((await box(page, ".map-status")).y).toBe(47 + 66);
  });

  test(`under the clock: Compte keeps a plain strip, also once scrolled (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await setInsets(page, UPRIGHT);
    await mockSignedIn(page);
    await page.goto("/titres");
    await expect(page.getByRole("link", { name: "18-64 ans 30 Jours", exact: true })).toBeVisible();
    await expect(page.getByText("Paiement")).toBeVisible();
    // The title's row starts level with the map's ⚙.
    expect((await box(page, ".screen-header")).y).toBe(47 + 12);
    await page.locator(".app-main").evaluate((el) => el.scrollTo(0, 300));
    expect(await page.locator(".app-main").evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    // What is drawn in the strip: the page's own background, nothing of the scrolled content.
    const strip = await page.evaluate(() =>
      [4, 24, 46].flatMap((y) => [10, 195, 380].map((x) => document.elementFromPoint(x, y)!.className))
    );
    expect(new Set(strip)).toEqual(new Set(["phone-stage"]));
    await page.screenshot({ path: `test-results/safe-account-${scheme}.png` });
  });

  test(`sideways: the map reaches both edges, the panel and buttons keep clear (${scheme})`, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await setInsets(page, SIDEWAYS);
    await page.goto("/");
    await waitForMap(page);
    const map = await box(page, ".map-gl");
    expect([map.x, map.width]).toEqual([0, 844]);
    expect((await box(page, ".desktop-panel")).x).toBe(47 + 16);
    for (const side of [".map-settings", ".map-buttons", ".map-zoom"]) {
      const b = await box(page, side);
      expect(b.x + b.width).toBe(844 - 47 - 16);
    }
    expect((await box(page, ".maplibregl-ctrl-attrib")).x).toBe(47 + 16);
    const pad = await padding(page);
    expect([pad.left, pad.right]).toEqual([47 + 16 + 400, 47]);

    await page.getByRole("button", { name: "Sur la carte", exact: true }).click();
    const modal = await box(page, ".modal-panel");
    expect(modal.x + modal.width).toBeLessThanOrEqual(844 - 47);
    await page.keyboard.press("Escape");
    await expect(page.locator(".modal-panel")).toHaveCount(0);

    await pillAndStatus(page);
    await page.screenshot({ path: `test-results/safe-sideways-${scheme}.png` });
  });
}

for (const [width, height, insets] of [
  [734, 372, null],
  [750, 372, null],
  [812, 375, SIDEWAYS_WIDER],
  [844, 390, null],
  [844, 390, SIDEWAYS],
  [1440, 900, null],
] as const) {
  test(`"Hors ligne" and the status sit evenly between panel and buttons at ${width}${insets ? " with insets" : ""}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    // A time from another day gives the pill its longest text. M never answers, from the first
    // request on, so no live answer replaces it.
    await page.addInitScript(() => localStorage.setItem("m_alt_live_at", String(Date.now() - 3 * 86_400_000)));
    await page.route("https://data.mobilites-m.fr/**", (route) => route.abort("internetdisconnected"));
    if (insets) await setInsets(page, insets);
    await page.goto("/");
    await waitForMap(page);
    await page.getByRole("button", { name: "Me localiser", exact: true }).click();
    await expect(page.locator(".offline-pill")).toContainText(/Données du .+ à \d{2}:\d{2}/);
    await expect(page.locator(".map-status")).toBeVisible();
    const panel = await box(page, ".desktop-panel");
    const buttons = await box(page, ".map-buttons");
    for (const selector of [".offline-pill", ".map-status"]) {
      const b = await box(page, selector);
      const left = b.x - (panel.x + panel.width);
      const right = buttons.x - (b.x + b.width);
      console.log(`${width}${insets ? "+insets" : ""} ${selector}: ${left.toFixed(1)} / ${right.toFixed(1)}, width ${b.width.toFixed(1)}`);
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
      expect(Math.min(left, right)).toBeGreaterThanOrEqual(8);
    }
  });
}

for (const [width, height] of [
  [390, 844],
  [750, 372],
  [1440, 900],
] as const) {
  test(`the status message only drops into place, never sideways, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await waitForMap(page);
    // Stop its entry animation the moment it appears, then step through it.
    await page.evaluate(() => {
      const el = document.querySelector(".map-status")!;
      new MutationObserver((_, observer) => {
        el.getAnimations().forEach((a) => a.pause());
        observer.disconnect();
      }).observe(el, { attributeFilter: ["hidden"] });
    });
    await page.getByRole("button", { name: "Me localiser", exact: true }).click();
    await expect(page.locator(".map-status")).toBeVisible();
    const centres = await page.locator(".map-status").evaluate((el) => {
      const centre = () => {
        const r = el.getBoundingClientRect();
        return r.x + r.width / 2;
      };
      const [entry] = el.getAnimations();
      if (!entry) return [];
      const during = [0, 60, 125, 200].map((ms) => {
        entry.currentTime = ms;
        return centre();
      });
      entry.finish();
      return [...during, centre()];
    });
    console.log(`${width} centre while arriving: ${centres.map((c) => c.toFixed(1)).join(" ")}`);
    expect(centres).toHaveLength(5);
    for (const c of centres) expect(Math.abs(c - centres[4])).toBeLessThanOrEqual(1);
  });
}

// The labels sat 48 px above the edge of a phone with a home bar.
for (const [bottom, height] of [
  [34, 28],
  [0, 8],
] as const) {
  test(`the tab bar keeps ${height} px under the tabs with a ${bottom} px home bar`, async ({ page }) => {
    await setInsets(page, { ...UPRIGHT, bottom });
    await page.goto("/reglages");
    const bar = await box(page, ".tabbar");
    expect(bar.y + bar.height).toBe(844);
    for (const tab of await page.locator(".tab").all()) {
      const b = (await tab.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(bar.y + bar.height - (b.y + b.height)).toBe(height);
    }
  });
}
