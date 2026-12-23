import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockEvents, mockLine, mockStop } from "./mocks";
import { CABLE_CALENDAR, CLUSTERS, EVENTS, PARKINGS } from "../src/test/fixtures";

// Real-map checks (live M API + OpenFreeMap). They guard against the
// bugs that unit tests can't see: a 0 px map, a worker that fails to load,
// and stops that never reach the map.

type MapHandle = {
  getSource(id: string): { getData(): Promise<GeoJSON.FeatureCollection> } | undefined;
  queryRenderedFeatures(opts: { layers: string[] }): unknown[];
  getLayoutProperty(layer: string, name: string): unknown;
  project(lngLat: [number, number]): { x: number; y: number };
  jumpTo(opts: { zoom: number; center?: [number, number] }): void;
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  loaded(): boolean;
  isMoving(): boolean;
};

async function waitForMap(page: Page) {
  await page.waitForFunction(() => {
    const m = (window as unknown as { __mAltMap?: MapHandle }).__mAltMap;
    return !!m && m.loaded() && !m.isMoving();
  }, undefined, { timeout: 30_000 });
}

// Timetable tests depend on the hour: at night tram A's next page jumps to 5:xx and bus 15 runs
// too few Les Arnauds trips to name the branch. Pin the browser clock to the next weekday,
// 10:00 UTC (11:00 or 12:00 in Grenoble); M's API answers for any future time.
function nextWeekdayMorning(): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(10, 0, 0, 0);
  return d;
}

async function sourceSize(page: Page, id: string) {
  return page.evaluate(async (sourceId) => {
    const m = (window as unknown as { __mAltMap: MapHandle }).__mAltMap;
    return (await m.getSource(sourceId)?.getData())?.features.length ?? 0;
  }, id);
}

test("the map fills the screen and draws lines and stops", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await waitForMap(page);

  const box = await page.locator(".map-gl").boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(400);
  await expect.poll(() => sourceSize(page, "network-lines"), { timeout: 20_000 }).toBeGreaterThan(100);
  await expect.poll(() => sourceSize(page, "network-stops"), { timeout: 20_000 }).toBeGreaterThan(1000);
  expect(errors.filter((e) => /worker/i.test(e))).toEqual([]);
});

test("the settings button floats top-left; the credits sit just above the sheet", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const profile = await page.getByRole("link", { name: "Réglages" }).boundingBox();
  expect(profile).toMatchObject({ x: 12, y: 12, width: 46, height: 46 });
  // The credits ⓘ sits bottom-left of the visible map, just above the sheet (+ / − took the bottom right).
  const credits = await page.locator(".maplibregl-ctrl-attrib").boundingBox();
  const sheet = await page.locator(".sheet").evaluate((el) => el.getBoundingClientRect().top);
  expect(credits!.x).toBeLessThan(20);
  const zoom = await page.locator(".map-zoom").boundingBox();
  expect(zoom!.x + zoom!.width).toBeGreaterThan(390 - 20);
  expect(zoom!.y + zoom!.height).toBeLessThanOrEqual(sheet);
  expect(credits!.y + credits!.height).toBeLessThanOrEqual(sheet);
  expect(credits!.y + credits!.height).toBeGreaterThan(sheet - 30);
  // The search field now has the sheet's full width.
  const search = await page.locator(".home-sheet .search-field").boundingBox();
  expect(search!.width).toBeGreaterThan(340);
  await page.getByRole("link", { name: "Réglages" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Réglages" })).toBeVisible();
});

test("a stop opened from a link is centred, highlighted and listed", async ({ page }) => {
  await page.goto("/?arret=SEM%3AGENVH");
  await expect(page.getByRole("heading", { level: 2, name: "Victor Hugo" })).toBeVisible();
  // Live departures from the real API (or the honest "none" text late at night).
  await expect(
    page.getByRole("list", { name: "Prochains départs" }).or(page.getByText("Aucun départ prévu pour le moment."))
  ).toBeVisible({ timeout: 15_000 });
  await waitForMap(page);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.queryRenderedFeatures({ layers: ["stops-selected"] }).length
      ),
      { timeout: 20_000 }
    )
    .toBeGreaterThan(0);
});

// Stops fade in from zoom 12, so the map shows them as it opens (12.5);
// below 12 there are none, so the zoomed-out view stays clear.
test("stop dots show from zoom 12, none below", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const dotsAt = (zoom: number) =>
    page.evaluate(async (z) => {
      const m = (window as unknown as { __mAltMap: MapHandle }).__mAltMap;
      m.jumpTo({ zoom: z });
      await new Promise<void>((r) => { const tick = () => (m.loaded() ? r() : setTimeout(tick, 50)); setTimeout(tick, 100); });
      return m.queryRenderedFeatures({ layers: ["stops"] }).length;
    }, zoom);
  await expect.poll(() => dotsAt(12.5), { timeout: 20_000 }).toBeGreaterThan(50);
  expect(await dotsAt(11.8)).toBe(0);
});

test("tapping a stop dot on the map opens that stop", async ({ page }) => {
  await page.goto("/?arret=SEM%3AGENVH"); // zoomed in, so stop dots are drawn
  await waitForMap(page);
  await page.getByRole("button", { name: "Fermer l'arrêt" }).click();
  await waitForMap(page);

  // Pick a rendered stop dot above the sheet and tap it.
  const target = await page.evaluate(() => {
    const m = (window as unknown as { __mAltMap: MapHandle }).__mAltMap;
    const dots = m.queryRenderedFeatures({ layers: ["stops"] }) as {
      geometry: { coordinates: [number, number] };
      properties: { name: string };
    }[];
    for (const d of dots) {
      const p = m.project(d.geometry.coordinates);
      if (p.y > 80 && p.y < 420 && p.x > 30 && p.x < 330) return { x: p.x, y: p.y, name: d.properties.name };
    }
    return null;
  });
  expect(target).not.toBeNull();
  await page.mouse.click(target!.x, target!.y);
  await expect(page.getByRole("heading", { level: 2, name: target!.name })).toBeVisible();
  await expect(page).toHaveURL(/arret=/);
});

test("clicking the sheet handle with a mouse changes the sheet height", async ({ page }) => {
  await page.goto("/");
  const sheet = page.locator(".sheet");
  await expect(sheet).toHaveAttribute("data-snap", "1");
  await page.locator(".sheet-handle").click();
  await expect(sheet).toHaveAttribute("data-snap", "2");
  await page.locator(".sheet-handle").click();
  await expect(sheet).toHaveAttribute("data-snap", "0");
});

test("dragging the sheet handle up with a mouse opens the sheet fully", async ({ page }) => {
  await page.goto("/");
  const sheet = page.locator(".sheet");
  await expect(sheet).toHaveAttribute("data-snap", "1");
  // The sheet measures the screen, then slides into place (0.3 s): wait until it stops moving,
  // or the mouse lands where the handle was mid-slide.
  let g = (await page.locator(".sheet-grab").boundingBox())!;
  await expect
    .poll(async () => {
      const now = (await page.locator(".sheet-grab").boundingBox())!;
      const still = Math.abs(now.y - g.y) < 1;
      g = now;
      return still && now.y > 300;
    })
    .toBe(true);
  const x = g.x + 60;
  const y = g.y + g.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) {
    await page.mouse.move(x, y - i * 20);
    await page.waitForTimeout(16); // like a real hand: one move per frame
  }
  await page.mouse.up();
  await expect(sheet).toHaveAttribute("data-snap", "2");
});

