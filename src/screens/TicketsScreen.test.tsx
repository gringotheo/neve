import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import { queryDefaults } from "../lib/queryClient";
import { saveTickets } from "../lib/savedTickets";
import { forgetTokens } from "../auth/keycloak";
import { airwebFetch } from "../auth/pmg";
import { noteLiveAnswer, noteNoNetwork } from "../store/connection";
import { AppRoutes } from "../App";
import {
  AIRWEB_CARNET,
  AIRWEB_EXPIRED,
  AIRWEB_PASS,
  AIRWEB_UNUSED,
  ROUTES,
  TRAM_B,
  apiFetch,
} from "../test/fixtures";

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { ...queryDefaults, retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** Signed in, with Airweb answering `tickets` (the real shape, fake ids). */
function signedInWith(tickets: unknown) {
  localStorage.setItem(
    "m_tokens",
    JSON.stringify({ access_token: "A", refresh_token: "R", expires_at: Date.now() + 3_600_000 })
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(
      apiFetch({
        "/routers/default/index/routes": [...ROUTES, TRAM_B],
        "/shop/customer/wallet/tickets": tickets,
      })
    )
  );
}

const ID = encodeURIComponent(AIRWEB_PASS.contractId);

beforeEach(() => {
  // Only the clock is faked: timers stay real for React Query and the screens.
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Titres, signed in: the list", () => {
  it("shows the pass as M sends it: name, network, valid until with days left, last validation on tram B", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    signedInWith([AIRWEB_PASS]);
    const { container } = renderApp("/titres");

    const card = (await screen.findByRole("link", { name: "18-64 ans 30 Jours" })).closest("article")!;
    const c = within(card as HTMLElement);
    expect(c.getByText("M réso")).toBeInTheDocument();
    expect(c.queryByText(/abonnement/)).toBeNull(); // M doesn't send it (fix 1)
    expect(c.getByText("Valable")).toBeInTheDocument();
    expect(c.getByText("sam. 5 déc. · 16 jours")).toBeInTheDocument();
    expect(c.getByText("Dernière validation")).toBeInTheDocument();
    expect(c.getByText("jeu. 5 nov. à 17:20")).toBeInTheDocument();
    expect(await c.findByRole("img", { name: "Ligne B" })).toBeInTheDocument();
    // Validating and the inspection code are signed by Airweb; until their package ships, both
    // open the official M wallet (not disabled, not rebuilt).
    const valider = c.getByRole("link", { name: /^Valider · 18-64 ans 30 Jours · ouvre l'appli M$/ });
    expect(valider).toHaveAttribute("href", "https://pass.mobilites-m.fr/mywallet/");
    expect(valider).toHaveAttribute("target", "_blank");
    expect(c.getByRole("link", { name: /^Contrôle · / })).toHaveAttribute(
      "href",
      "https://pass.mobilites-m.fr/mywallet/"
    );
    expect(c.queryByText("Disponible bientôt")).toBeNull();

    expect(screen.getByRole("button", { name: "Se déconnecter" })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("asks Airweb with the user's token and no API key", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    signedInWith([AIRWEB_PASS]);
    renderApp("/titres");
    await screen.findByRole("link", { name: "18-64 ans 30 Jours" });
    const call = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => String(url).includes("/shop/customer/wallet/tickets"))!;
    expect(String(call[0])).toBe("https://api.grenoble.run.airweb.fr/shop/customer/wallet/tickets");
    const headers = (call[1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer A");
    expect(headers["x-apikey"]).toBeUndefined();
  });

  it("an expired pass says so and has no buttons", async () => {
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
    signedInWith([AIRWEB_PASS]);
    renderApp("/titres");
    const card = (await screen.findByRole("link", { name: "18-64 ans 30 Jours" })).closest("article")!;
    expect(within(card as HTMLElement).getByText("Expiré")).toBeInTheDocument();
    expect(within(card as HTMLElement).queryByRole("button")).toBeNull();
    expect(within(card as HTMLElement).queryByRole("link", { name: /Valider/ })).toBeNull();
  });

  it("several tickets: usable first (soonest end on top), then unused, expired last; each its own state", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    // Airweb's order is not ours: send them shuffled.
    signedInWith([AIRWEB_EXPIRED, AIRWEB_UNUSED, AIRWEB_CARNET, AIRWEB_PASS]);
    const { container } = renderApp("/titres");
    await screen.findByRole("link", { name: "18-64 ans 30 Jours" });

    const cards = screen.getAllByRole("article");
    const names = cards.map((a) => within(a).getByRole("heading", { level: 3 }).textContent);
    expect(names).toEqual([
      "18-64 ans 30 Jours",
      "10 voyages",
      "18-64 ans 30 Jours (décembre)",
      "18-64 ans 30 Jours (octobre)",
    ]);
    const [pass, carnet, unused, expired] = cards.map((a) => within(a));
    expect(pass.getByText("Valable")).toBeInTheDocument();
    expect(carnet.getByText("Valable")).toBeInTheDocument();
    expect(carnet.getByText("3 voyages restants")).toBeInTheDocument();
    expect(unused.getByText("Pas encore validé")).toBeInTheDocument();
    expect(unused.getByText("30 jours dès la première validation")).toBeInTheDocument();
    expect(expired.getByText("Expiré")).toBeInTheDocument();

    // Valider on every usable ticket, each naming its own ticket; none on the expired one.
    expect(pass.getByRole("link", { name: /^Valider · 18-64 ans 30 Jours · / })).toBeInTheDocument();
    expect(carnet.getByRole("link", { name: /^Valider · 10 voyages · / })).toBeInTheDocument();
    expect(unused.getByRole("link", { name: /^Valider · 18-64 ans 30 Jours \(décembre\) · / })).toBeInTheDocument();
    expect(expired.queryByRole("link", { name: /^Valider/ })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("several tickets: the one being ridden goes on top", async () => {
    vi.setSystemTime(new Date("2026-11-05T16:42:00Z")); // during the pass's trip
    signedInWith([AIRWEB_CARNET, AIRWEB_PASS]);
    renderApp("/titres");
    await screen.findByRole("link", { name: "18-64 ans 30 Jours" });
    const first = within(screen.getAllByRole("article")[0]);
    expect(first.getByRole("heading", { level: 3 }).textContent).toBe("18-64 ans 30 Jours");
    expect(first.getByText("Trajet en cours")).toBeInTheDocument();
  });

  it("no ticket: says so plainly", async () => {
    signedInWith([]);
    renderApp("/titres");
    expect(await screen.findByText("Aucun titre sur votre compte M.")).toBeInTheDocument();
  });

  it("Airweb down: error + Réessayer", async () => {
    signedInWith([]);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 503 }))));
    renderApp("/titres");
    expect(await screen.findByText("Impossible de charger vos titres.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });
});

describe("Titres without network", () => {
  it("keeps the last list on the device, without the signed validation data", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    signedInWith([AIRWEB_PASS]);
    renderApp("/titres");
    await screen.findByRole("link", { name: "18-64 ans 30 Jours" });
    const saved = JSON.parse(localStorage.getItem("m_alt_tickets") ?? "null");
    expect(saved.tickets).toHaveLength(1);
    expect(saved.tickets[0]).not.toHaveProperty("payload");
  });

  it("shows the kept pass, says \"Hors ligne\" once, and greys the account rows instead of six errors", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    signedInWith([]);
    saveTickets([AIRWEB_PASS], Date.parse("2026-11-19T09:30:00Z"));
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    renderApp("/titres");
    expect(await screen.findByRole("link", { name: "18-64 ans 30 Jours" })).toBeInTheDocument();
    // Said once, beside "Mes titres": no time (the pass shows its own dates).
    expect(screen.getByText("Hors ligne").closest("p")).toHaveTextContent(/^Hors ligne$/);
    // Every account row stays, greyed and not a link.
    const account = (await screen.findByRole("heading", { name: "Mon compte" })).closest("section")!;
    expect(account).toHaveAttribute("data-offline");
    expect(screen.getAllByText("Hors ligne")).toHaveLength(1);
    for (const name of ["Mes achats", "Réductions", "Sur-Mesure", "Services", "Paiement"])
      expect(within(account as HTMLElement).getByText(name)).toBeInTheDocument();
    expect(within(account as HTMLElement).queryAllByRole("link")).toHaveLength(0);
    expect(screen.queryByText("Impossible de charger.")).toBeNull();
  });

  it("the list still in memory says \"Hors ligne\" as soon as the network goes, and un-greys when it's back", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    signedInWith([AIRWEB_PASS]);
    // M's account server answers too (nothing due): the whole app is online.
    const others = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes("pmgback")
          ? Promise.resolve(new Response(JSON.stringify({ message: "Bills not found" }), { status: 404 }))
          : others(input)
      )
    );
    renderApp("/titres");
    await screen.findByRole("link", { name: "18-64 ans 30 Jours" });
    expect(screen.queryByText("Hors ligne")).toBeNull();
    act(() => noteNoNetwork());
    expect(await screen.findAllByText("Hors ligne")).toHaveLength(1);
    // The account rows loaded before go grey too: no page where a change can't be saved.
    const account = screen.getByRole("heading", { name: "Mon compte" }).closest("section")!;
    expect(account).toHaveAttribute("data-offline");
    expect(within(account as HTMLElement).queryAllByRole("link")).toHaveLength(0);
    // The network is back: the next answer from M's account servers makes the rows tappable again.
    noteNoNetwork();
    await act(() => airwebFetch("/shop/customer/wallet/tickets"));
    expect(account).not.toHaveAttribute("data-offline");
    expect(within(account as HTMLElement).getAllByRole("link")).toHaveLength(6);
  });

  it("drops \"Hors ligne\" when the network is back and the live list is the same as the kept one", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    signedInWith([]);
    saveTickets([AIRWEB_PASS], Date.parse("2026-11-19T09:30:00Z"));
    const live = JSON.parse(localStorage.getItem("m_alt_tickets")!).tickets;
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    renderApp("/titres");
    await screen.findByRole("link", { name: "18-64 ans 30 Jours" });
    expect(screen.getByText("Hors ligne")).toBeInTheDocument();

    signedInWith(live);
    act(() => noteLiveAnswer());
    await vi.waitFor(() => expect(screen.queryByText("Hors ligne")).toBeNull());
    const account = screen.getByRole("heading", { name: "Mon compte" }).closest("section")!;
    expect(account).not.toHaveAttribute("data-offline");
  });

  it("forgets the kept tickets with the session", () => {
    saveTickets([AIRWEB_PASS]);
    forgetTokens();
    expect(localStorage.getItem("m_alt_tickets")).toBeNull();
  });
});

