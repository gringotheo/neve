import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import { AppRoutes } from "../App";
import { AIRWEB_PASS, ROUTES, TRAM_B, apiFetch } from "../test/fixtures";
import { ACCOUNT_ME, AIRWEB_BENEFITS, AIRWEB_ORDERS, SERVICE_FUNCTIONS } from "../test/accountFixtures";

// pmgback needs the DSI's key: a fake one here (the real one lives in .env.local only).
vi.mock("../config", async (orig) => ({
  ...(await orig<typeof import("../config")>()),
  PMG: { baseUrl: "https://pmgback.mobilites-m.fr/passmobilite-engine", apiKey: "test-key" },
}));

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** M's answers as seen live (personal values replaced). */
const ANSWERS: Record<string, unknown> = {
  "/routers/default/index/routes": [...ROUTES, TRAM_B],
  "/shop/customer/wallet/tickets": [AIRWEB_PASS],
  "/shop/benefit/statuses": AIRWEB_BENEFITS,
  "/shop/customer/orders": AIRWEB_ORDERS,
  "/v1/mobilityAccount/me": ACCOUNT_ME,
  "/v1/cms/servicefunctions": SERVICE_FUNCTIONS,
  "/v1/mobilityAccount/invoices/me/month/paid": [],
  "/v1/payment/me/list": [],
};

/** Signed in; `/upcoming` answers 404 "Bills not found" like pmgback when nothing is due. */
function signedIn(overrides: Record<string, unknown> = {}) {
  localStorage.setItem(
    "m_tokens",
    JSON.stringify({ access_token: "A", refresh_token: "R", expires_at: Date.now() + 3_600_000 })
  );
  const api = apiFetch({ ...ANSWERS, ...overrides });
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/upcoming") && !("/upcoming" in overrides)) {
      return new Response(JSON.stringify({ message: "Bills not found" }), { status: 404 });
    }
    return api(input);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Compte tab", () => {
  it("is the last tab, named Compte", () => {
    renderApp("/");
    const nav = screen.getByRole("navigation", { name: "Navigation principale" });
    expect(within(nav).getByRole("link", { name: "Compte" })).toHaveAttribute("href", "/titres");
    expect(within(nav).queryByRole("link", { name: "Titres" })).toBeNull();
  });

  it("signed in: the tickets first (Valider one tap away), then the account rows with their state", async () => {
    const fetchMock = signedIn();
    const { container } = renderApp("/titres");
    expect(screen.getByRole("heading", { level: 1, name: "Compte" })).toBeInTheDocument();
    const tickets = screen.getByRole("region", { name: "Mes titres" });
    expect(await within(tickets).findByRole("link", { name: /^Valider · 18-64 ans 30 Jours/ })).toBeInTheDocument();

    const rows = within(screen.getByRole("list", { name: "Mon compte" }));
    expect(await rows.findByRole("link", { name: /Camille Martin.*Identité, photo et e-mail/ })).toHaveAttribute("href", "/titres/profil");
    expect(await rows.findByText("Aucun justificatif validé")).toBeInTheDocument();
    expect(await rows.findByText("5 commandes")).toBeInTheDocument();
    expect(await rows.findByText("Rien à payer ce mois-ci")).toBeInTheDocument();
    expect(await rows.findByText("27 services de M et de ses partenaires")).toBeInTheDocument();
    expect(await rows.findByText("Aucune carte enregistrée")).toBeInTheDocument();
    // Mes achats second, right under the profile.
    expect(rows.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual([
      "/titres/profil", "/titres/achats", "/titres/reductions", "/titres/sur-mesure", "/titres/services", "/titres/paiement",
    ]);
    expect(screen.getByRole("link", { name: /^Modifier mon compte sur le site M/ })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("button", { name: "Se déconnecter" })).toBeInTheDocument();

    // pmgback calls carry the key; no prepaid call is made (not needed).
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls.some((u) => u.includes("/prepaid/"))).toBe(false);
    expect(urls.some((u) => u.includes("/v1/bill/payments/100001/upcoming"))).toBe(true);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("a row whose server fails says so, the others still show", async () => {
    signedIn({ "/shop/customer/orders": undefined });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/shop/customer/orders")) return new Response("{}", { status: 500 });
        if (url.includes("/upcoming")) return new Response("{}", { status: 404 });
        return apiFetch(ANSWERS)(input);
      })
    );
    renderApp("/titres");
    const rows = within(screen.getByRole("list", { name: "Mon compte" }));
    expect(await rows.findByText("Impossible de charger.")).toBeInTheDocument();
    expect(await rows.findByText("Aucune carte enregistrée")).toBeInTheDocument();
  });
});