test("one flick up from the smallest sheet opens it fully", async ({ page }) => {
  await page.goto("/");
  const sheet = page.locator(".sheet");
  await page.locator(".sheet-handle").click();
  await page.locator(".sheet-handle").click();
  await expect(sheet).toHaveAttribute("data-snap", "0");
  // Wait until the handle has stopped sliding: still across two reads 150 ms apart (a first read
  // could come before the slide starts).
  await page.waitForTimeout(150);
  let g = (await page.locator(".sheet-grab").boundingBox())!;
  await expect
    .poll(
      async () => {
        const now = (await page.locator(".sheet-grab").boundingBox())!;
        const still = Math.abs(now.y - g.y) < 1;
        g = now;
        return still;
      },
      { intervals: [150] }
    )
    .toBe(true);
  const x = g.x + 60;
  const y = g.y + g.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(x, y - i * 18);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await expect(sheet).toHaveAttribute("data-snap", "2");
});

test("just above the sheet's edge, the centre taps and drags like the handle, the sides don't", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const sheet = page.locator(".sheet");
  await expect(sheet).toHaveAttribute("data-snap", "1");
  // Settled: still across two reads 150 ms apart.
  const settledTop = async () => {
    let last = -1;
    await expect
      .poll(
        async () => {
          const y = (await sheet.boundingBox())!.y;
          const still = Math.abs(y - last) < 0.5;
          last = y;
          return still;
        },
        { intervals: [150] }
      )
      .toBe(true);
    return last;
  };
  let top = await settledTop();
  const hit = (x: number) =>
    page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute("class"), [x, top - 9] as const);
  expect(await hit(45)).toContain("maplibregl-canvas"); // outside the strip: still the map
  expect(await hit(195)).toBe("sheet-grab");
  // The side buttons stay clear of the strip.
  const credits = (await page.locator(".maplibregl-ctrl-attrib").boundingBox())!;
  expect(credits.x + credits.width).toBeLessThanOrEqual(58);
  expect((await page.locator(".map-zoom").boundingBox())!.x).toBeGreaterThanOrEqual(390 - 58);

  await page.touchscreen.tap(195, top - 9);
  await expect(sheet).toHaveAttribute("data-snap", "2");
  await page.locator(".sheet-handle").click();
  await expect(sheet).toHaveAttribute("data-snap", "0");

  top = await settledTop();
  await page.mouse.move(195, top - 9);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) {
    await page.mouse.move(195, top - 9 - i * 24);
    await page.waitForTimeout(16); // like a real hand: one move per frame
  }
  await page.mouse.up();
  await expect(sheet).toHaveAttribute("data-snap", "2");
});

