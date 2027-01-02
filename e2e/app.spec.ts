import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const SCREENS = ["/", "/?lieu=parking%3A38185-P-003", "/?lieu=agency%3AAL", "/?lieu=citiz%3A727", "/?lieu=cam%3ARondeau_S", "/itineraire", "/horaires", "/horaires/SEM%3AA", "/titres", "/titres/connexion?error=access_denied", "/titres/reductions", "/reglages", "/reglages/confidentialite", "/reglages/sources"];

test("opens on the map with search and the tab bar", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Carte" })).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveTitle("Carte · Névé");
});

test("tab bar moves between screens", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Itinéraire" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Itinéraire" })).toBeFocused();
  await page.getByRole("link", { name: "Compte" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compte" })).toBeVisible();
});

// "Se connecter avec M" goes to M's real login page with a PKCE challenge, even
// without crypto.subtle (removed here, as on the phone over plain http).
test("Titres: sign in opens M's login page, without crypto.subtle", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window.crypto, "subtle", { value: undefined });
  });
  await page.goto("/titres");
  const authRequest = page.waitForRequest(/openid-connect\/auth\?/);
  await page.getByRole("button", { name: "Se connecter avec M" }).click();
  const sent = new URL((await authRequest).url());
  expect(sent.searchParams.get("code_challenge_method")).toBe("S256");
  expect(sent.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(sent.searchParams.get("redirect_uri")).toMatch(/\/titres\/connexion$/);
  await expect(page.locator("#kc-form-login")).toBeVisible();
});

test("Titres: the M sign-in callback, cancelled, offers to retry and to go back", async ({ page }) => {
  await page.goto("/titres/connexion?error=access_denied");
  await expect(page.getByRole("heading", { level: 2, name: "Connexion annulée." })).toBeVisible();
  await page.getByRole("link", { name: "Retour au compte" }).click();
  await expect(page).toHaveURL(/\/titres$/);
  await expect(page.getByRole("button", { name: "Se connecter avec M" })).toBeEnabled();
});

test("settings are remembered after a reload", async ({ page }) => {
  await page.goto("/reglages");
  await page.getByRole("radio", { name: "Sombre" }).check();
  await page.getByRole("radio", { name: "English" }).check();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

// In dark a shadow under the chosen segment darkens the strip below it, and the strip above then
// looks thicker.
for (const [theme, system, shadowed] of [
  ["system", "light", true],
  ["light", "dark", true],
  ["system", "dark", false],
  ["dark", "light", false],
] as const) {
  test(`chosen segment: ${shadowed ? "a shadow" : "no shadow"} with theme "${theme}" on a ${system} phone`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: system });
    await page.addInitScript((theme) => localStorage.setItem("m_alt_settings", JSON.stringify({ state: { theme }, version: 0 })), theme);
    const chosen = page.getByRole("radio", { checked: true }).and(page.locator(".segment"));
    const expectShadow = async () => {
      if (shadowed) await expect(chosen).not.toHaveCSS("box-shadow", "none");
      else await expect(chosen).toHaveCSS("box-shadow", "none");
    };
    await page.goto("/reglages");
    await expectShadow();
    await page.goto("/itineraire");
    await page.locator("button.route-hour").click();
    await expectShadow();
  });
}

test("works with the keyboard only: skip link reaches the content", async ({ page }) => {
  await page.goto("/horaires");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Aller au contenu" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
});

// A press (squash to 1.06) or a focus ring must not be cut by a scrolling or rounded container.
test("no button's press animation or focus ring is cut by its container", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); // focusing the search field moves the sheet
  for (const path of [...SCREENS, "/?arret=SEM%3AGENVH"]) {
    await page.goto(path);
    await expect(page.locator("#main h1")).toBeAttached();
    await page.waitForTimeout(800);
    await page.keyboard.press("Tab"); // keyboard mode: focus() below then shows the :focus-visible ring
    const cut = await page.evaluate(() => {
      const out: string[] = [];
      for (const control of document.querySelectorAll<HTMLElement>("button, a, input")) {
        // The search field draws its ring on its wrapper (:focus-within).
        const el = control.closest<HTMLElement>(".search-field") ?? control;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        control.focus({ preventScroll: true });
        const cs = getComputedStyle(el);
        const ring = cs.outlineStyle === "none" ? 0 : Math.max(0, parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset || "0"));
        control.blur();
        // Rows of scrolling lists highlight instead of squashing.
        const squashes = el.matches("button:not(.map-button):not(.list-row-inner):not(.result):not(.trip-card):not(.rail-link)");
        const grow = squashes ? (Math.max(r.width, r.height) * 0.06) / 2 : 0;
        const m = Math.max(ring, grow);
        let a = el.parentElement;
        while (a && a !== document.body) {
          const s = getComputedStyle(a);
          if (s.overflowX !== "visible" || s.overflowY !== "visible") break;
          a = a.parentElement;
        }
        if (!a || a === document.body) continue;
        const c = a.getBoundingClientRect();
        // Partly scrolled out of a scrolling list: that's scrolling, not clipping. A control
        // fully in view whose ring or press sticks out (the ★ bug) is still caught.
        const scrolls = a.scrollHeight > a.clientHeight || a.scrollWidth > a.clientWidth;
        if (r.bottom < c.top || r.top > c.bottom) continue; // scrolled out of view
        // A row ending right at a scrolling list's edge (its ring past it): the list goes on there.
        if (scrolls && (r.top < c.top || r.bottom + m > c.bottom)) continue;
        const over = Math.max(c.top - (r.top - m), r.bottom + m - c.bottom, c.left - (r.left - m), r.right + m - c.right);
        if (over > 0.5) out.push(`${el.className || el.tagName} "${el.getAttribute("aria-label") ?? el.textContent?.trim()}" cut ${over.toFixed(1)}px by ${a.className}`);
      }
      return out;
    });
    expect(cut, path).toEqual([]);
  }
});

// Full axe check in a real browser, colour contrast included, in both themes.
for (const scheme of ["light", "dark"] as const) {
  for (const path of SCREENS) {
    test(`no accessibility violations on ${path} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto(path);
      await expect(page.locator("#main h1")).toBeAttached();
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations, JSON.stringify(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]), null, 1)).toEqual([]);
    });
  }
}
