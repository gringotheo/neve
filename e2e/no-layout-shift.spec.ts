// Kit engine (managed: changes come from kit-update.sh). Screens + states live in screens.ts.
// A state change with no user input must not move or resize any main block by more than 1 px.
// Runs at every size in LAYOUT_SIZES (default phone + smallest-phone: wraps often show only at
// 360), or a screen's own `sizes`. A screen with `growsBelow: "<selector>"` may grow from that
// element down; nothing above it may move and its top stays put.
import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import * as S from "./screens";
import { SCREENS, SIZES, BLOCKS, offline, backOnline, type Screen } from "./screens";

// Older screens.ts files don't have these fields yet: read them optionally.
type ScreenExtra = Screen & { sizes?: string[]; growsBelow?: string };
const LAYOUT_SIZES = (S as { LAYOUT_SIZES?: string[] }).LAYOUT_SIZES ?? ["phone", "smallest-phone"];
type Rect = { x: number; y: number; w: number; h: number };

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

async function anchor(page: Page, sel: string): Promise<Rect | null> {
  const r = await page.locator(sel).first().boundingBox();
  if (!r) return null;
  const sy = await page.evaluate(() => scrollY);
  return { x: r.x, y: r.y + sy, w: r.width, h: r.height };
}

async function settle(page: Page) {
  await page.waitForTimeout(600);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test("screens are listed", () => {
  test.skip(SCREENS.length === 0, "no screens in e2e/screens.ts yet: add every screen");
});

for (const screen of SCREENS as ScreenExtra[]) {
  for (const size of screen.sizes ?? LAYOUT_SIZES) {
    const viewport = SIZES[size];
    for (const state of screen.states ?? [offline, backOnline]) {
      // The `page` fixture keeps the project's config (locale, touch, device); only the size changes.
      test(`no layout shift: ${screen.name}, ${state.name}, ${size}`, async ({ page }) => {
        test.skip(!viewport, `size "${size}" is not in SIZES (e2e/screens.ts)`);
        await page.setViewportSize(viewport);
        try {
          await state.before?.(page);
          await page.goto(screen.path);
          await (screen.ready ? screen.ready(page) : page.waitForLoadState("networkidle"));
          await settle(page);
          const before = await boxes(page);
          const grow = screen.growsBelow ? await anchor(page, screen.growsBelow) : null;
          if (screen.growsBelow && !grow) throw new Error(`growsBelow "${screen.growsBelow}" not found on ${screen.path}`);
          await state.flip(page);
          await settle(page);
          const after = new Map((await boxes(page)).map((b) => [b.key, b]));
          const growAfter = screen.growsBelow ? await anchor(page, screen.growsBelow) : null;
          const moved: string[] = [];
          const off = (a: Rect, b: Rect, heightToo: boolean) =>
            Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), heightToo ? Math.abs(a.h - b.h) : 0);
          if (grow && growAfter) {
            const d = off(growAfter, grow, false);
            if (d > 1) moved.push(`${screen.growsBelow} (growsBelow): top/side moved ${d.toFixed(1)} px`);
          }
          for (const b of before) {
            const a = after.get(b.key);
            if (!a) continue;
            if (grow) {
              const above = b.y + b.h <= grow.y + 1;
              const holds = b.y <= grow.y + 1 && b.y + b.h >= grow.y + grow.h - 1;
              if (!above && !holds) continue; // below the growing part: free to move down
              const d = off(a, b, above);
              if (d > 1 || (holds && a.h < b.h - 1)) moved.push(`${b.key}: moved/resized ${Math.max(d, b.h - a.h).toFixed(1)} px`);
              continue;
            }
            const d = off(a, b, true);
            if (d > 1) moved.push(`${b.key}: moved/resized ${d.toFixed(1)} px`);
          }
          expect(moved, `blocks that moved on "${state.name}" at ${size} with no user input`).toEqual([]);
        } finally {
          await page.context().setOffline(false);
        }
      });
    }
  }
}