for (const [width, height] of [[390, 844], [360, 640]]) {
  test(`open map credits switch off the strip above the sheet (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await waitForMap(page);
    const button = page.locator(".maplibregl-ctrl-attrib-button");
    const link = page.locator(".maplibregl-ctrl-attrib").getByRole("link", { name: "OpenStreetMap" });
    const hit = (x: number, y: number) =>
      page.evaluate(([px, py]) => {
        const el = document.elementFromPoint(px, py);
        return el?.closest("a")?.textContent ?? el?.getAttribute("class");
      }, [x, y] as const);
    const aboveSheet = async () => hit(195, (await page.locator(".sheet").boundingBox())!.y - 9);
    await expect.poll(aboveSheet).toBe("sheet-grab");

    await button.click();
    await expect(link).toBeVisible();
    // The bottom 3 px of the link: the part the strip would cover.
    await expect
      .poll(async () => {
        const box = (await link.boundingBox())!;
        return hit(box.x + box.width / 2, box.y + box.height - 1.5);
      })
      .toBe("OpenStreetMap");

    await button.click();
    await expect(link).toBeHidden();
    await expect.poll(aboveSheet).toBe("sheet-grab");
  });
}

// The open box must stop before the + / − buttons, or they hide words.
for (const language of ["fr", "en"]) {
  test(`open map credits end before the zoom buttons, every letter readable (${language})`, async ({ page }) => {
    await page.addInitScript(
      (saved) => localStorage.setItem("m_alt_settings", saved),
      JSON.stringify({ state: { language }, version: 0 })
    );
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    await waitForMap(page);
    const credits = page.locator(".maplibregl-ctrl-attrib");
    await page.locator(".maplibregl-ctrl-attrib-button").click();
    await expect(credits.getByRole("link", { name: "OpenStreetMap" })).toBeVisible();
    await expect(credits).toContainText(language === "fr" ? "Données transport" : "Transit data");

    for (const [width, height] of [[360, 640], [390, 844], [430, 932]]) {
      await page.setViewportSize({ width, height });
      // The sheet slides to its new height and the box follows: wait until both have stopped,
      // with the box resting on the sheet (its 8 px margin).
      let last = "";
      await expect
        .poll(
          async () => {
            const box = (await credits.boundingBox())!;
            const sheet = (await page.locator(".sheet").boundingBox())!;
            const now = JSON.stringify([box, sheet]);
            const still = now === last && Math.abs(sheet.y - box.y - box.height - 8) < 1;
            last = now;
            return still;
          },
          { intervals: [300] }
        )
        .toBe(true);

      const box = (await credits.boundingBox())!;
      const zoom = (await page.locator(".map-zoom").boundingBox())!;
      expect.soft(box.x + box.width, `box right edge at ${width} px`).toBeLessThanOrEqual(zoom.x);

      const letters = await credits.evaluate((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let read = 0;
        let covered = "";
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent ?? "";
          for (let i = 0; i < text.length; i++) {
            if (!text[i].trim()) continue;
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const r = range.getBoundingClientRect();
            if (!r.width) continue;
            read++;
            if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) covered += text[i];
          }
        }
        return { read, covered };
      });
      expect(letters.read, `letters read at ${width} px`).toBeGreaterThan(20);
      expect.soft(letters.covered, `hidden letters at ${width} px`).toBe("");
    }
  });
}

test("buses are drawn at the opening zoom, and the bus switch hides them", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const rendered = () =>
    page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.queryRenderedFeatures({ layers: ["lines-bus"] }).length);
  await expect.poll(rendered, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Sur la carte" }).click();
  await page.getByRole("switch", { name: "Bus M réso" }).click();
  await expect.poll(rendered).toBe(0);
});

test("the lines sheet switches a group off on the real map, and closes", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  const button = page.getByRole("button", { name: "Sur la carte" });
  await button.click();
  const sheet = page.getByRole("dialog", { name: "Sur la carte" });
  await expect(sheet).toBeVisible();
  // Mini badges come from the live routes data (decorative: hidden from screen readers,
  // the subtitle already lists the lines). 2 trams + 2 Chrono + 2 buses + 1 coach
  // + the cable car.
  await expect(sheet.locator(".badge-stack .line-badge")).toHaveCount(8);
  await expect(page.getByRole("switch", { name: "Trams" })).toHaveAccessibleDescription("A, B, C, D, E");

  const tramVisibility = () =>
    page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.getLayoutProperty("lines-tram", "visibility"));
  expect(await tramVisibility()).toBe("visible");
  await page.getByRole("switch", { name: "Trams" }).click();
  await expect.poll(tramVisibility).toBe("none");

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(button).toBeFocused();
});

test("a service layer switched on draws its pins; a tap opens the card", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  expect(await sourceSize(page, "pois")).toBe(0); // all off by default
  await page.getByRole("button", { name: "Sur la carte" }).click();
  await page.getByRole("switch", { name: "Parkings" }).click();
  await page.keyboard.press("Escape");
  // 72 car parks from M; some carry a live count on their pill.
  await expect.poll(() => sourceSize(page, "pois"), { timeout: 20_000 }).toBeGreaterThan(50);
  // Hoche - Centre, in the city centre: tap its pin.
  await page.evaluate(() => (window as unknown as { __mAltMap: { jumpTo(o: object): void } }).__mAltMap.jumpTo({ center: [5.726327, 45.185748], zoom: 15 }));
  await waitForMap(page);
  const hits = () =>
    page.evaluate(() =>
      (window as unknown as { __mAltMap: MapHandle }).__mAltMap.queryRenderedFeatures({ layers: ["pois-major", "pois-parking-early", "pois-parking-live"] }).length
    );
  await expect.poll(hits, { timeout: 10_000 }).toBeGreaterThan(0);
  const pt = await page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.project([5.726327, 45.185748]));
  const box = (await page.locator(".map-gl").boundingBox())!;
  await page.mouse.click(box.x + pt.x - 8, box.y + pt.y);
  await expect(page.getByRole("heading", { level: 2, name: "Hoche - Centre" })).toBeVisible();
  await expect(page).toHaveURL(/lieu=parking%3A38185-P-003/);
  await expect(page.getByText("Rue François Raoult, 38000 Grenoble")).toBeVisible();
});

test("with reduced motion, closing the lines sheet still gives focus back", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const button = page.getByRole("button", { name: "Sur la carte" });
  await button.click();
  await expect(page.getByRole("dialog", { name: "Sur la carte" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

// The opened map credits were black on the dark surface (MapLibre's CSS won). Check both themes.
for (const scheme of ["light", "dark"] as const) {
  test(`the opened map credits are readable (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    await waitForMap(page);
    const credits = page.locator(".maplibregl-ctrl-attrib");
    if (!(await credits.evaluate((el) => el.classList.contains("maplibregl-compact-show")))) {
      await page.locator(".maplibregl-ctrl-attrib-button").click();
    }
    await expect(credits).toHaveClass(/maplibregl-compact-show/);
    await expect(credits).toContainText("Données transport : M (SMMAG)");
    const results = await new AxeBuilder({ page })
      .include(".maplibregl-ctrl-attrib")
      .withTags(["wcag2aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
  });
}

// The sheet over the dimmed map: axe with colour contrast, both themes.
for (const scheme of ["light", "dark"] as const) {
  test(`no accessibility violations in the lines sheet (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/");
    await page.getByRole("button", { name: "Sur la carte" }).click();
    await expect(page.getByRole("switch", { name: "Trams" })).toHaveAccessibleDescription(/A, B/);
    const results = await new AxeBuilder({ page })
      .include(".modal-panel")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]), null, 1)).toEqual([]);
  });
}

test("the star makes the stop a favourite tile with live times on the home sheet", async ({ page }) => {
  await page.goto("/?arret=SEM%3AGENVH");
  const star = page.getByRole("button", { name: "Favori" });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Fermer l'arrêt" }).click();
  const tile = page.locator(".tile").filter({ hasText: "Victor Hugo" });
  await expect(tile).toBeVisible();
  // Live data: two rows with a time, or the honest "none" text late at night.
  await expect(tile.locator(".tile-row").first().or(tile.getByText("Pas de départ prévu"))).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.locator(".tile").filter({ hasText: "Victor Hugo" })).toBeVisible(); // kept on the device
});

test("search: the sheet opens fully, 'vict' finds Victor Hugo first, tapping opens it", async ({ page }) => {
  await page.goto("/");
  const field = page.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" });
  await field.click();
  // The sheet rises to full height so the results have room above the keyboard.
  await expect.poll(async () => (await page.locator(".sheet-grab").boundingBox())!.y).toBeLessThan(200);
  await field.fill("vict");
  const stops = page.getByRole("region", { name: "Arrêts" });
  // M's live data: more time when the suite runs in parallel (flaky at 5 s once).
  // Starts with the name: the row then reads its lines once M's lines arrive.
  await expect(stops.getByRole("link").first()).toHaveText(/^Victor Hugo, Grenoble(lignes |$)/, { timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Lignes" }).getByRole("link", { name: /Ligne C3/ })).toBeVisible({ timeout: 15_000 });
  await stops.getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 2, name: "Victor Hugo" })).toBeVisible();
  await expect(page).toHaveURL(/arret=SEM%3AGENVH/);
});

for (const scheme of ["light", "dark"] as const) {
  test(`no accessibility violations in search results (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" }).fill("gare");
    await expect(page.getByRole("region", { name: "Arrêts", exact: true })).toBeVisible({ timeout: 15_000 });
    const results = await new AxeBuilder({ page })
      .include(".home-sheet")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
  });
}

// Nearby stops (spec §1h): only after a tap on "Me localiser"; computed on the device.
// Position = in front of Victor Hugo (live stop list, so its code is checked, not a count).
for (const scheme of ["light", "dark"] as const) {
  test(`"Me localiser" lists the 3 nearest stops on home (${scheme})`, async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 45.1892, longitude: 5.7252 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/");
    // Nearby stops live in the home sheet's large size.
    await page.locator(".sheet-handle").click();
    await expect(page.locator(".sheet")).toHaveAttribute("data-size", "large");
    await expect(page.getByRole("heading", { name: "À proximité" })).toHaveCount(0); // never before the tap
    await page.getByRole("button", { name: "Me localiser" }).click();
    const section = page.getByRole("region", { name: "À proximité" });
    const cards = section.locator(".tile");
    // The 3 nearest, empty or not: Victor Hugo first.
    await expect(cards.first()).toContainText("Victor Hugo", { timeout: 15_000 });
    await expect(cards).toHaveCount(3);
    await expect(cards.first().locator(".tile-distance")).toHaveText(/^à \d+ m$/);
    await expect(cards.first()).toHaveAttribute("href", "/?arret=SEM%3AGENVH");
    // The SNCF "RE" coach stop next door has no times in M at all: left out.
    await expect(section.getByText("Grenoble-Victor-Hugo")).toHaveCount(0);
    const results = await new AxeBuilder({ page })
      .include(".home-sheet")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations, JSON.stringify(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
  });
}

test("SNCF coaches show their own number, not four identical TER logos", async ({ page }) => {
  await page.goto("/?arret=SNC%3AOCE87697474"); // Grenoble-Victor-Hugo: E01, E02, E08, E09
  await expect(page.getByRole("heading", { level: 2, name: "Grenoble-Victor-Hugo" })).toBeVisible({ timeout: 15_000 });
  const sheet = page.locator(".sheet");
  await expect(sheet.getByText("E01", { exact: true }).first()).toBeVisible();
  await expect(sheet.getByText("TER", { exact: true })).toHaveCount(0);
});

// A line opened from Horaires after "Me localiser": its map frames the line,
// with the user's dot when within 1 km of it; it no longer flies to the user instead.
async function openLineAFromHoraires(page: Page) {
  await page.goto("/");
  await waitForMap(page);
  await page.getByRole("button", { name: "Me localiser" }).click();
  await page.getByRole("link", { name: "Horaires" }).click();
  await page.locator('a[href="/horaires/SEM%3AA"]').first().click();
  await expect(page).toHaveURL(/\/horaires\/SEM(%3A|:)A/);
  await waitForMap(page);
  await page.waitForTimeout(800); // fitBounds animation (600 ms)
  await waitForMap(page);
}

async function mapShows(page: Page, lon: number, lat: number) {
  return page.evaluate(
    ([x, y]) => (window as unknown as { __mAltMap: { getBounds(): { contains(p: [number, number]): boolean } } }).__mAltMap.getBounds().contains([x, y]),
    [lon, lat] as const
  );
}

test("a line opened from Horaires frames the line and me when I'm near it", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 45.1892, longitude: 5.7252 }); // Victor Hugo, on line A
  await openLineAFromHoraires(page);
  expect(await mapShows(page, 5.7252, 45.1892)).toBe(true); // me
  expect(await mapShows(page, 5.67235, 45.1971)).toBe(true); // La Poya end of line A (Fontaine)
  expect(await mapShows(page, 5.70362, 45.13785)).toBe(true); // L'Étoile end (Pont-de-Claix)
});

test("a line opened from Horaires frames only the line when I'm far from it", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 45.06, longitude: 5.78 }); // Vizille, ~6 km from line A
  await openLineAFromHoraires(page);
  expect(await mapShows(page, 5.78, 45.06)).toBe(false);
  expect(await mapShows(page, 5.7252, 45.1892)).toBe(true); // the line is framed
});

