import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Itinéraire From / To, against the live M API.
for (const scheme of ["light", "dark"] as const) {
  test(`Itinéraire: find a place, pick it, location asked only then (${scheme})`, async ({ page, context }) => {
    // Reduced motion: axe reads colours, and text still fading in would count as low contrast.
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 45.1892, longitude: 5.7252 });
    await page.goto("/itineraire");
    await expect(page.getByRole("heading", { level: 1, name: "Itinéraire" })).toBeVisible();
    const to = page.getByRole("searchbox", { name: "Arrivée" });
    await to.fill("biblio");
    const places = page.getByRole("region", { name: "Lieux et adresses" });
    await expect(places.getByRole("button").first()).toBeVisible({ timeout: 15_000 });
    // Stops: Grenoble area before "Bibliothèque, Mizoën" (exact name, ~50 km away).
    const stops = page.getByRole("region", { name: "Arrêts", exact: true });
    await expect(stops.getByRole("button").first()).not.toContainText("Mizoën");
    // M itself lists a Chartreuse street first; ours starts in the Grenoble area.
    await expect(places.getByRole("button").first()).not.toContainText("Chartreuse");
    const a11y = await new AxeBuilder({ page })
      .include(".route-panel")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(a11y.violations, JSON.stringify(a11y.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
    await places.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click();
    await expect(to).toHaveValue("Bibliothèque Universitaire Droit et Lettres");
    await expect(page.getByRole("searchbox", { name: "Départ" })).toHaveValue("Ma position");
  });
}

test("Itinéraire: a house number finds the street ('4 rue felix poulat')", async ({ page }) => {
  await page.goto("/itineraire");
  await page.getByRole("searchbox", { name: "Arrivée" }).fill("4 rue felix poulat");
  await expect(
    page.getByRole("region", { name: "Lieux et adresses" }).getByRole("button", { name: /4 Rue Félix Poulat/ })
  ).toBeVisible({ timeout: 15_000 });
});

test("Itinéraire keeps the map behind it on a phone", async ({ page }) => {
  await page.goto("/itineraire");
  await expect(page.locator(".phone-map")).not.toHaveAttribute("data-off");
  await expect(page.locator(".map-gl")).toBeVisible();
});

// Part 2: the trips, from M's live planner.
for (const scheme of ["light", "dark"] as const) {
  test(`Itinéraire: Victor Hugo → the university library lists trips (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/itineraire");
    const from = page.getByRole("searchbox", { name: "Départ" });
    await from.click();
    await from.fill("victor hugo");
    await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
    const to = page.getByRole("searchbox", { name: "Arrivée" });
    await to.click();
    await to.fill("bibliotheque universitaire droit");
    await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
    const trips = page.getByRole("region", { name: "Trajets" });
    await expect(trips.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });
    await expect(trips.getByRole("listitem").first()).toContainText(/\d+ min/);
    const a11y = await new AxeBuilder({ page })
      .include(".route-panel")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(a11y.violations, JSON.stringify(a11y.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
  });
}

// "voiron" put a Grenoble stop "(dir. Voironnais)" first.
test("Itinéraire: 'voiron' lists Voiron itself before stops that only start with it", async ({ page }) => {
  await page.goto("/itineraire");
  await page.getByRole("searchbox", { name: "Arrivée" }).fill("voiron");
  const stops = page.getByRole("region", { name: "Arrêts", exact: true });
  await expect(stops.getByRole("button").first()).toBeVisible({ timeout: 15_000 });
  await expect(stops.getByRole("button").first()).not.toContainText("Voironnais");
});

// switching Carte ↔ Itinéraire drew the sheet full for a frame, then
// sprang it down. When the heights differ it slides from the old one to the new
// one (it jumped): never a full-height flash, never past either height by more than the spring.
test("switching Carte ↔ Itinéraire slides the sheet from the old height to the new one, no flash", async ({ page }) => {
  await page.goto("/");
  await page.locator(".sheet").waitFor();
  await page.waitForTimeout(800);
  for (const tab of ["Itinéraire", "Carte"]) {
    await page.evaluate(() => {
      const w = window as unknown as { __tops: number[] };
      w.__tops = [];
      const t0 = performance.now();
      const tick = () => {
        const s = document.querySelector(".sheet");
        if (s) w.__tops.push(Math.round(s.getBoundingClientRect().top));
        if (performance.now() - t0 < 700) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByRole("link", { name: tab }).click();
    await page.waitForTimeout(800);
    const tops = await page.evaluate(() => (window as unknown as { __tops: number[] }).__tops);
    const before = tops[0];
    const settled = tops[tops.length - 1];
    // From the old screen's position to the new one, every frame between the two (the spring may
    // pass the end by a little): no full-height flash, no jump elsewhere.
    const spring = Math.max(16, Math.abs(settled - before) * 0.08);
    const lo = Math.min(before, settled) - spring;
    const hi = Math.max(before, settled) + spring;
    expect(tops.every((t) => t >= lo && t <= hi), `${tab}: ${tops.join(",")}`).toBe(true);
  }
});


// Part 3: a trip's steps, and the route drawn on the real map.
for (const scheme of ["light", "dark"] as const) {
  test(`Itinéraire: opening a trip shows its steps and draws it on the map (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/itineraire");
    const from = page.getByRole("searchbox", { name: "Départ" });
    await from.click();
    await from.fill("victor hugo");
    await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
    const to = page.getByRole("searchbox", { name: "Arrivée" });
    await to.click();
    await to.fill("bibliotheque universitaire droit");
    await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
    // Tomorrow 10:00: at night M has no tram, only a walk, and this test needs a ride's steps
    // (it failed at 1 a.m.).
    await page.evaluate(() => {
      const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(Date.now() + 86_400_000));
      (window as unknown as { __mAltTrip: { getState(): { setWhen(w: unknown): void } } }).__mAltTrip.getState().setWhen({ kind: "depart", date, minutes: 10 * 60 });
    });
    const trips = page.getByRole("region", { name: "Trajets" });
    await trips.getByRole("button").first().click({ timeout: 20_000 });
    await expect(page).toHaveURL(/trajet=0/);
    await expect(page.getByText(/^Descendre à /).first()).toBeVisible();
    // The real map got the trip: lines + points in its "trip" source, the network faded.
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const m = (window as unknown as { __mAltMap: { getSource(id: string): { getData(): Promise<GeoJSON.FeatureCollection> } } }).__mAltMap;
          return (await m.getSource("trip").getData()).features.length;
        })
      )
      .toBeGreaterThan(3);
    const a11y = await new AxeBuilder({ page })
      .include(".route-panel")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(a11y.violations, JSON.stringify(a11y.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
    await page.goBack();
    await expect(trips).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const m = (window as unknown as { __mAltMap: { getSource(id: string): { getData(): Promise<GeoJSON.FeatureCollection> } } }).__mAltMap;
          return (await m.getSource("trip").getData()).features.length;
        })
      )
      .toBe(0);
  });
}