describe("Compte pages", () => {
  it("Profil: identity + photo validated, e-mail not verified, active since", async () => {
    signedIn();
    const { container } = renderApp("/titres/profil");
    expect(screen.getByRole("heading", { level: 1, name: "Profil" })).toBeInTheDocument();
    expect(await screen.findByText("Camille Martin")).toBeInTheDocument();
    expect(screen.getByText("Compte actif depuis le 3 mai 2026")).toBeInTheDocument();
    const list = within(screen.getByRole("list", { name: "Profil" }));
    expect(list.getAllByText("Validée")).toHaveLength(2);
    expect(list.getByText("camille.martin@example.org")).toBeInTheDocument();
    expect(list.getByText("Non vérifié")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Retour au compte" })).toHaveAttribute("href", "/titres");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("Réductions: M réso's 10 as sent, what each adds; the other networks open on demand", async () => {
    signedIn();
    const user = userEvent.setup();
    const { container } = renderApp("/titres/reductions");
    const mReso = within(await screen.findByRole("list", { name: "M réso" }));
    expect(mReso.getAllByRole("listitem")).toHaveLength(10);
    expect(mReso.getByText("QFA")).toBeInTheDocument();
    expect(mReso.getByText("Justificatif étudiant")).toBeInTheDocument();
    expect(mReso.getAllByText("Rien de plus").length).toBeGreaterThan(0);
    const others = screen.getByRole("button", { name: /Autres réseaux/ });
    expect(others).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Autres réseaux" })).toBeNull();
    await user.click(others);
    expect(within(screen.getByRole("list", { name: "Autres réseaux" })).getAllByRole("listitem")).toHaveLength(16);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("Mes achats: newest first, the canceled one apart and left out of the year's total", async () => {
    signedIn();
    const { container } = renderApp("/titres/achats");
    const year = await screen.findByRole("list", { name: /^280,20\s€ payés en 2026$/ });
    const items = within(year).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(within(items[0]).getByText("5 nov. 2026 · 08:05")).toBeInTheDocument();
    // Each purchase opens its own page.
    expect(within(items[0]).getByRole("link")).toHaveAttribute("href", "/titres/achats/00000000-0000-4000-8000-000000000001");
    expect(within(items[4]).getByText("Annulée")).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("Achat: amount once, M réso ticket, card + VAT in the tickets box, reference copied in place, invoice on M's site", async () => {
    signedIn();
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container } = renderApp("/titres/achats/00000000-0000-4000-8000-000000000001");
    expect(screen.getByRole("heading", { level: 1, name: "Achat" })).toBeInTheDocument();
    const card = within(await screen.findByRole("region", { name: "Achat" }));
    expect(card.getByText("70,30 €")).toBeInTheDocument();
    expect(card.getByText("5 nov. 2026 · 08:05")).toBeInTheDocument();
    expect(card.getByText("Payée")).toBeInTheDocument();
    expect(screen.getAllByText("70,30 €")).toHaveLength(2); // the card + the ticket's unit price, no "Total" row
    const tickets = within(screen.getByRole("list", { name: "Titres" }));
    expect(tickets.getByText("M réso")).toBeInTheDocument();
    expect(tickets.getByText("Carte bancaire")).toBeInTheDocument();
    expect(tickets.getByText("dont TVA 10 % : 6,39 €")).toBeInTheDocument();
    const ref = screen.getByRole("button", { name: /^Référence 0000-0000-0001/ });
    await user.click(ref);
    expect(writeText).toHaveBeenCalledWith("0000-0000-0001");
    expect(await within(ref).findByText("Copiée")).toBeInTheDocument();
    const invoice = screen.getByRole("link", { name: /^Facture sur le site M/ });
    expect(invoice).toHaveAttribute("href", "https://pass.mobilites-m.fr/mypass/services/my-purchases");
    expect(invoice).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Retour à Mes achats" })).toHaveAttribute("href", "/titres/achats");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("Achat annulé: tag, no VAT; an unknown id says so", async () => {
    signedIn();
    const canceled = AIRWEB_ORDERS.find((o) => o.status === "CANCELED")!;
    const { unmount } = renderApp(`/titres/achats/${canceled.id}`);
    const card = within(await screen.findByRole("region", { name: "Achat" }));
    expect(card.getByText("Annulée")).toBeInTheDocument();
    expect(screen.queryByText(/TVA/)).toBeNull();
    unmount();
    renderApp("/titres/achats/nope");
    expect(await screen.findByText("Cet achat n'est plus dans la liste de M.")).toBeInTheDocument();
  });

  it("Services: one titled list per M section (no switch), links open outside, no generic 'Lien vers…' line", async () => {
    signedIn();
    const { container } = renderApp("/titres/services");
    const list = within(await screen.findByRole("list", { name: "Transport en commun" }));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Transport en commun", "Vélo / trottinette", "Covoiturage", "Voiture",
    ]);
    expect(list.getAllByRole("link")).toHaveLength(8);
    expect(list.getByText("Réservation fortement recommandée")).toBeInTheDocument();
    expect(screen.queryByText(/^Lien vers/)).toBeNull();
    const flix = list.getByRole("link", { name: /^Voyager avec les bus FlixBus · ouvre un autre site$/ });
    expect(flix).toHaveAttribute("href", "https://www.flixbus.fr/");
    expect(flix).toHaveAttribute("target", "_blank");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("Sur-Mesure and Paiement: the real empty states", async () => {
    signedIn();
    const { container, unmount } = renderApp("/titres/sur-mesure");
    expect(await screen.findByText("Rien à payer ce mois-ci")).toBeInTheDocument();
    expect(screen.getByText("Aucune pour l'instant")).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    const pay = renderApp("/titres/paiement");
    expect(await screen.findByText("Aucune carte enregistrée")).toBeInTheDocument();
    expect(await axe(pay.container)).toHaveNoViolations();
  });

  it("signed out, a sub-page shows the M login", () => {
    localStorage.removeItem("m_tokens");
    renderApp("/titres/reductions");
    expect(screen.getByRole("heading", { level: 1, name: "Compte" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Se connecter avec M" })).toBeEnabled();
  });
});