// A line open shows only its own stops, and tapping one makes it the line's
// stop in the same tab (from Horaires it used to jump to Carte).
test("a line in Horaires: the map shows only its stops, and a tap on one stays in Horaires", async ({ page }) => {
  await page.goto("/horaires/SEM%3AA");
  await waitForMap(page);
  type M = { getFilter(id: string): unknown; jumpTo(o: object): void; project(p: [number, number]): { x: number; y: number }; getCanvas(): HTMLCanvasElement };
  await page.waitForFunction(() => JSON.stringify((window as unknown as { __mAltMap: M }).__mAltMap.getFilter("stops")).includes("SEM:GENVH"));
  // Line A's own stops only: a few dozen codes, not the network's thousands.
  const count = await page.evaluate(() => ((window as unknown as { __mAltMap: M }).__mAltMap.getFilter("stops") as [string, unknown, [string, string[]]])[2][1].length);
  expect(count).toBeGreaterThan(20);
  expect(count).toBeLessThan(80);
  // Lower the sheet, then tap Victor Hugo on the map.
  await page.locator(".sheet-handle").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(1200);
  // Victor Hugo where the map has it (M's position, not a guess), in the middle of the map.
  type Q = M & { querySourceFeatures(id: string, o: object): { geometry: { coordinates: [number, number] } }[] };
  await page.evaluate(() => (window as unknown as { __mAltMap: M }).__mAltMap.jumpTo({ center: [5.7252, 45.1891], zoom: 15 }));
  await waitForMap(page);
  const vh = await page.evaluate(
    () => (window as unknown as { __mAltMap: Q }).__mAltMap.querySourceFeatures("network-stops", { filter: ["==", ["get", "code"], "SEM:GENVH"] })[0].geometry.coordinates
  );
  await page.evaluate((c) => (window as unknown as { __mAltMap: M }).__mAltMap.jumpTo({ center: c, zoom: 16, padding: { top: 0, bottom: 0, left: 0, right: 0 } }), vh);
  await waitForMap(page);
  const at = await page.evaluate((c) => {
    const m = (window as unknown as { __mAltMap: M }).__mAltMap;
    const r = m.getCanvas().getBoundingClientRect();
    const p = m.project(c);
    return { x: r.left + p.x, y: r.top + p.y };
  }, vh);
  await page.mouse.click(at.x, at.y);
  await expect(page).toHaveURL(/\/horaires\/SEM(%3A|:)A\?.*arret=SEM(%3A|:)GENVH/);
  await expect(page.locator(".rail-stop[data-here]")).toContainText("Victor Hugo");
});

// The first stop tapped after opening the app didn't zoom until the sheet changed
// height. A stop tapped on the map is centred above the sheet, at zoom 15 or closer, at once.
test("phone: a stop tapped on the map is centred and zoomed above the sheet at once", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  type Q = {
    jumpTo(o: object): void;
    getZoom(): number;
    project(p: [number, number]): { x: number; y: number };
    getCanvas(): HTMLCanvasElement;
    querySourceFeatures(id: string, o: object): { geometry: { coordinates: [number, number] } }[];
  };
  await page.evaluate(() => (window as unknown as { __mAltMap: Q }).__mAltMap.jumpTo({ center: [5.7252, 45.1891], zoom: 13.5 }));
  await waitForMap(page);
  const vh = await page.evaluate(
    () => (window as unknown as { __mAltMap: Q }).__mAltMap.querySourceFeatures("network-stops", { filter: ["==", ["get", "code"], "SEM:GENVH"] })[0].geometry.coordinates
  );
  // Move it off-centre first, so "centred" means the map moved.
  await page.evaluate((c) => (window as unknown as { __mAltMap: Q }).__mAltMap.jumpTo({ center: [c[0] + 0.004, c[1] + 0.002], zoom: 13.5 }), vh);
  await waitForMap(page);
  const at = await page.evaluate((c) => {
    const m = (window as unknown as { __mAltMap: Q }).__mAltMap;
    const r = m.getCanvas().getBoundingClientRect();
    const p = m.project(c);
    return { x: r.left + p.x, y: r.top + p.y };
  }, vh);
  await page.mouse.click(at.x, at.y);
  await expect(page).toHaveURL(/arret=SEM(%3A|:)GENVH/);
  await page.waitForTimeout(1200); // one sheet animation (560 ms) and some
  const after = await page.evaluate((c) => {
    const m = (window as unknown as { __mAltMap: Q }).__mAltMap;
    const p = m.project(c);
    const sheetTop = document.querySelector(".sheet")!.getBoundingClientRect().top - m.getCanvas().getBoundingClientRect().top;
    return { zoom: m.getZoom(), x: p.x, y: p.y, w: m.getCanvas().clientWidth, sheetTop };
  }, vh);
  expect(after.zoom).toBeGreaterThanOrEqual(14.99);
  expect(Math.abs(after.x - after.w / 2)).toBeLessThan(20);
  expect(Math.abs(after.y - after.sheetTop / 2)).toBeLessThan(40); // the middle of what the sheet leaves
});

// Phone: the map is kept alive behind the other tabs, so coming back to it
// shows the same, already drawn map; and the screen over it still lets drags reach the map.
// Horaires is drawn over the map now; Compte still hides it.
test("phone: back from Compte, the same map is shown at once and can still be dragged", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  await page.evaluate(() => {
    const w = window as unknown as { __mAltMap: unknown; __firstMap: unknown };
    w.__firstMap = w.__mAltMap;
  });
  await page.getByRole("link", { name: "Horaires" }).click();
  await expect(page.locator(".phone-map")).not.toHaveAttribute("data-off");
  await page.getByRole("link", { name: "Compte" }).click();
  await expect(page.locator(".phone-map")).toHaveAttribute("data-off");
  await expect(page.locator(".map-gl")).toBeHidden();
  await page.getByRole("link", { name: "Carte" }).click();
  await expect(page.locator(".map-gl")).toBeVisible();
  expect(
    await page.evaluate(() => {
      const w = window as unknown as { __mAltMap: unknown; __firstMap: unknown };
      return w.__mAltMap === w.__firstMap;
    })
  ).toBe(true);
  expect(await sourceSize(page, "network-lines")).toBeGreaterThan(100);

  type Centre = { getCenter(): { lng: number; lat: number } };
  // The sheet slides back in first; drag once the map is what's under the finger.
  await page.waitForFunction(() => document.elementFromPoint(200, 300)?.classList.contains("maplibregl-canvas"));
  const before = await page.evaluate(() => (window as unknown as { __mAltMap: Centre }).__mAltMap.getCenter());
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(120, 220, { steps: 8 });
  await page.mouse.up();
  await waitForMap(page);
  const after = await page.evaluate(() => (window as unknown as { __mAltMap: Centre }).__mAltMap.getCenter());
  expect(Math.abs(after.lng - before.lng) + Math.abs(after.lat - before.lat)).toBeGreaterThan(0.0005);
  // The map buttons over it still work.
  await page.getByRole("button", { name: "Sur la carte" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

// Motion rule 1 "never blank": after a refresh on a line's fiche, the first
// tap on "Arrêts" showed only "Chargement des horaires…" for a moment (its page was not asked yet).
test("after a refresh on the fiche, Arrêts shows the stops at once, never an empty loading", async ({ page }) => {
  await page.goto("/horaires/SEM%3AA?fiche=1&sens=0");
  await expect(page.locator(".timetable tr").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2500); // the stops' page is fetched in the background meanwhile
  await page.evaluate(() => {
    const w = window as unknown as { __sawLoading: boolean };
    w.__sawLoading = false;
    new MutationObserver(() => {
      if (document.querySelector(".line-summary [role=status]")?.textContent?.includes("Chargement")) w.__sawLoading = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.getByRole("button", { name: "Arrêts" }).click();
  await expect(page.locator(".rail-stop").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __sawLoading: boolean }).__sawLoading)).toBe(false);
});

// tapping a departure while the stop's sheet was still sliding in scrolled the
// sheet's box (focus on its heading), so back on the stop the sheet sat at the top, half empty.
test("tapping fast through stop → line → back leaves the sheet in place, never half empty", async ({ page }) => {
  await mockStop(page); // M sends no departures at night: the rows must exist at any hour
  await mockLine(page);
  await page.goto("/?arret=SEM%3AGENVH");
  await page.locator(".stop-row").first().click({ timeout: 20_000 });
  await expect(page).toHaveURL(/ligne=/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 2, name: "Victor Hugo" })).toBeVisible();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => document.querySelector(".map-screen")?.scrollTop)).toBe(0);
  const top = await page.evaluate(() => document.querySelector(".sheet")!.getBoundingClientRect().top);
  expect(top).toBeGreaterThan(300); // still at its middle height, the map visible above
});