describe("Titres, signed in: one ticket", () => {
  it("the card opens the ticket, with its details and a way back", async () => {
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    signedInWith([AIRWEB_PASS]);
    const user = userEvent.setup();
    const { container } = renderApp("/titres");
    await user.click(await screen.findByRole("link", { name: "18-64 ans 30 Jours" }));

    expect(await screen.findByRole("heading", { level: 1, name: "18-64 ans 30 Jours" })).toBeInTheDocument();
    expect(screen.getByText("sam. 5 déc. · 16 jours")).toBeInTheDocument();
    expect(screen.getByText("Réseau")).toBeInTheDocument();
    expect(screen.getByText("0000-0000-0000")).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    await user.click(screen.getByRole("link", { name: "Retour au compte" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Compte" })).toBeInTheDocument();
  });

  it("during a trip: 'Trajet en cours', minutes left, validated at and transfers until", async () => {
    vi.setSystemTime(new Date("2026-11-05T16:42:00Z")); // 17:42 in Grenoble, validated 17:20
    signedInWith([AIRWEB_PASS]);
    const { container } = renderApp(`/titres/${ID}`);

    const ride = await screen.findByRole("region", { name: "Trajet en cours" });
    const r = within(ride);
    expect(r.getByText((_, el) => el?.className === "wait-min" && el.textContent === "38 min")).toBeInTheDocument();
    expect(r.getByText("Validé à 17:20")).toBeInTheDocument();
    expect(r.getByText("Correspondances jusqu'à 18:19")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Afficher le code de contrôle · / })).toHaveAttribute(
      "href",
      "https://pass.mobilites-m.fr/mywallet/"
    );
    expect(screen.getByRole("link", { name: /^Valider une correspondance · / })).toHaveAttribute(
      "href",
      "https://pass.mobilites-m.fr/mywallet/"
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it("a ticket no longer on the account says so", async () => {
    signedInWith([AIRWEB_PASS]);
    renderApp("/titres/unknown");
    expect(await screen.findByText("Ce titre n'est plus sur votre compte M.")).toBeInTheDocument();
  });
});
