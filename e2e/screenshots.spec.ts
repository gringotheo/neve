// Kit engine (managed). Run by /verify: SHOTS=1 SHOTS_DIR=<dir> npx playwright test e2e/screenshots.spec.ts
// Every screen at phone size, light + dark. SHOTS_SIZES=all + SHOTS_ONLY=a,b adds every size for those screens.
import { test } from "@playwright/test";
import { SCREENS, SIZES } from "./screens";

const on = !!process.env.SHOTS;
const dir = process.env.SHOTS_DIR || "test-results/shots";
const only = (process.env.SHOTS_ONLY || "").split(",").filter(Boolean);
const all = process.env.SHOTS_SIZES === "all";

test.skip(!on, "screenshots run only from /verify (SHOTS=1)");

for (const screen of SCREENS) {
  const sizes = all && (!only.length || only.includes(screen.name)) ? Object.keys(SIZES) : ["phone"];
  for (const size of sizes) {
    for (const scheme of ["light", "dark"] as const) {
      test(`shot: ${screen.name} ${size} ${scheme}`, async ({ browser, baseURL }) => {
        const ctx = await browser.newContext({ viewport: SIZES[size], colorScheme: scheme, baseURL });
        const page = await ctx.newPage();
        await page.goto(screen.path);
        await (screen.ready ? screen.ready(page) : page.waitForLoadState("networkidle"));
        await page.waitForTimeout(400);
        const file = `${dir}/${screen.name}-${size}-${scheme}.png`;
        await page.screenshot({ path: file, fullPage: true });
        console.log(file);
        await ctx.close();
      });
    }
  }
}
