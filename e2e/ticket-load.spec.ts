// The ticket placeholder copies the most common ticket (an active pass that has been validated);
// that case is a strict screen in screens.ts. A ticket's real height depends on its shape (never
// validated, expired with no buttons, a carnet, riding, no network line), so no placeholder
// matches them all. For those shapes nothing above the card may move, and the height difference
// is logged (negative: the card is shorter than its placeholder and the page below moves up).
// This stays a spec of its own because the engine's `growsBelow` allows growing only, and these
// shapes shrink. Each shape also has a bound: the card is never taller than its placeholder, and
// never more than the measured gap shorter (+ 2 px), so a block growing or vanishing in the real
// card, or in the placeholder, fails here. No "Mon compte" row gets shorter when the tickets arrive.
import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { SIZES, TICKET_SHAPES, ticketArriving } from "./screens";

// Measured gap between placeholder and card, px: [phone, smallest-phone].
const GAP: Record<string, [number, number]> = {
  riding: [42.8, 18.8],
  "never validated": [69.5, 45.5],
  expired: [56, 56],
  carnet: [14.9, 14.9],
  "no network line": [16, 16],
};

async function measure(page: Page, card: string) {
  return page.evaluate((card) => {
    const top = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().top ?? -1;
    return {
      above: [top("h1"), top(".section-title-row"), top(card)],
      card: document.querySelector(card)?.getBoundingClientRect().height ?? 0,
      rows: [...document.querySelectorAll(".list-row-inner")].map((e) => e.getBoundingClientRect().height),
    };
  }, card);
}

for (const size of ["phone", "smallest-phone"]) {
  for (const { name, ticket, at } of TICKET_SHAPES) {
    test(`ticket arriving: ${name}, ${size}`, async ({ page }) => {
      await page.setViewportSize(SIZES[size]);
      const state = ticketArriving(ticket, at);
      await state.before!(page);
      await page.goto("/titres");
      await page.locator(".skeleton-ticket").waitFor();
      await page.waitForTimeout(400);
      const loading = await measure(page, ".skeleton-ticket");
      await state.flip(page);
      await page.locator(".ticket-card").waitFor();
      await page.locator(".skeleton").first().waitFor({ state: "detached" });
      await page.waitForTimeout(600);
      const loaded = await measure(page, ".ticket-card");
      const delta = loaded.card - loading.card;
      console.log(`DELTA ${size} ${name}: card ${loading.card.toFixed(1)} -> ${loaded.card.toFixed(1)} (${delta >= 0 ? "+" : ""}${delta.toFixed(1)} px)`);
      expect(loaded.above).toEqual(loading.above);
      expect(loaded.card, "card taller than its placeholder").toBeLessThanOrEqual(loading.card + 1);
      expect(loaded.card, "card much shorter than measured").toBeGreaterThanOrEqual(loading.card - GAP[name][size === "phone" ? 0 : 1] - 2);
      expect(loaded.rows.length).toBe(loading.rows.length);
      loaded.rows.forEach((h, i) => expect(h, `"Mon compte" row ${i} got shorter`).toBeGreaterThanOrEqual(loading.rows[i] - 1));
    });
  }
}
