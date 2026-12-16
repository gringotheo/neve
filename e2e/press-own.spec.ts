// What the kit engine (press-families.spec.ts) can't check: members that need seeded favourites,
// live data (mocked here) or a signed-in page, the squash (the engine samples at 250 ms, when the
// squash is already back at scale 1), the grey of the highlight family, and that pressing a card
// during its first-show cascade never restarts the cascade.
import { test, expect, type Page } from "@playwright/test";
import { AIRWEB_PASS, AIR_GRENOBLE, PLAN, stopTimes } from "../src/test/fixtures";
import { mockAccount } from "./mockAccount";
import { seedFavourites } from "./families";

async function mockAir(page: Page) {
  await page.route("https://data.mobilites-m.fr/api/dyn/indiceAtmoCommunal/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(AIR_GRENOBLE) })
  );
}

type Member = {
  name: string;
  selector: string;
  screen: string;
  setup?: (page: Page) => Promise<unknown>;
  /** Gets the page to where the member shows, when a plain goto(screen) isn't enough. */
  go?: (page: Page) => Promise<unknown>;
};

async function mockStop(page: Page) {
  await page.route(/\/clusters\/SEM%3AGENVH\/stoptimes/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(stopTimes(Date.now() / 1000)) })
  );
}

/** Itinéraire with a trip answered: the planner is mocked, the stop search is the live one. */
async function mockTrips(page: Page) {
  await page.route(/\/routers\/default\/plan/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ plan: { itineraries: PLAN } }) })
  );
}
async function findTrips(page: Page) {
  await page.goto("/itineraire");
  const from = page.getByRole("searchbox", { name: "Départ" });
  await from.click();
  await from.fill("victor hugo");
  await page.getByRole("region", { name: "Arrêts", exact: true }).getByRole("button", { name: /^Victor Hugo\s*,\s*Grenoble/ }).click({ timeout: 15_000 });
  const to = page.getByRole("searchbox", { name: "Arrivée" });
  await to.click();
  await to.fill("bibliotheque universitaire droit");
  await page.getByRole("button", { name: /Universitaire Droit et Lettres/ }).click({ timeout: 15_000 });
  await page.locator(".trip-card").first().waitFor({ timeout: 20_000 });
}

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

const SQUASH: Member[] = [
  { name: "map gear link", selector: "a.map-settings", screen: "/" },
  { name: "tab", selector: ".tab", screen: "/" },
  { name: "back link", selector: "a.icon-button", screen: "/reglages" },
  { name: "line logo link", selector: "a.badge-link", screen: "/horaires" },
  { name: "text link", selector: "a.text-button", screen: "/titres/connexion?error=access_denied" },
  { name: "plain button", selector: "button.primary-button", screen: "/titres/connexion?error=access_denied" },
  { name: "external account link", selector: "a.account-external", screen: "/titres", setup: (p) => mockAccount(p, [AIRWEB_PASS]) },
];

const LAYER: Member[] = [
  { name: "favourite card", selector: ".tile", screen: "/", setup: seedFavourites },
  { name: "line row", selector: ".line-row", screen: "/horaires", setup: seedFavourites },
  { name: "air quality row", selector: "button.air-row", screen: "/", setup: mockAir },
  { name: "search result", selector: ".result", screen: "/itineraire" },
  { name: "departure row", selector: "a.stop-row", screen: "/?arret=SEM:GENVH", setup: mockStop },
  { name: "trip card", selector: ".trip-card", screen: "/itineraire", setup: mockTrips, go: findTrips },
];

const HIGHLIGHT: Member[] = [
  { name: "settings row", selector: ".list-row-inner.interactive", screen: "/reglages" },
  { name: "404 row", selector: ".list-row-inner.interactive", screen: "/nope" },
  { name: "map button", selector: ".map-button", screen: "/" },
];

test("buttons and links drawn as buttons squash on press", async ({ page }) => {
  const wrong: string[] = [];
  for (const m of SQUASH) {
    await m.setup?.(page);
    await page.goto(m.screen);
    // The keyframes end at scale 1 after 250 ms, so a timed read of the scale is luck: ask which
    // animation runs on the element.
    const running = await pressed(page, m.selector, 50, (el) => getComputedStyle(el).animationName);
    if (running !== "squash") wrong.push(`${m.name} (${m.selector} on ${m.screen}): animation ${running}`);
  }
  expect(wrong).toEqual([]);
});

test("cards and rows of lists show a grey layer after the hold, no squash", async ({ page }) => {
  const wrong: string[] = [];
  for (const m of LAYER) {
    await m.setup?.(page);
    if (m.go) await m.go(page);
    else await page.goto(m.screen);
    // The squash must never run on these (on iPhone a scroll starts with :active: the row popped).
    const anim = await pressed(page, m.selector, 50, (el) => getComputedStyle(el).animationName);
    if (anim === "squash") wrong.push(`${m.name} (${m.selector}): squash runs`);
    const seen = await pressed(page, m.selector, 400, (el) => ({
      layer: Number(getComputedStyle(el, "::before").opacity),
      transform: getComputedStyle(el).transform,
    }));
    if (!(seen.layer > 0.9) || seen.transform !== "none") wrong.push(`${m.name} (${m.selector}): ${JSON.stringify(seen)}`);
  }
  expect(wrong).toEqual([]);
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