// "Verdun – Préfecture" (trams) and "Verdun - Préfecture" (C9) are
// two stops 7 m apart. Search shows both with their lines; a tap on the spot asks which one.
test("Verdun: search lists both stops with their lines; a map tap on two stops asks which one", async ({ page }) => {
  await page.goto("/");
  await waitForMap(page);
  await page.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" }).fill("verdun prefecture");
  const stops = page.getByRole("region", { name: "Arrêts", exact: true });
  await expect(stops.getByRole("link", { name: /Verdun – Préfecture.*lignes .*\bA\b/ })).toBeVisible({ timeout: 20_000 });
  await expect(stops.getByRole("link", { name: /Verdun - Préfecture.*lignes C9/ })).toBeVisible({ timeout: 20_000 });

  // The two Verdun stops are ~70 m apart since M moved them. Huez's AgorAlp pair
  // was used next, until M made its Transaltitude twin a hidden alias. Voiron's
  // "GARE NORD 01…05" bays (shown "Gare Nord 01"…) sit on one point.
  await page.goto("/?arret=TPV%3AS1002186"); // centred and zoomed on it
  await waitForMap(page);
  await page.getByRole("button", { name: "Fermer l'arrêt" }).click();
  await waitForMap(page);
  const dot = await page.evaluate(async () => {
    const m = (window as unknown as { __mAltMap: { getSource(id: string): { getData(): Promise<GeoJSON.FeatureCollection> }; project(c: [number, number]): { x: number; y: number } } }).__mAltMap;
    const f = (await m.getSource("network-stops").getData()).features.find((x) => x.properties?.code === "TPV:S1002186");
    return f ? m.project((f.geometry as GeoJSON.Point).coordinates as [number, number]) : null;
  });
  expect(dot).not.toBeNull();
  await page.mouse.click(dot!.x, dot!.y);
  const dialog = page.getByRole("dialog", { name: "Quel arrêt ?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Gare Nord 01/ })).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole("button", { name: /Gare Nord 02/ }).click();
  await expect(page).toHaveURL(/arret=TPV%3AS1002187/);
});

// A row of a scrolling list never pops; its rounded grey shows only
// once the finger has stayed 0.1 s, so scrolling over rows lights nothing. Checked on a button
// row (a line's stop) and a link row (a search result): the squash once still won on buttons.
test("pressing a list row: no squash, grey only after a short hold", async ({ page }) => {
  const check = async (row: import("@playwright/test").Locator) => {
    await expect(row).toBeVisible({ timeout: 15_000 });
    // Press once the row has stopped moving (a sheet sliding or a list scrolling into place).
    let last = "";
    await expect
      .poll(async () => {
        const b = await row.boundingBox();
        const now = b ? `${Math.round(b.x)},${Math.round(b.y)}` : "";
        const still = now !== "" && now === last;
        last = now;
        return still;
      }, { intervals: [150], timeout: 10_000 })
      .toBe(true);
    const box = (await row.boundingBox())!;
    const layer = () => row.evaluate((el) => Number(getComputedStyle(el, "::before").opacity));
    const squash = () => row.evaluate((el) => `${getComputedStyle(el).animationName} ${getComputedStyle(el).transform}`);
    type W = { __downAt: number };
    await row.evaluate((el) => el.addEventListener("pointerdown", () => ((window as unknown as W).__downAt = performance.now()), { once: true }));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // A scroll starting here shows nothing: the grey waits --dur-hold (0.1 s). Read right after the
    // press, but under a full parallel run that read can come > 0.1 s late and see the grey fading
    // in (flaky): the delay itself is always checked, the "still 0" only when on time.
    const early = await row.evaluate((el) => ({
      opacity: Number(getComputedStyle(el, "::before").opacity),
      delay: getComputedStyle(el, "::before").transitionDelay,
      ms: performance.now() - (window as unknown as W).__downAt,
    }));
    expect(early.delay).toBe("0.1s");
    if (early.ms < 90) expect(early.opacity).toBe(0);
    for (let i = 0; i < 4; i++) {
      expect(await squash()).toBe("none none"); // and nothing pops, at any moment of the press
      await page.waitForTimeout(60);
    }
    await expect.poll(layer).toBe(1); // held: the grey shows
    await page.mouse.move(box.x + box.width / 2, 5); // moved away, nothing opened
    await page.mouse.up();
  };
  await page.goto("/?ligne=SEM:C&arret=SEM:GENCHV&fiche=1");
  await page.getByRole("button", { name: "Arrêts" }).click();
  // The rail opens on your stop, under the pinned header: press the stop after it.
  await check(page.locator(".rail-stop[data-here] + .rail-stop button.rail-link"));
  await page.goto("/");
  await page.getByRole("searchbox").fill("vict");
  await check(page.getByRole("region", { name: "Arrêts" }).locator(".result").first());
});

// Swipe the fiche's table sideways to page, like ‹ ›: left = later,
// right = earlier; a short move springs back and changes nothing.
test("fiche horaire: swiping the table left shows later departures, right earlier", async ({ page }) => {
  await page.clock.setFixedTime(nextWeekdayMorning());
  await page.goto("/horaires/SEM%3AA?fiche=1&sens=0");
  const card = page.locator(".timetable .table-card");
  await expect(card.locator("tr").first()).toBeVisible({ timeout: 20_000 });
  const hour = page.locator(".when-hour-value");
  const swipe = async (dx: number) => {
    const box = (await card.boundingBox())!;
    const y = box.y + 40;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + box.width / 2 + (dx * i) / 6, y);
    await page.mouse.up();
  };
  const before = await hour.textContent();
  await swipe(-30); // too short: springs back
  await page.waitForTimeout(400);
  expect(await hour.textContent()).toBe(before);
  await swipe(-160);
  await expect(hour).not.toHaveText(before!);
  const later = await hour.textContent();
  expect(later! > before! || later! < "04:00").toBe(true); // later, or past midnight
  await expect(card).toHaveCSS("transform", "none"); // settled back in place
  await swipe(160);
  await expect(hour).not.toHaveText(later!);
});

// A direction keeps one name on the stops and on the fiche (tram C read
// "Plaine des Sports" on one, "Université – Condillac" on the other); a real branch names both.
test("a line's directions have the same names on its stops and its fiche; a branch names both ends", async ({ page }) => {
  await page.clock.setFixedTime(nextWeekdayMorning());
  const names = async () => {
    const sw = page.locator(".direction-switch");
    await expect(sw).toBeVisible({ timeout: 20_000 });
    const first = (await sw.textContent())!;
    await sw.click();
    await expect(sw).not.toHaveText(first);
    const second = (await sw.textContent())!;
    await sw.click();
    await expect(sw).toHaveText(first); // back before the next step
    return [first, second].sort();
  };
  await page.goto("/horaires/SEM%3AC");
  await expect(page.locator(".rail-stop").first()).toBeVisible({ timeout: 20_000 });
  const onStops = await names();
  await page.getByRole("button", { name: "Fiche horaire" }).click();
  await expect(page.locator(".timetable tr").first()).toBeVisible({ timeout: 20_000 });
  expect(await names()).toEqual(onStops);
  await page.goto("/horaires/SEM%3A15");
  await expect(page.locator(".rail-stop").first()).toBeVisible({ timeout: 20_000 });
  expect((await names()).join(" ")).toMatch(/Les Arnauds \/ Chenevières|Chenevières \/ Les Arnauds/);
});

// With reduced motion, a sheet that changes size must have its new size at once: your stop is
// brought into view by code that measures right after the change.
async function openLineAOnItsLastStop(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(nextWeekdayMorning());
  // The pinned header also holds the line's alerts: a real one leaves no room for a row in the
  // small sheet.
  await mockEvents(page);
  await page.goto("/?ligne=SEM%3AA");
  const last = page.locator(".rail-stop").last();
  await expect(last).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".sheet")).toHaveAttribute("data-size", "medium");
  await last.locator("button.rail-link").click();
  await expect(last).toHaveAttribute("data-here", "true");
}