// Part 4: when and how, against M's live planner.
test("Itinéraire: arrive by 8:00 tomorrow, then by bike from the trip's 'Ou' line (live)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/itineraire");
  const from = page.getByRole("searchbox", { name: "Départ" });
  await from.click();
  await from.fill("victor hugo");
  await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
  const to = page.getByRole("searchbox", { name: "Arrivée" });
  await to.click();
  await to.fill("bibliotheque universitaire droit");
  await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
  const trips = page.getByRole("region", { name: "Trajets" });
  await expect(trips.getByRole("button").first()).toBeVisible({ timeout: 20_000 });

  // Arrive by 08:00 tomorrow: set through the same store the pickers write to (the wheel picker
  // itself is tested with the timetable).
  // The picker: Départ / Arrivée tabs over the wheel (P2).
  await page.getByRole("button", { name: /Heure\s*:\s*Départ/ }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Arrivée" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Terminé" }).click();
  await expect(page.getByRole("button", { name: /Heure\s*:\s*Arrivée/ })).toBeVisible();
  await page.evaluate(() => {
    const d = new Date(Date.now() + 86_400_000);
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
    (window as unknown as { __mAltTrip: { getState(): { setWhen(w: unknown): void } } }).__mAltTrip.getState().setWhen({ kind: "arrive", date, minutes: 8 * 60 });
  });
  await expect(page.getByRole("button", { name: /Heure\s*:\s*Arrivée 08:00/ })).toBeVisible();
  await expect(trips.getByRole("button").first()).toBeVisible({ timeout: 20_000 });
  const ends = await page.locator(".trip-clock").allTextContents();
  expect(ends.length).toBeGreaterThan(0);
  for (const e of ends) {
    const [h, m] = e.split("–")[1].trim().split(":").map(Number);
    expect(h * 60 + m).toBeLessThanOrEqual(8 * 60);
  }

  // no bike toggle by the hour; the trip sheet's "Ou … min à vélo" opens the bike trip.
  await expect(page.getByRole("button", { name: "Vélo" })).toHaveCount(0);
  await trips.getByRole("button").first().click();
  await page.getByRole("button", { name: /min à vélo$/ }).click({ timeout: 20_000 });
  await expect(page).toHaveURL(/trajet=velo/);
  await expect(page.locator(".trip-steps")).toContainText("Pédaler", { timeout: 20_000 });
  await expect(page.getByRole("button", { name: /min en transports$/ })).toBeVisible();
});

