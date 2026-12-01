import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "./test/axe";
import { AppRoutes } from "./App";

function renderApp(path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("app shell", () => {
  it("opens on the map, with the Carte tab selected", () => {
    renderApp("/");
    expect(screen.getByRole("heading", { level: 1, name: "Carte" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Carte" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" })).toBeInTheDocument();
  });

  it("switches screens from the tab bar and moves focus to the new heading", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(screen.getByRole("link", { name: "Horaires" }));
    const heading = screen.getByRole("heading", { level: 1, name: "Horaires" });
    expect(heading).toHaveFocus();
    expect(screen.getByRole("link", { name: "Horaires" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(document.title).toBe("Horaires · Névé"));
  });

  it("offers a skip link to the main content", () => {
    renderApp("/");
    expect(screen.getByRole("link", { name: "Aller au contenu" })).toHaveAttribute("href", "#main");
  });

  it("shows a not-found screen for unknown addresses", () => {
    renderApp("/nimporte-quoi");
    expect(screen.getByRole("heading", { level: 1, name: "Page introuvable" })).toBeInTheDocument();
  });
});

describe("settings", () => {
  it("opens from the profile button on the map, and goes back", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(screen.getByRole("link", { name: "Réglages" }));
    expect(screen.getByRole("heading", { level: 1, name: "Réglages" })).toHaveFocus();
    await user.click(screen.getByRole("link", { name: "Retour" }));
    expect(screen.getByRole("heading", { level: 1, name: "Carte" })).toBeInTheDocument();
  });

  it("is no longer linked from Titres", () => {
    renderApp("/titres");
    expect(screen.queryByRole("link", { name: "Réglages" })).toBeNull();
  });

  it("shows the version and opens the privacy and sources pages", async () => {
    const user = userEvent.setup();
    renderApp("/reglages");
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /Confidentialité/ }));
    expect(screen.getByRole("heading", { level: 1, name: "Confidentialité" })).toBeInTheDocument();
    expect(screen.getByText(/calculateur d'itinéraires de M/)).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Retour" }));
    await user.click(screen.getByRole("link", { name: "Sources des données" }));
    expect(screen.getByRole("heading", { level: 1, name: "Sources des données" })).toBeInTheDocument();
    expect(screen.getByText(/OpenStreetMap/)).toBeInTheDocument();
  });

  it("marks the chosen language with a check", async () => {
    const user = userEvent.setup();
    renderApp("/reglages");
    const group = screen.getByRole("radiogroup", { name: "Langue" });
    expect(screen.getByRole("radio", { name: "Français" })).toHaveAttribute("aria-checked", "true");
    expect(group.querySelectorAll("svg")).toHaveLength(1);
    await user.click(screen.getByRole("radio", { name: "English" }));
    expect(await screen.findByRole("radio", { name: "English" })).toHaveAttribute("aria-checked", "true");
  });

  it("forces dark or light theme, and returns to the device theme", async () => {
    const user = userEvent.setup();
    renderApp("/reglages");
    await user.click(screen.getByRole("radio", { name: "Sombre" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    await user.click(screen.getByRole("radio", { name: "Clair" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(screen.getByRole("radiogroup", { name: "Apparence" })).toHaveAccessibleDescription(
      "Auto suit le mode clair ou sombre de votre appareil."
    );
    await user.click(screen.getByRole("radio", { name: "Auto" }));
    expect(document.documentElement).not.toHaveAttribute("data-theme");
  });

  it("switches the whole app to English", async () => {
    const user = userEvent.setup();
    renderApp("/reglages");
    await user.click(screen.getByRole("radio", { name: "English" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Map" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
  });
});

describe("accessibility (axe) on every screen", () => {
  for (const path of ["/", "/itineraire", "/horaires", "/titres", "/reglages", "/reglages/confidentialite", "/reglages/sources", "/inconnu"]) {
    it(`has no violations on ${path}`, async () => {
      const { container } = renderApp(path);
      expect(await axe(container)).toHaveNoViolations();
    });
  }
});

describe("Titres (sign in with M)", () => {
  it("signed out: an enabled sign-in button, no 'Disponible bientôt'", () => {
    renderApp("/titres");
    expect(screen.getByRole("heading", { level: 2, name: "Vos titres, toujours à portée de main" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Se connecter avec M" })).toBeEnabled();
    expect(screen.queryByText("Disponible bientôt")).toBeNull();
    expect(screen.getByText("L'achat, la validation et le contrôle se font dans l'appli M.")).toBeInTheDocument();
  });

  it("the callback page explains a cancelled sign-in and offers to retry", async () => {
    const { container } = renderApp("/titres/connexion?error=access_denied&t=app-test");
    expect(await screen.findByRole("heading", { level: 2, name: "Connexion annulée." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Retour au compte" })).toHaveAttribute("href", "/titres");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("never shows developer wording like 'phase 2'", async () => {
    const { fr } = await import("./i18n/fr");
    const { en } = await import("./i18n/en");
    expect(JSON.stringify(fr)).not.toMatch(/phase/i);
    expect(JSON.stringify(en)).not.toMatch(/phase/i);
  });
});