// How many pixels of your stop's row are out of sight: under the pinned header, or past the
// bottom of the sheet or of the screen. Read once, two animation frame callbacks after the call:
// call it when the content's box has its final height.
const hiddenPartOfYourStop = (page: Page) =>
  page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const row = rect(".rail-stop[data-here]");
    const top = rect(".line-top").bottom;
    const bottom = Math.min(rect(".sheet-body").bottom, window.innerHeight);
    return Math.max(0, top - row.top, row.bottom - bottom);
  });

test("with reduced motion, closing the fiche horaire keeps your stop in sight", async ({ page }) => {
  await openLineAOnItsLastStop(page);
  await page.getByRole("button", { name: "Fiche horaire" }).click();
  await expect(page.locator(".sheet")).toHaveAttribute("data-size", "large");
  await expect(page.locator(".timetable tr").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Arrêts", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveAttribute("data-size", "medium");
  await expect(page.locator(".sheet-body")).toHaveCSS("max-height", "284px");
  await expect(page.locator(".rail-stop[data-here]")).toBeAttached();
  expect(await hiddenPartOfYourStop(page)).toBeLessThanOrEqual(1);
});

test("with reduced motion, pulling the sheet down to small keeps your stop in sight", async ({ page }) => {
  await openLineAOnItsLastStop(page);
  await page.locator(".sheet-handle").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".sheet")).toHaveAttribute("data-size", "small");
  await expect(page.locator(".sheet-body")).toHaveCSS("max-height", "134px");
  expect(await hiddenPartOfYourStop(page)).toBeLessThanOrEqual(1);
});

// A disruption banner opens in place, in a header that can't be scrolled: the sheet rises just
// enough for the whole message, then comes back.
const BANNER_PAGES = [
  { name: "a line", url: "/?ligne=SEM%3AC3" },
  { name: "a stop", url: "/?arret=SEM%3AGENVH" },
];

async function openBannerPage(page: Page, url: string, extra = "", reducedMotion: "reduce" | "no-preference" = "reduce") {
  await page.emulateMedia({ reducedMotion });
  await mockStop(page);
  await mockEvents(page);
  if (extra) {
    const c3 = EVENTS.SEM_1_C3;
    await page.route(/\/dyn\/evt\/json/, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ SEM_1_C3: { ...c3, texte: c3.texte + extra } }) })
    );
  }
  await page.goto(url);
  await expect(page.locator(".alert summary")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".sheet")).toHaveAttribute("data-size", "medium");
}

const SHEET_BODY_PX = { small: "134px", medium: "284px", large: "648px" };
async function settled(page: Page, size: keyof typeof SHEET_BODY_PX) {
  await expect(page.locator(".sheet")).toHaveAttribute("data-size", size);
  await expect(page.locator(".sheet-body")).toHaveCSS("max-height", SHEET_BODY_PX[size]);
}

// How many pixels of the open banner are out of the box: its top above it, or its message's end
// under the sheet's or the screen's edge.
const hiddenPartOfMessage = (page: Page) =>
  page.evaluate(() => {
    const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const box = rect(".sheet-body");
    const below = rect(".alert-body").bottom - Math.min(box.bottom, window.innerHeight);
    return Math.max(0, box.top - rect(".alert").top, below);
  });

for (const { name, url } of BANNER_PAGES) {
  for (const { message, extra, size } of [
    { message: "a short message", extra: "", size: "medium" },
    { message: "a long message", extra: " Les arrêts intermédiaires ne sont pas desservis.".repeat(12), size: "large" },
  ] as const) {
    test(`${name}: opening a disruption banner raises the small sheet until ${message} shows, closing lowers it`, async ({ page }) => {
      await openBannerPage(page, url, extra);
      await page.locator(".sheet-handle").focus();
      await page.keyboard.press("ArrowDown");
      await settled(page, "small");
      await page.locator(".alert summary").click();
      await settled(page, size);
      expect(await hiddenPartOfMessage(page)).toBeLessThanOrEqual(1);
      await page.locator(".alert summary").click();
      await settled(page, "small");
    });
  }
}

test("opening a disruption banner leaves the scroll alone, with your stop marked", async ({ page }) => {
  await openBannerPage(page, "/?ligne=SEM%3AC3", " Les arrêts intermédiaires ne sont pas desservis.".repeat(6));
  const last = page.locator(".rail-stop").last();
  await expect(last).toBeVisible({ timeout: 20_000 });
  await last.locator("button.rail-link").click();
  await expect(last).toHaveAttribute("data-here", "true");
  const body = page.locator(".sheet-body");
  await body.evaluate((el) => (el.scrollTop = 0));
  await page.locator(".alert summary").click();
  await settled(page, "large");
  await page.waitForTimeout(500);
  expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
});

// Closing puts the content back where the reader was, even where the larger sheet couldn't scroll
// that far.
const LONG = " Les arrêts intermédiaires ne sont pas desservis.".repeat(12);
const scrollTop = (page: Page) =>
  page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return document.querySelector(".sheet-body")!.scrollTop;
  });

async function markStop(page: Page, which: "third" | "last") {
  const stops = page.locator(".rail-stop");
  const stop = which === "last" ? stops.last() : stops.nth(2);
  await expect(stop).toBeVisible({ timeout: 20_000 });
  await stop.locator("button.rail-link").click();
  await expect(stop).toHaveAttribute("data-here", "true");
}

test("closing a disruption banner keeps the list where you had scrolled it, past your stop", async ({ page }) => {
  await openBannerPage(page, "/?ligne=SEM%3AC3", LONG);
  await markStop(page, "third");
  await page.locator(".sheet-body").evaluate((el) => (el.scrollTop = 600));
  const before = await scrollTop(page);
  expect(before).toBeGreaterThan(400);
  await page.locator(".alert summary").click();
  await settled(page, "large");
  await page.locator(".alert summary").click();
  await settled(page, "medium");
  expect(Math.abs((await scrollTop(page)) - before)).toBeLessThanOrEqual(1);
});

// The scroll once it has stayed the same for half a second: a smooth one ends after the slide.
const stillScrollTop = (page: Page) =>
  page.evaluate(async () => {
    const body = document.querySelector(".sheet-body")!;
    let last = body.scrollTop;
    for (let still = 0; still < 10; still++) {
      await new Promise((done) => setTimeout(done, 50));
      if (body.scrollTop !== last) still = -1;
      last = body.scrollTop;
    }
    return last;
  });

// The first stop row showing under the pinned header.
const firstRowShown = (page: Page) =>
  page.evaluate(() => {
    const edge = document.querySelector(".line-top")!.getBoundingClientRect().bottom;
    return [...document.querySelectorAll(".rail-stop")].findIndex((r) => r.getBoundingClientRect().bottom > edge + 1);
  });

