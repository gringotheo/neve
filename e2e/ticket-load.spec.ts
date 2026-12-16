// The ticket placeholder copies the most common ticket: an active pass that has been validated
// (title and network, validity with its bar, last validation, two buttons). For that ticket the
// card must not change height when it arrives and the page below must not move. A ticket's real
// height depends on its shape (never validated, expired with no buttons, a carnet, a riding pass,
// no network line), so no placeholder matches them all: for those shapes only what is above the
// card must stay put, and the height difference is logged (positive: the page below moves down).
import { test, expect, type Page } from "@playwright/test";
import { AIRWEB_CARNET, AIRWEB_EXPIRED, AIRWEB_PASS, AIRWEB_UNUSED } from "../src/test/fixtures";
import type { AirwebTicket } from "../src/api/types";
import { mockAccount } from "./mockAccount";

const noNetwork: AirwebTicket = {
  ...AIRWEB_PASS,
  contractData: { gbtc: { ...AIRWEB_PASS.contractData!.gbtc, network: undefined } },
};

// `common`: validated at 16:20, the ride over by 18:00. Same pass at 16:42 is still riding.
const VARIANTS: { name: string; ticket: AirwebTicket; at: string; common?: boolean }[] = [
  { name: "active, validated (common)", ticket: AIRWEB_PASS, at: "2026-11-05T18:00:00Z", common: true },
  { name: "riding", ticket: AIRWEB_PASS, at: "2026-11-05T16:42:00Z" },
  { name: "never validated", ticket: AIRWEB_UNUSED, at: "2026-11-05T18:00:00Z" },
  { name: "expired", ticket: AIRWEB_EXPIRED, at: "2026-11-05T18:00:00Z" },
  { name: "carnet", ticket: AIRWEB_CARNET, at: "2026-11-11T18:00:00Z" },
  { name: "no network line", ticket: noNetwork, at: "2026-11-05T18:00:00Z" },
];

async function measure(page: Page, card: string) {
  return page.evaluate((card) => {
    const h = (el: Element | null) => (el ? el.getBoundingClientRect().height : 0);
    const top = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().top ?? -1;
    const sections = document.querySelectorAll(".settings-section");
    return {
      above: [top("h1"), top(".section-title-row"), top(card)],
      card: h(document.querySelector(card)),
      account: sections[1]?.getBoundingClientRect().top ?? -1,
      rows: [...document.querySelectorAll(".list-row-inner")].map(h),
    };
  }, card);
}

for (const width of [390, 360]) {
  for (const { name, ticket, at, common } of VARIANTS) {
    test(`ticket arriving: ${name} at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.clock.setFixedTime(new Date(at));
      await mockAccount(page, [ticket]);
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => (release = r));
      await page.route(/airweb\.fr|pmgback\.mobilites-m\.fr/, async (route) => { await gate; await route.fallback(); });
      await page.goto("/titres");
      await page.locator(".skeleton-ticket").waitFor();
      await page.waitForTimeout(400);
      const loading = await measure(page, ".skeleton-ticket");
      release();
      await page.locator(".ticket-card").waitFor();
      await page.locator(".skeleton").first().waitFor({ state: "detached" });
      await page.waitForTimeout(600);
      const loaded = await measure(page, ".ticket-card");
      const delta = loaded.card - loading.card;
      console.log(`DELTA ${width}px ${name}: card ${loading.card.toFixed(1)} -> ${loaded.card.toFixed(1)} (${delta >= 0 ? "+" : ""}${delta.toFixed(1)} px)`);
      // Nothing above the card ever moves.
      expect(loaded.above).toEqual(loading.above);
      expect(loaded.rows.length).toBe(loading.rows.length);
      if (common) {
        expect(Math.abs(delta)).toBeLessThanOrEqual(1);
        expect(Math.abs(loaded.account - loading.account)).toBeLessThanOrEqual(1);
        // A wrapped subtitle at 360 can't be predicted by a placeholder: rows only compared at 390.
        if (width === 390) loaded.rows.forEach((h, i) => expect(Math.abs(h - loading.rows[i])).toBeLessThanOrEqual(1));
      }
    });
  }
}
