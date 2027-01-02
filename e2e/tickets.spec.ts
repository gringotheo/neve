import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import AxeBuilder from "@axe-core/playwright";
import { AIRWEB_CARNET, AIRWEB_EXPIRED, AIRWEB_PASS, AIRWEB_UNUSED } from "../src/test/fixtures";
import { mockAccount } from "./mockAccount";

// Titres signed in, in a real browser. Airweb is mocked with the real answer's
// shape (fake ids): a test must never read a real account. The open M API stays live.

// Our users are in Grenoble: times as they read them.
test.use({ timezoneId: "Europe/Paris" });

async function signedIn(page: Page, at: string, tickets: unknown[] = [AIRWEB_PASS]) {
  await page.clock.setFixedTime(new Date(at));
  await mockAccount(page, tickets);
}

const axe = (page: Page) =>
  new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();

for (const scheme of ["light", "dark"] as const) {
  test(`Titres: the pass, then its page during a trip (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await signedIn(page, "2026-11-05T16:42:00Z");
    await page.goto("/titres");

    const card = page.locator("article.ticket-card");
    // Exact: the ticket label also appears inside the Valider / Contrôle link labels.
    await expect(card.getByRole("link", { name: "18-64 ans 30 Jours", exact: true })).toBeVisible();
    await expect(card.getByText("Trajet en cours")).toBeVisible();
    let results = await axe(page);
    expect(results.violations.map((v) => v.id)).toEqual([]);

    // The whole card opens the ticket (tap away from the buttons).
    await card.click({ position: { x: 30, y: 20 } });
    await expect(page.getByRole("heading", { level: 1, name: "18-64 ans 30 Jours" })).toBeVisible();
    const ride = page.getByRole("region", { name: "Trajet en cours" });
    await expect(ride.getByText("Validé à 17:20")).toBeVisible();
    await expect(ride.getByRole("img", { name: "Ligne B" })).toBeVisible();
    results = await axe(page);
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`Titres: several tickets, in order, all reachable (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await signedIn(page, "2026-11-19T10:00:00Z", [AIRWEB_EXPIRED, AIRWEB_UNUSED, AIRWEB_CARNET, AIRWEB_PASS]);
    await page.goto("/titres");

    const titles = page.locator("article.ticket-card h3");
    await expect(titles).toHaveText([
      "18-64 ans 30 Jours",
      "10 voyages",
      "18-64 ans 30 Jours (décembre)",
      "18-64 ans 30 Jours (octobre)",
    ]);
    const results = await axe(page);
    expect(results.violations.map((v) => v.id)).toEqual([]);

    // The last card (expired, below the fold) scrolls into reach and opens its own page.
    await page.getByRole("link", { name: "18-64 ans 30 Jours (octobre)", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "18-64 ans 30 Jours (octobre)" })).toBeVisible();
    await expect(page.getByText("Expiré")).toBeVisible();
  });
}

test("Titres: Valider opens the official M wallet, not the ticket page", async ({ page }) => {
  await signedIn(page, "2026-11-19T10:00:00Z");
  await page.goto("/titres");
  // Signing is Airweb's; until their package ships, Valider / Contrôle open the official wallet.
  const valider = page.getByRole("link", { name: /^Valider · / });
  await expect(valider).toHaveAttribute("href", "https://pass.mobilites-m.fr/mywallet/");
  await expect(valider).toHaveAttribute("target", "_blank");
  await expect(valider).toHaveAttribute("rel", /noopener/);
  await expect(page).toHaveURL(/\/titres$/);
});