test("closing a disruption banner leaves the list where you scrolled it while reading", async ({ page }) => {
  await openBannerPage(page, "/?ligne=SEM%3AC3", LONG, "no-preference");
  const stops = page.locator(".rail-stop");
  await expect(stops.first()).toBeVisible({ timeout: 20_000 });
  // Early enough on the line that the large sheet still has 200 px to scroll once the banner is open.
  const here = stops.nth(4);
  await here.locator("button.rail-link").click();
  await expect(here).toHaveAttribute("data-here", "true");
  await stillScrollTop(page);
  await page.locator(".alert summary").click();
  await settled(page, "large");
  const opened = await stillScrollTop(page);
  await page.locator(".sheet-body").evaluate((el) => (el.scrollTop += 200));
  const scrolled = await stillScrollTop(page);
  expect(scrolled - opened).toBeGreaterThan(150);
  const row = await firstRowShown(page);
  await page.locator(".alert summary").click();
  await settled(page, "medium");
  expect(Math.abs((await stillScrollTop(page)) - scrolled)).toBeLessThanOrEqual(1);
  expect(await firstRowShown(page)).toBe(row);
});

// Near the end of the list the tall pinned header is pushed up past the sheet's edge, and the large
// sheet can't scroll as far as the small one had.
test("on your line's last stop, a banner shows whole from the small sheet, and closing restores the scroll", async ({ page }) => {
  await openBannerPage(page, "/?ligne=SEM%3AC3", LONG);
  await markStop(page, "last");
  await page.locator(".sheet-handle").focus();
  await page.keyboard.press("ArrowDown");
  await settled(page, "small");
  const before = await scrollTop(page);
  await page.locator(".alert summary").click();
  await settled(page, "large");
  expect(await hiddenPartOfMessage(page)).toBeLessThanOrEqual(1);
  // Cut short: otherwise there is nothing to restore here.
  expect(await scrollTop(page)).toBeLessThan(before - 1);
  await page.locator(".alert summary").click();
  await settled(page, "small");
  expect(Math.abs((await scrollTop(page)) - before)).toBeLessThanOrEqual(1);
});

test("a stop: closing a disruption banner leaves its title where you were reading it", async ({ page }) => {
  await openBannerPage(page, "/?arret=SEM%3AGENVH", LONG);
  await page.locator(".sheet-handle").focus();
  await page.keyboard.press("ArrowDown");
  await settled(page, "small");
  // How far the banner's title is out of the box, under the pinned header or past the edge.
  const hiddenPartOfTitle = () =>
    page.evaluate(async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const title = rect(".alert-title");
      const bottom = Math.min(rect(".sheet-body").bottom, window.innerHeight);
      return Math.max(0, rect(".sheet-body [data-sheet-sticky]").bottom - title.top, title.bottom - bottom);
    });
  // Not in view at the top of the list: otherwise going back to the top would pass.
  await page.locator(".sheet-body").evaluate((el) => (el.scrollTop = 0));
  expect(await hiddenPartOfTitle()).toBeGreaterThan(1);
  await page.locator(".sheet-body").evaluate((el) => {
    const top = (s: string) => el.querySelector(s)!.getBoundingClientRect();
    el.scrollTop += top(".alert-title").top - top("[data-sheet-sticky]").bottom - 4;
  });
  expect(await hiddenPartOfTitle()).toBeLessThanOrEqual(1);
  await page.locator(".alert summary").click();
  await settled(page, "large");
  await page.locator(".alert summary").click();
  await settled(page, "small");
  expect(await hiddenPartOfTitle()).toBeLessThanOrEqual(1);
});

// ★ lines show on home as logos under the favourite stops; a tap opens
// the line on the map. Axe-checked in both themes (it's a new home section).
for (const scheme of ["light", "dark"] as const) {
  test(`home "Mes lignes": ★ lines as logos, a tap opens the line (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.addInitScript(() =>
      localStorage.setItem("m_favorites", JSON.stringify({ state: { stops: ["SEM:GENCHAV"], lines: ["SEM:C", "SEM:A"] }, version: 0 }))
    );
    await page.goto("/");
    // "Mes lignes" lives in the home sheet's large size.
    await page.locator(".sheet-handle").click();
    const section = page.getByRole("region", { name: "Mes lignes" });
    await expect(section.getByRole("link")).toHaveCount(2, { timeout: 20_000 });
    await expect(section.getByRole("link").first()).toHaveAccessibleName(/Ligne A/);
    const a11y = await new AxeBuilder({ page }).include(".home-sheet").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(a11y.violations, JSON.stringify(a11y.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);
    await section.getByRole("link", { name: /Ligne C/ }).click();
    await expect(page).toHaveURL(/ligne=SEM%3AC/);
    await expect(page.locator(".rail-stop").first()).toBeVisible({ timeout: 20_000 });
  });
}

// Favourites edit mode: drag by ≡ in a real browser.
for (const scheme of ["light", "dark"] as const) {
  test(`favourites: drag by ≡ reorders, Terminé goes back (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("seeded")) {
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("m_favorites", JSON.stringify({ state: { stops: ["SEM:GENVH", "SEM:GENCHV"], lines: [] }, version: 0 }));
      }
    });
    const order = () => page.evaluate(() => JSON.parse(localStorage.getItem("m_favorites") ?? "{}").state.stops as string[]);
    await page.goto("/");
    await page.getByRole("button", { name: "Modifier les favoris" }).click();
    const grip = page.getByRole("button", { name: "Déplacer Victor Hugo" });
    await expect(grip).toBeVisible({ timeout: 20_000 });
    const a11y = await new AxeBuilder({ page }).include(".home-sheet").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(a11y.violations, JSON.stringify(a11y.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))).toEqual([]);

    // Drag Victor Hugo below Chavant with the mouse on ≡.
    const box = (await grip.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 70, { steps: 8 });
    await page.mouse.up();
    await expect.poll(order).toEqual(["SEM:GENCHV", "SEM:GENVH"]);
    await page.getByRole("button", { name: "Terminé" }).click();
    await expect(page.getByRole("button", { name: "Modifier les favoris" })).toBeVisible();
  });
}

// A direction change lands after its 150 ms card flip; "Fiche horaire" tapped during it used to be
// undone by the late change (old URL written back). Found through a flaky test.
test("tapping Fiche horaire right after a direction change keeps the fiche", async ({ page }) => {
  await page.goto("/horaires/SEM%3AC");
  const sw = page.locator(".direction-switch");
  await expect(sw).toBeVisible({ timeout: 20_000 });
  const first = (await sw.textContent())!;
  await sw.click();
  await page.getByRole("button", { name: "Fiche horaire" }).click(); // inside the flip
  await expect(page.locator(".timetable tr").first()).toBeVisible({ timeout: 20_000 });
  await expect(sw).not.toHaveText(first); // and the direction changed too
  await expect(page).toHaveURL(/fiche=1/);
});

// After "Me localiser", a favourite shows the
// walk to the stop and, under each departure you can still catch, when to leave. The stop's
// departures are mocked, so there is always one to catch, at any hour.
test("favourites: after Me localiser, the walk and when to leave", async ({ page, context }) => {
  await mockStop(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 45.1891, longitude: 5.7252 }); // at Victor Hugo
  await page.addInitScript(() =>
    localStorage.setItem("m_favorites", JSON.stringify({ state: { stops: ["SEM:GENVH"], lines: [] }, version: 0 }))
  );
  await page.goto("/");
  // The Favoris section only: "À proximité" lists Victor Hugo too once located.
  const card = page.getByRole("region", { name: "Favoris" }).locator("a.tile", { hasText: "Victor Hugo" });
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).not.toContainText("à pied");
  await page.getByRole("button", { name: "Me localiser" }).click();
  await expect(card).toContainText(/\d+ min à pied/, { timeout: 20_000 });
  await expect(card).not.toContainText("À l'approche");
  await expect(card.locator(".tile-leave").first()).toBeVisible();
  await expect(card.getByText("Aucun départ à temps à pied")).toHaveCount(0);
});

