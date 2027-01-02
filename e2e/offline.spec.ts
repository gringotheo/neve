import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { AIRWEB_PASS } from "../src/test/fixtures";
import { mockAccount } from "./mockAccount";

// Without network, in a real browser. The dev server has no service worker, so "no network" here
// is every request to M failing: what the app shows when nothing answers.
test.use({ timezoneId: "Europe/Paris" });

const axe = (page: import("@playwright/test").Page) =>
  new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();

for (const scheme of ["light", "dark"] as const) {
  test(`map: the offline pill sits between ⚙ and the map buttons (${scheme})`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Favoris" })).toBeVisible();
    await page.route("https://data.mobilites-m.fr/**", (route) => route.abort("internetdisconnected"));
    await page.goto("/?arret=SEM%3AGENVH");
    const pill = page.locator(".offline-pill");
    await expect(pill).toContainText("Hors ligne");
    await expect(pill).toContainText(/Données de \d{2}:\d{2}/);
    // Between the two corner buttons, never over them.
    const [p, gear, side] = await Promise.all([
      pill.boundingBox(),
      page.locator(".map-settings").boundingBox(),
      page.locator(".map-buttons").first().boundingBox(),
    ]);
    if (info.project.name === "phone") {
      expect(p!.x).toBeGreaterThanOrEqual(gear!.x + gear!.width);
      expect(p!.x + p!.width).toBeLessThanOrEqual(side!.x);
    }
    expect((await axe(page)).violations).toEqual([]);
    await page.screenshot({ path: `test-results/offline-map-${scheme}.png` });
  });

  test(`Compte: the kept pass, "Hors ligne" once, the account rows greyed (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.clock.setFixedTime(new Date("2026-11-05T13:32:00Z"));
    await mockAccount(page, [AIRWEB_PASS]);
    await page.goto("/titres");
    await expect(page.getByRole("link", { name: "18-64 ans 30 Jours", exact: true })).toBeVisible();
    // The network goes: Airweb and pmgback no longer answer.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route(/airweb\.fr|pmgback\.mobilites-m\.fr|data\.mobilites-m\.fr/, (route) => route.abort("internetdisconnected"));
    await page.reload();
    await expect(page.getByRole("link", { name: "18-64 ans 30 Jours", exact: true })).toBeVisible();
    await expect(page.locator(".saved-note")).toHaveText("Hors ligne");
    const account = page.locator("section[data-offline]");
    await expect(account).toBeVisible();
    await expect(account.getByText("Hors ligne")).toHaveCount(0);
    await expect(account.getByText("Paiement")).toBeVisible();
    await expect(account.getByRole("link")).toHaveCount(0);
    await expect(page.getByText("Impossible de charger.")).toHaveCount(0);
    expect((await axe(page)).violations).toEqual([]);
    await page.screenshot({ path: `test-results/offline-account-${scheme}.png`, fullPage: true });
  });
}

// Upright and narrow: the panel's sizes are checked in safe-areas.spec.ts.
for (const width of [360, 390, 690]) {
  test(`map: the offline pill is as wide as its words, centred, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.setFixedTime(new Date("2026-11-05T13:32:00Z"));
    // Last answered on 20 September at midnight: the longest the pill gets. M never answers.
    await page.addInitScript(() => localStorage.setItem("m_alt_live_at", String(Date.parse("2026-09-19T22:00:00Z"))));
    await page.route("https://data.mobilites-m.fr/**", (route) => route.abort("internetdisconnected"));
    await page.goto("/");
    const pill = page.locator(".offline-pill");
    await expect(pill).toContainText("Données du 20 sept. à 00:00");
    const m = await pill.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const words = el.querySelector(".offline-pill-text")!;
      const icon = el.querySelector("svg")!;
      return {
        x: r.x,
        width: r.width,
        // Icon, words, the gap between them and the side padding.
        content: words.getBoundingClientRect().right - icon.getBoundingClientRect().x + 28,
        clipped: words.scrollWidth > words.clientWidth,
      };
    });
    const gear = (await page.locator(".map-settings").boundingBox())!;
    const side = (await page.locator(".map-buttons").first().boundingBox())!;
    const left = m.x - (gear.x + gear.width);
    const right = side.x - (m.x + m.width);
    console.log(`${width}: pill ${m.width.toFixed(1)}, clear ${left.toFixed(1)} / ${right.toFixed(1)}`);
    expect(Math.abs(m.width - m.content)).toBeLessThanOrEqual(1);
    expect(m.clipped).toBe(false);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(Math.min(left, right)).toBeGreaterThanOrEqual(1);
  });
}