// The Compte tab = tickets first, then the account; every page in both themes.
for (const scheme of ["light", "dark"] as const) {
  test(`Compte: tickets, then the account rows, and each page (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await signedIn(page, "2026-11-20T10:00:00Z");
    await page.goto("/titres");
    await expect(page.getByRole("heading", { level: 1, name: "Compte" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Valider · / })).toBeVisible();
    const rows = page.getByRole("list", { name: "Mon compte" });
    await expect(rows.getByText("27 services de M et de ses partenaires")).toBeVisible();
    await expect(rows.getByText("Rien à payer ce mois-ci")).toBeVisible();
    let results = await axe(page);
    expect(results.violations.map((v) => v.id)).toEqual([]);

    const pages: [RegExp, string, string][] = [
      [/^Camille Martin/, "Profil", "Compte actif depuis le 3 mai 2026"],
      [/^Réductions/, "Réductions", "Justificatif étudiant"],
      [/^Mes achats/, "Mes achats", "Annulée"],
      [/^Sur-Mesure/, "Sur-Mesure", "Aucune pour l'instant"],
      [/^Services/, "Services", "Réservation fortement recommandée"],
      [/^Paiement/, "Paiement", "Aucune carte enregistrée"],
    ];
    for (const [row, h1, text] of pages) {
      await rows.getByRole("link", { name: row }).click();
      await expect(page.getByRole("heading", { level: 1, name: h1 })).toBeFocused();
      await expect(page.getByText(text).first()).toBeVisible();
      results = await axe(page);
      expect(results.violations.map((v) => `${h1}: ${v.id}`)).toEqual([]);
      await page.getByRole("link", { name: "Retour au compte" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Compte" })).toBeVisible();
    }

    // A purchase opens its page; the reference copies in place; back returns to Mes achats.
    await rows.getByRole("link", { name: /^Mes achats/ }).click();
    await page.getByRole("list", { name: /payés en 2026/ }).getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Achat" })).toBeFocused();
    await expect(page.getByText("dont TVA 10 % : 6,39 €")).toBeVisible();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: /^Référence 0000-0000-0001/ }).click();
    await expect(page.getByText("Copiée")).toBeVisible();
    results = await axe(page);
    expect(results.violations.map((v) => `Achat: ${v.id}`)).toEqual([]);
    await page.getByRole("link", { name: "Retour à Mes achats" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Mes achats" })).toBeVisible();
  });
}

// Profil's edit sheets, in both themes, with M's calls mocked.
for (const scheme of ["light", "dark"] as const) {
  test(`Profil: phone, Oùra, plate and address sheets (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await signedIn(page, "2026-11-20T10:00:00Z");
    await page.goto("/titres/profil");
    const data = page.getByRole("list", { name: "Mes données" });
    await expect(data.getByRole("button", { name: /^Carte Oùra.*Ajouter/ })).toBeVisible();
    let results = await axe(page);
    expect(results.violations.map((v) => `Profil: ${v.id}`)).toEqual([]);

    // Phone: number, then the code step.
    await page.getByRole("button", { name: /^Téléphone/ }).click();
    const phone = page.getByRole("dialog", { name: "Téléphone" });
    await phone.getByLabel("Numéro de portable").fill("06 12 34 56 78");
    await phone.getByRole("button", { name: "Recevoir le code" }).click();
    await expect(phone.getByLabel("Code à 6 chiffres")).toBeFocused();
    results = await axe(page);
    expect(results.violations.map((v) => `Code: ${v.id}`)).toEqual([]);
    await phone.getByLabel("Code à 6 chiffres").fill("482913");
    await phone.getByRole("button", { name: "Valider" }).click();
    await expect(page.getByText("Enregistré", { exact: true })).toBeVisible();

    // Plate with a typed value and the remove question; the address form.
    await data.getByRole("button", { name: /^Plaque/ }).click();
    const plate = page.getByRole("dialog", { name: "Plaque d'immatriculation" });
    // Dashes as you type (today's format), and Backspace takes the dash away for good.
    const field = plate.getByLabel("Plaque", { exact: true });
    await field.pressSequentially("ab");
    await expect(field).toHaveValue("AB-");
    await field.press("Backspace");
    await expect(field).toHaveValue("AB");
    await field.pressSequentially("123cd");
    await expect(field).toHaveValue("AB-123-CD");
    await expect(plate.getByRole("button", { name: "Enregistrer" })).toBeEnabled();
    results = await axe(page);
    expect(results.violations.map((v) => `Plaque: ${v.id}`)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(plate).toBeHidden();

    await data.getByRole("button", { name: /^Adresse de facturation/ }).click();
    const address = page.getByRole("dialog", { name: "Adresse de facturation" });
    await address.getByLabel("Rue").fill("rue Félix Poulat");
    await address.getByLabel("Code postal").fill("38000");
    await address.getByLabel("Ville").fill("Grenoble");
    // The focused field's ring is drawn inside: nothing for the sheet to cut.
    await address.getByLabel("Ville").focus();
    results = await axe(page);
    expect(results.violations.map((v) => `Adresse: ${v.id}`)).toEqual([]);
    await address.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Enregistrée", { exact: true })).toBeVisible();
  });
}

// A real photo goes through the browser's shrinking and both
// sides reach M's licence call; the home proof tile sits in the address sheet. Both themes.
for (const scheme of ["light", "dark"] as const) {
  test(`Profil: licence photos and home proof (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await signedIn(page, "2026-11-20T10:00:00Z");
    const bodies: unknown[] = [];
    page.on("request", (r) => {
      if (r.method() === "PUT" && r.url().includes("/drivingLicense")) bodies.push(r.postDataJSON());
    });
    await page.goto("/titres/profil");
    const data = page.getByRole("list", { name: "Mes données" });
    await data.getByRole("button", { name: /^Permis de conduire/ }).click();
    const sheet = page.getByRole("dialog", { name: "Permis de conduire" });
    // A 3000 × 2000 PNG drawn in the page: big enough to be shrunk to 2000 px.
    const png = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 3000;
      c.height = 2000;
      const g = c.getContext("2d")!;
      g.fillStyle = "#c0461b";
      g.fillRect(0, 0, 3000, 2000);
      return c.toDataURL("image/png").split(",")[1];
    });
    const file = (name: string) => ({ name, mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await sheet.getByLabel(/^Recto/).setInputFiles(file("recto.png"));
    await sheet.getByLabel(/^Verso/).setInputFiles(file("verso.png"));
    await expect(sheet.getByRole("button", { name: "Retirer la photo verso" })).toBeVisible();
    await expect(sheet.locator("img.scan-preview")).toHaveCount(2);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.map((v) => `Permis: ${v.id}`)).toEqual([]);
    await sheet.getByRole("button", { name: "Envoyer à M" }).click();
    await expect(page.getByText("Envoyé", { exact: true })).toBeVisible();
    expect(bodies).toHaveLength(1);
    const body = bodies[0] as { frontSideScan: string; backSideScan: string; hasUploadedScans: boolean };
    expect(body.hasUploadedScans).toBe(true);
    expect(body.frontSideScan).toMatch(/^data:image\/jpeg;base64,/);
    // Shrunk: the JPEG's width is 2000 px.
    const width = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img.naturalWidth;
    }, body.frontSideScan);
    expect(width).toBe(2000);

    await data.getByRole("button", { name: /^Adresse de domicile/ }).click();
    const home = page.getByRole("dialog", { name: "Adresse de domicile" });
    await expect(home.getByText("(facultatif)")).toBeVisible();
    const homeA11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(homeA11y.violations.map((v) => `Domicile: ${v.id}`)).toEqual([]);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`Compte: signing out stays on the page, at its top, title focused (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signedIn(page, "2026-11-19T10:00:00Z");
    const sent: string[] = [];
    await page.route("https://pass.mobilites-m.fr/**/logout**", (route) => {
      sent.push(`${route.request().method()} ${route.request().postData()}`);
      return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await page.goto("/titres");
    await expect(page.getByRole("link", { name: "18-64 ans 30 Jours", exact: true })).toBeVisible();
    await page.evaluate(() => ((window as unknown as { samePage: boolean }).samePage = true));
    const out = page.getByRole("button", { name: "Se déconnecter" });
    await out.scrollIntoViewIfNeeded();
    const main = page.locator(".app-main");
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);

    await out.click();

    await expect(page.getByRole("button", { name: /Se connecter/ })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Compte" })).toBeFocused();
    expect(await main.evaluate((el) => el.scrollTop)).toBe(0);
    await expect.poll(() => sent).toEqual([expect.stringMatching(/^POST client_id=[^&]+&refresh_token=R$/)]);
    expect(await page.evaluate(() => (window as unknown as { samePage?: boolean }).samePage)).toBe(true);
    expect(await page.evaluate(() => [localStorage.getItem("m_tokens"), localStorage.getItem("m_alt_tickets")])).toEqual([null, null]);
    expect((await axe(page)).violations.map((v) => v.id)).toEqual([]);
  });
}