// One sheet height for the whole app (was one height per kind): what
// the user drags it to holds everywhere; search, a trip (large) raise it for a while, then it comes back.
test("one sheet height for the whole app; search and a trip raise it for a while", async ({ page }) => {
  const sheet = page.locator(".sheet");
  const at = async (snap: string, where: string) => expect(sheet, where).toHaveAttribute("data-snap", snap);
  // A line opened from its stop (by link: at night a stop has no departure row to tap).
  await page.goto("/?ligne=SEM:C3&arret=SEM:GENVH");
  await expect(page.getByRole("list", { name: "Arrêts de la ligne" })).toBeVisible({ timeout: 15_000 });
  await at("1", "medium at first");
  await page.locator(".sheet-handle").click();
  await at("2", "line, raised by hand");
  await page.getByRole("list", { name: "Arrêts de la ligne" }).getByRole("button").nth(1).click();
  await at("2", "another stop tapped on the rail");
  await page.getByRole("button", { name: "Retour" }).first().click();
  await expect(page.locator(".stop-summary")).toBeVisible();
  await at("2", "the stop: the same height");
  await page.locator(".sheet-handle").focus();
  await page.keyboard.press("ArrowDown");
  await at("1", "the stop, lowered by hand");
  await page.getByRole("link", { name: "Itinéraire" }).click();
  await at("1", "Itinéraire with no destination: 'Vers où ?' at the app's height (I1)");
  const from = page.getByRole("searchbox", { name: "Départ" });
  await from.click();
  await at("2", "a field with the keyboard: large");
  await from.fill("victor hugo");
  await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
  const to = page.getByRole("searchbox", { name: "Arrivée" });
  await to.click();
  await to.fill("bibliotheque universitaire droit");
  await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
  const trips = page.getByRole("region", { name: "Trajets" });
  await expect(trips.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });
  await at("2", "the trip list: still large after both picks, no yo-yo (A2)");
  await trips.getByRole("button").first().click();
  await expect(page.locator(".trip-detail")).toBeVisible();
  await at("2", "a trip opens large");
  // No empty band under the trip's last step: a short trip's sheet stops
  // where its steps end; a long one fills large and scrolls.
  await page.waitForTimeout(900);
  const band = await page.locator(".sheet-body").evaluate((body) => {
    const last = body.querySelector(".trip-steps > li:last-child")!;
    return body.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
  });
  expect(band, "space under the last step").toBeLessThan(40);
  await page.getByRole("button", { name: "Retour aux trajets" }).click();
  await at("1", "back on the list: the app's height");
  await page.getByRole("link", { name: "Carte" }).click();
  await at("1", "Carte: the same height");
});

// iPhone: "2 arrêts · 4 min ⌄" popped (it squashed like a lone button), and a
// trip starting on board had a blue start dot before the line's colour (D1).
test("a trip's steps: the stops toggle never pops; a start on board takes the line's colour", async ({ page }) => {
  await page.goto("/itineraire");
  const from = page.getByRole("searchbox", { name: "Départ" });
  await from.click();
  await from.fill("victor hugo");
  await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
  const to = page.getByRole("searchbox", { name: "Arrivée" });
  await to.click();
  await to.fill("bibliotheque universitaire droit");
  await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
  await page.evaluate(() => {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(Date.now() + 86_400_000));
    (window as unknown as { __mAltTrip: { getState(): { setWhen(w: unknown): void } } }).__mAltTrip.getState().setWhen({ kind: "depart", date, minutes: 10 * 60 });
  });
  await page.getByRole("region", { name: "Trajets" }).getByRole("button").first().click({ timeout: 20_000 });
  const toggle = page.locator(".step-via-toggle").first();
  await expect(toggle).toBeVisible();
  await page.waitForTimeout(900); // the sheet slides up to large (a trip): press once it's still
  const box = (await toggle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 0; i < 4; i++) {
    expect(await toggle.evaluate((el) => `${getComputedStyle(el).animationName} ${getComputedStyle(el).transform}`)).toBe("none none");
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  // Large = everything: the stops passed start unfolded, the press folds them.
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // Starting on board: one row "○ (B) Victor Hugo", the ○ in the line's colour.
  const first = page.locator(".trip-steps > li").first();
  await expect(first.locator(".step-line")).toContainText("Victor Hugo");
  await expect(page.locator(".trip-steps > li", { hasText: "Victor Hugo" })).toHaveCount(1);
  const colours = await page.evaluate(() => {
    const dot = document.querySelector<HTMLElement>(".trip-steps .step-dot")!;
    const rail = document.querySelector<HTMLElement>(".trip-steps .step-rail")!;
    return { dot: getComputedStyle(dot).getPropertyValue("--step-color"), rail: getComputedStyle(rail).getPropertyValue("--step-color") };
  });
  expect(colours.dot).toBe(colours.rail);
});

// On iPhone a tap on a low field slid the whole app up under the keyboard.
// The sheet focuses a tapped field itself, without scrolling; the field still gets the keyboard.
test.describe("a tap on a sheet's field", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("focuses it and raises the sheet, the page never scrolls", async ({ page }) => {
    await page.goto("/itineraire");
    const sheet = page.locator(".sheet");
    await expect(sheet).toHaveAttribute("data-snap", "1");
    const to = page.getByRole("searchbox", { name: "Arrivée" });
    await to.tap();
    await expect(to).toBeFocused();
    await expect(sheet).toHaveAttribute("data-snap", "2");
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});