test("the cable car is drawn between its two stations, has its switch, and its page lists them", async ({ page }) => {
  // Whether it runs changes with the day: the calendar is fixed, the rest is M's live data.
  await page.clock.setFixedTime(new Date("2026-12-13T11:00:00Z"));
  await page.route(/\/routes\/BUL%3ABUL\/calendar/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CABLE_CALENDAR) })
  );
  const drawn = () =>
    page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.queryRenderedFeatures({ layers: ["lines-cable"] }).length);

  await page.goto("/");
  await waitForMap(page);
  await expect.poll(drawn, { timeout: 30_000 }).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Sur la carte" }).click();
  await page.getByRole("switch", { name: "Téléphérique" }).click();
  await expect.poll(drawn).toBe(0);
  await page.getByRole("switch", { name: "Téléphérique" }).click();
  await expect.poll(drawn).toBeGreaterThan(0);
  await page.getByRole("switch", { name: "Téléphérique" }).click();
  await expect.poll(drawn).toBe(0);

  // The line's page shows its line even when the switch is off.
  await page.goto("/?ligne=BUL%3ABUL");
  await waitForMap(page);
  await expect(page.getByRole("heading", { level: 2, name: "Téléphérique BUL" })).toBeVisible();
  await expect(page.getByText("Fonctionne aujourd'hui, horaires non disponibles").filter({ visible: true })).toBeVisible();
  const rail = page.getByRole("list", { name: "Arrêts de la ligne" });
  await expect(rail.getByRole("button")).toHaveText(["Téléphérique Grenoble-Bastille", "Quai Stéphane Jay"]);
  await expect(page.getByRole("button", { name: "Fiche horaire" })).toHaveCount(0);
  await expect.poll(drawn, { timeout: 20_000 }).toBeGreaterThan(0);
  // Both stations are framed above the sheet (a large sheet frames as medium: 310 px).
  await waitForMap(page);
  const [ys, height] = await page.evaluate(() => {
    const m = (window as unknown as { __mAltMap: MapHandle }).__mAltMap;
    const ends: [number, number][] = [[5.724519, 45.198644], [5.726084, 45.192984]];
    return [ends.map((c) => m.project(c).y), document.querySelector(".map-gl")!.clientHeight] as const;
  });
  for (const y of ys) {
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(height - 310);
  }
});

test("a line's framing is not redone when the stop list arrives later", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/points\/json\?types=clusters/, async (route) => {
    await held;
    await route.continue();
  });
  const map = () =>
    page.evaluate(() => {
      const m = (window as unknown as { __mAltMap: MapHandle }).__mAltMap;
      return { ...m.getCenter(), zoom: m.getZoom() };
    });

  await page.goto("/?ligne=SEM%3AA");
  await waitForMap(page);
  // Tram A framed whole: further out than the opening view.
  await expect.poll(async () => (await map()).zoom, { timeout: 30_000 }).toBeLessThan(12.2);
  await waitForMap(page);
  await page.evaluate(() => (window as unknown as { __mAltMap: MapHandle }).__mAltMap.jumpTo({ center: [5.76, 45.17], zoom: 14 }));
  await waitForMap(page);
  const moved = await map();

  release();
  await expect.poll(() => sourceSize(page, "network-stops"), { timeout: 20_000 }).toBeGreaterThan(1000);
  await waitForMap(page);
  expect(await map()).toEqual(moved);
});

test("cable car page: the stations don't move when a short answer lands", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-14T11:00:00Z")); // a day the calendar skips
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/routes\/BUL%3ABUL\/calendar/, async (route) => {
    await held;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CABLE_CALENDAR) });
  });
  await page.goto("/?ligne=BUL%3ABUL");
  await waitForMap(page);
  const stations = page.getByRole("list", { name: "Arrêts de la ligne" }).getByRole("button");
  await expect(stations).toHaveCount(2);
  const tops = () => stations.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  const before = await tops();

  release();
  await expect(page.getByText("Fermé aujourd'hui").filter({ visible: true })).toBeVisible();
  expect(await tops()).toEqual(before);
});

// The sheet title's size, and whether any letter goes past the title's own box.
const title = (page: Page) =>
  page.locator(".stop-title h2").evaluate(async (el) => {
    // Two frames first: a size still in transition reads as the old one.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const range = document.createRange();
    range.selectNodeContents(el);
    const box = el.getBoundingClientRect();
    const spills = [...range.getClientRects()].some((r) => r.right > box.right + 0.5);
    return { size: getComputedStyle(el).fontSize, spills };
  });

// Another stop or place on the same page: the same sheet and the same title element.
const openInPlace = (page: Page, url: string) =>
  page.evaluate((to) => {
    history.pushState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, url);

test("a stop title with a word too long for a narrow screen is set smaller, and back for the next stop", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/?arret=BUL%3ABASTILLE");
  const heading = page.locator(".stop-title h2");
  await expect(heading).toHaveText("Téléphérique Grenoble-Bastille", { timeout: 20_000 });
  await expect.poll(() => title(page)).toEqual({ size: "22px", spills: false });
  await expect(heading).toBeFocused();

  // Same page, same sheet: another stop opens in the same title.
  await openInPlace(page, "/?arret=SEM%3AGENVH");
  await expect(heading).toHaveText("Victor Hugo");
  await expect.poll(() => title(page)).toEqual({ size: "28px", spills: false });

  // More room: the long name keeps the normal size.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?arret=BUL%3ABASTILLE");
  await expect(heading).toHaveText("Téléphérique Grenoble-Bastille", { timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => title(page)).toEqual({ size: "28px", spills: false });
  // And the room shrinking under an open sheet is enough to change it.
  await page.setViewportSize({ width: 360, height: 640 });
  await expect.poll(() => title(page)).toEqual({ size: "22px", spills: false });
});

test("with reduced motion, the title is still measured at its normal size from one long name to the next", async ({ page }) => {
  // Made-up stop list, so the three names stay as they are.
  const names = ["Hameau des Chaumières", "Chamechaude", "Victor Hugo"];
  await page.route(/\/points\/json\?types=clusters/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        type: "FeatureCollection",
        features: names.map((name, i) => {
          const { lat, lon, ...props } = CLUSTERS[0];
          return { type: "Feature", properties: { type: "clusters", epci: "LaMetro", ...props, code: `SEM:T${i}`, name }, geometry: { type: "Point", coordinates: [lon, lat] } };
        }),
      }),
    })
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/?arret=SEM%3AT0");
  const heading = page.locator(".stop-title h2");
  await expect(heading).toHaveText(names[0], { timeout: 20_000 });
  await expect.poll(() => title(page)).toEqual({ size: "22px", spills: false });
  await openInPlace(page, "/?arret=SEM%3AT1");
  await expect(heading).toHaveText(names[1]);
  await expect.poll(() => title(page)).toEqual({ size: "22px", spills: false });
  await openInPlace(page, "/?arret=SEM%3AT2");
  await expect(heading).toHaveText(names[2]);
  await expect.poll(() => title(page)).toEqual({ size: "28px", spills: false });
});

test("a place title with a word too long even set smaller is broken, and the next place is back to normal", async ({ page }) => {
  const [, hoche, chavant] = PARKINGS;
  await page.route(/\/points\/json\?types=parking&/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ type: "FeatureCollection", features: [{ ...hoche, properties: { ...hoche.properties, nom: "STMicroelectronics - Nord" } }, chavant] }),
    })
  );
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/?lieu=parking%3A38185-P-003");
  const heading = page.locator(".stop-title h2");
  await expect(heading).toHaveText("STMicroelectronics - Nord", { timeout: 20_000 });
  await expect.poll(() => title(page)).toEqual({ size: "22px", spills: false });
  await expect(heading).toBeFocused();
  await openInPlace(page, "/?lieu=parking%3A38185-P-009");
  await expect(heading).toHaveText("Chavant");
  await expect.poll(() => title(page)).toEqual({ size: "28px", spills: false });
});
