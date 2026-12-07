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

  test(`Compte: the kept pass, how old it is, the account rows greyed (${scheme})`, async ({ page }) => {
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
    await expect(page.locator(".saved-note").first()).toHaveText("Hors ligne, données de 14:32");
    const account = page.locator("section[data-offline]");
    await expect(account.getByText("Hors ligne")).toBeVisible();
    await expect(account.getByText("Paiement")).toBeVisible();
    await expect(account.getByRole("link")).toHaveCount(0);
    await expect(page.getByText("Impossible de charger.")).toHaveCount(0);
    expect((await axe(page)).violations).toEqual([]);
    await page.screenshot({ path: `test-results/offline-account-${scheme}.png`, fullPage: true });
  });
}
