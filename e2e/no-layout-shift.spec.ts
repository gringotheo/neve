// Kit engine (managed: changes come from kit-update.sh). Screens + states live in screens.ts.
// A state change with no user input must not move or resize any main block by more than 1 px.
import { test, expect, type Page } from "@playwright/test";
import { SCREENS, SIZES, BLOCKS, offline, backOnline } from "./screens";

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

async function settle(page: Page) {
  await page.waitForTimeout(600);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test("screens are listed", () => {
  test.skip(SCREENS.length === 0, "no screens in e2e/screens.ts yet: add every screen");
});

test.use({ viewport: SIZES.phone });

for (const screen of SCREENS) {
  for (const state of screen.states ?? [offline, backOnline]) {
    test(`no layout shift: ${screen.name}, ${state.name}`, async ({ page }) => {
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
      expect(moved, `blocks that moved on "${state.name}" with no user input`).toEqual([]);
    });
  }
}
