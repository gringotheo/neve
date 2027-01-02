// What the kit engine (press-families.spec.ts, members in families.ts) can't check:
//  - the grey background of the highlight family: the engine only sees squash or layer, so it
//    reads a background change as "none" and would pass even if the grey went missing;
//  - a trip card: From and To live in page memory and are picked through the UI, and the engine
//    reloads the page before it presses, so the state would be lost;
//  - pressing a home card during its first-show cascade must not restart it: needs a press and
//    a release, and frame sampling after it, which the engine (press held, then leave) doesn't do.
import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { findTrips, mockTrips, seedFavourites } from "./mocks";

/** Press, read, leave before releasing (no click, no navigation). */
async function pressed<T>(page: Page, selector: string, waitMs: number, read: (el: Element) => T): Promise<T> {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (!box) throw new Error(`${selector} not visible`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(waitMs);
  const seen = await el.evaluate(read);
  await page.mouse.move(0, 0);
  await page.mouse.up();
  return seen;
}

const HIGHLIGHT = [
  { name: "settings row", selector: ".list-row-inner.interactive", screen: "/reglages" },
  { name: "404 row", selector: ".list-row-inner.interactive", screen: "/nope" },
  { name: "map button", selector: ".map-button", screen: "/" },
];

test("a trip card shows the grey layer after the hold and never squashes", async ({ page }) => {
  await mockTrips(page);
  await findTrips(page);
  const anim = await pressed(page, ".trip-card", 50, (el) => getComputedStyle(el).animationName);
  expect(anim).not.toBe("squash");
  const seen = await pressed(page, ".trip-card", 400, (el) => ({
    layer: Number(getComputedStyle(el, "::before").opacity),
    transform: getComputedStyle(el).transform,
  }));
  expect(seen.layer).toBeGreaterThan(0.9);
  expect(seen.transform).toBe("none");
});

test("rows and the map button turn --pressed at once, no squash", async ({ page }) => {
  const wrong: string[] = [];
  for (const m of HIGHLIGHT) {
    await page.goto(m.screen);
    const want = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.background = "var(--pressed)";
      document.body.append(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    });
    const seen = await pressed(page, m.selector, 400, (el) => ({
      bg: getComputedStyle(el).backgroundColor,
      transform: getComputedStyle(el).transform,
    }));
    // Identity matrix: a finished transform transition leaves it instead of "none".
    if (seen.bg !== want || !["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(seen.transform)) wrong.push(`${m.name} (${m.selector}): ${JSON.stringify(seen)}, wanted ${want}`);
  }
  expect(wrong).toEqual([]);
});

test("pressing a home card during its cascade never restarts it", async ({ page }) => {
  await seedFavourites(page);
  await page.goto("/");
  const sel = ".tile";
  await page.locator(sel).first().waitFor();
  // Samples every frame: a restart shows as a new Animation object or as opacity falling back.
  await page.evaluate((s) => {
    const w = window as unknown as { __seen: { ops: number[]; anims: Set<Animation> } };
    w.__seen = { ops: [], anims: new Set() };
    const tick = () => {
      const el = document.querySelector(s);
      if (el) w.__seen.ops.push(Number(getComputedStyle(el).opacity));
      el?.getAnimations().forEach((a) => w.__seen.anims.add(a));
      requestAnimationFrame(tick);
    };
    tick();
  }, sel);
  await page.locator(sel).first().scrollIntoViewIfNeeded();
  const box = (await page.locator(sel).first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(30);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const { ops, anims } = await page.evaluate(() => {
    const w = window as unknown as { __seen: { ops: number[]; anims: Set<Animation> } };
    return { ops: w.__seen.ops, anims: w.__seen.anims.size };
  });
  const drops = ops.filter((v, i) => i > 0 && v < ops[i - 1] - 0.001);
  expect(drops).toEqual([]);
  expect(anims).toBeLessThanOrEqual(1);
});
