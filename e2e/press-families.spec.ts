// Kit engine (managed: changes come from kit-update.sh). The list lives in families.ts.
// For each member: a fresh page, its setup (probe.setup.mjs + the member's own `before`), then a
// real press. While the press is held, the element is sampled on every frame, so a short squash
// animation that is already over at the end of the hold is still seen.
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./test";
import { FAMILIES } from "./families";

type Member = {
  name: string; selector: string; screen: string;
  signedIn?: boolean;
  before?: (page: Page, context: BrowserContext) => Promise<unknown>;
};
type Peak = { minScale: number; maxLayer: number; animations: string[] };
type KitWindow = Window & { __kitPeak?: Peak & { run: boolean } };
type SetupFn = (args: { context: BrowserContext; page: Page; signedIn: boolean; options: Record<string, unknown> }) => Promise<unknown>;

// A relative dynamic import works in ESM ("type": "module") and CommonJS projects alike, with no
// Node types needed (__dirname doesn't exist in ESM). The variable keeps tsc from resolving it.
const SETUP = "./tools/probe.setup.mjs";
async function loadSetup(): Promise<SetupFn | undefined | null> {
  try { return ((await import(/* @vite-ignore */ SETUP)) as { setup?: SetupFn }).setup; }
  catch (e) {
    if (/Cannot find module|ERR_MODULE_NOT_FOUND/.test(String(e))) return null; // no setup file
    throw e;
  }
}
let warned = false;
const TEMPLATE_WARNING =
  "e2e/tools/probe.setup.mjs is still the template: no seeded data, sign-in or mocks. " +
  "Filling it is a project task: add it to the plan, never write a script elsewhere.";

/** True when setup() still has only comments in its body (the seeded template). */
function isTemplate(fn: unknown): boolean {
  if (typeof fn !== "function") return true;
  const body = fn.toString().replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  return /\{\s*\}\s*$/.test(body);
}

async function holdMs(page: Page): Promise<number> {
  const v = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--dur-press").trim());
  const n = parseFloat(v);
  const ms = Number.isFinite(n) ? (/\ds$/.test(v) && !v.endsWith("ms") ? n * 1000 : n) : 150;
  return Math.max(ms + 150, 300);
}

/** Starts sampling the element on every animation frame; read the peak with stopSampling. */
async function startSampling(page: Page, selector: string) {
  await page.locator(selector).first().evaluate((el) => {
    const scale = (t: string) => { const m = /^matrix\(([^,]+),\s*([^,]+)/.exec(t); return m ? Math.hypot(+m[1], +m[2]) : 1; };
    const layer = (p: string) => { const s = getComputedStyle(el, p); return s.content !== "none" ? Number(s.opacity || 0) : 0; };
    const peak = { minScale: 1, maxLayer: 0, animations: [] as string[], run: true };
    const tick = () => {
      const cs = getComputedStyle(el);
      peak.minScale = Math.min(peak.minScale, scale(cs.transform));
      peak.maxLayer = Math.max(peak.maxLayer, layer("::before"), layer("::after"));
      if (cs.animationName !== "none" && !peak.animations.includes(cs.animationName)) peak.animations.push(cs.animationName);
      if (peak.run) requestAnimationFrame(tick);
    };
    (window as KitWindow).__kitPeak = peak;
    tick();
  });
}
async function stopSampling(page: Page): Promise<Peak> {
  return page.evaluate(() => {
    const p = (window as KitWindow).__kitPeak;
    if (!p) throw new Error("sampling was not started");
    p.run = false;
    return p;
  });
}

// Each member is its own test, so it gets a fresh page from the project's config (locale, touch,
// device) and one member's setup never leaks into the next.
async function pressOnce(page: Page, context: BrowserContext, m: Member): Promise<string> {
  {
    const setup = await loadSetup();
    if (setup !== null) {
      if (isTemplate(setup) && !warned) {
        warned = true;
        console.warn(TEMPLATE_WARNING);
      }
      if (setup) await setup({ context, page, signedIn: !!m.signedIn, options: { member: m.name } });
    }
    if (m.before) await m.before(page, context);
    await page.goto(m.screen, { waitUntil: "networkidle" });
    const el = page.locator(m.selector).first();
    try { await el.waitFor({ state: "visible", timeout: 5000 }); }
    catch { return `not visible on ${m.screen} (give it a \`before\` setup or \`signedIn\`)`; }
    await el.scrollIntoViewIfNeeded();
    const box = await el.boundingBox();
    if (!box) return `no box on ${m.screen}`;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // Rest state first, so a layer that is always visible doesn't count as a press.
    await startSampling(page, m.selector);
    await page.waitForTimeout(50);
    const rest = await stopSampling(page);
    await startSampling(page, m.selector);
    await page.mouse.down();
    await page.waitForTimeout(await holdMs(page));
    const peak = await stopSampling(page);
    await page.mouse.move(0, 0); // leave before releasing: no click, no navigation
    await page.mouse.up();
    if (peak.minScale < rest.minScale - 0.001) return "squash";
    if (peak.maxLayer > rest.maxLayer + 0.001) return "layer";
    const extra = peak.animations.filter((a) => !rest.animations.includes(a));
    return extra.length ? `animation ${extra.join(", ")}` : "none";
  }
}

test("families are listed", () => {
  test.skip(FAMILIES.length === 0, "no families in e2e/families.ts yet: add every interactive type");
});

for (const fam of FAMILIES) {
  test.describe(`press family: ${fam.family} (${fam.expected})`, () => {
    for (const m of fam.members as Member[]) {
      test(m.name, async ({ page, context }) => {
        const seen = await pressOnce(page, context, m);
        expect(seen, `${m.name} (${m.selector} on ${m.screen}) in "${fam.family}" should ${fam.expected} on press`).toBe(fam.expected);
      });
    }
  });
}
