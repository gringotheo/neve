// The kit engine (no-layout-shift.spec.ts) runs every screen at 390 only. Text wraps earlier on a
// 360 px phone (a subtitle on two lines, a long ticket name), so the screens where that showed up
// run again here, from the same e2e/screens.ts, with the engine's own rule: no main block moves or
// resizes by more than 1 px with no user input.
import { test, expect, type Page } from "@playwright/test";
import { SCREENS, BLOCKS, offline, backOnline } from "./screens";

const NAMES = ["Compte signed in", "Compte signed in, going offline while loading", "stop, live refresh", "home (favourites)"];

test.use({ viewport: { width: 360, height: 640 } });

type Box = { key: string; x: number; y: number; w: number; h: number };

async function boxes(page: Page): Promise<Box[]> {
  return page.evaluate((sel) => {
    const seen = new Map<string, number>();
    return [...document.querySelectorAll(sel)].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return [];
      const id = (el as HTMLElement).dataset.block || el.id || `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`;
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      return [{ key: `${id}#${n}`, x: r.x, y: r.y + scrollY, w: r.width, h: r.height }];
    });
  }, BLOCKS);
}

const settle = async (page: Page) => {
  await page.waitForTimeout(600);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};

const COVERED = SCREENS.filter((s) => NAMES.includes(s.name));

// A renamed screen in screens.ts would silently drop out of this run.
test("every named screen is found in screens.ts", () => {
  expect(COVERED.map((s) => s.name).sort()).toEqual([...NAMES].sort());
});

for (const screen of COVERED) {
  for (const state of screen.states ?? [offline, backOnline]) {
    test(`no layout shift at 360: ${screen.name}, ${state.name}`, async ({ page }) => {
      await state.before?.(page);
      await page.goto(screen.path);
      await (screen.ready ? screen.ready(page) : page.waitForLoadState("networkidle"));
      await settle(page);
      const before = await boxes(page);
      await state.flip(page);
      await settle(page);
      const after = new Map((await boxes(page)).map((b) => [b.key, b]));
      const moved = before.flatMap((b) => {
        const a = after.get(b.key);
        if (!a) return [];
        const d = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
        return d > 1 ? [`${b.key}: moved/resized ${d.toFixed(1)} px`] : [];
      });
      await page.context().setOffline(false);
      expect(moved).toEqual([]);
    });
  }
}