// With nothing but "Hors ligne" to say, the minimum width is what sizes the pill.
for (const [width, height, expected] of [
  [320, 640, 180], // no room for 200: what is left between two 70 px sides
  [360, 844, 200],
  [750, 372, 200], // wide: between the panel and the buttons
] as const) {
  test(`map: the offline pill keeps its minimum width with few words, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    // M never answers and nothing was ever loaded: no time to show under "Hors ligne".
    await page.route("https://data.mobilites-m.fr/**", (route) => route.abort("internetdisconnected"));
    await page.goto("/");
    await expect(page.locator(".map-settings")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    const pill = page.locator(".offline-pill");
    await expect(pill).toHaveText("Hors ligne");
    const p = (await pill.boundingBox())!;
    const before = (await page.locator(width >= 700 ? ".desktop-panel" : ".map-settings").boundingBox())!;
    const side = (await page.locator(".map-buttons").first().boundingBox())!;
    const left = p.x - (before.x + before.width);
    const right = side.x - (p.x + p.width);
    console.log(`${width} short: pill ${p.width.toFixed(1)}, clear ${left.toFixed(1)} / ${right.toFixed(1)}`);
    expect(Math.abs(p.width - expected)).toBeLessThanOrEqual(1);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(Math.min(left, right)).toBeGreaterThanOrEqual(8);
  });
}

test("Compte: once the network is back, the offline note goes and the account rows open again", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockAccount(page, [AIRWEB_PASS]);
  await page.goto("/titres");
  await expect(page.getByRole("link", { name: "18-64 ans 30 Jours", exact: true })).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route(/airweb\.fr|pmgback\.mobilites-m\.fr|data\.mobilites-m\.fr/, (route) => route.abort("internetdisconnected"));
  await page.reload();
  await expect(page.locator(".saved-note")).toHaveText("Hors ligne");
  await expect(page.locator("section[data-offline]")).toBeVisible();
  // The network comes back and the phone says so; nothing else on this page asks M.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mockAccount(page, [AIRWEB_PASS]);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".saved-note")).toHaveCount(0);
  await expect(page.locator("section[data-offline]")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Paiement/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "18-64 ans 30 Jours", exact: true })).toBeVisible();
});

test("map + Horaires: lines that couldn't load come back with the network, even after the phone said online", async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(/data\.mobilites-m\.fr/, (route) => route.abort("internetdisconnected"));
  await page.goto("/horaires");
  const status = page.locator(".map-status:not([hidden])");
  await expect(status).toHaveText("Impossible de charger les lignes. Vérifiez la connexion.");
  // Horaires says so, with a way to try again (it was a blank sheet).
  const sheetError = page.locator(".schedule .stop-error");
  await expect(sheetError).toContainText("Impossible de charger les lignes.");
  await expect(sheetError.getByRole("button", { name: "Réessayer" })).toBeVisible();
  // The phone says online before the network really answers: that try fails too.
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(page.locator(".offline-pill")).toBeVisible();
  // Then M answers: within the 10 s retry gap, the lines are back on the map and in Horaires.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".badge-link").first()).toBeVisible({ timeout: 15_000 });
  await expect(sheetError).toHaveCount(0);
  await expect(status).toHaveCount(0);
  await expect(page.locator(".offline-pill")).toHaveCount(0);
});

test("Hors ligne goes once the network is back, on a page that already shows its data (no page change)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/horaires");
  await expect(page.locator(".badge-link").first()).toBeVisible();
  // The network goes while the lines are on screen: nothing failed, so nothing on the page retries.
  await page.route(/data\.mobilites-m\.fr/, (route) => route.abort("internetdisconnected"));
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator(".offline-pill")).toBeVisible();
  // It comes back: the app asks M itself, without a page change.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".offline-pill")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator(".badge-link").first()).toBeVisible();
});
