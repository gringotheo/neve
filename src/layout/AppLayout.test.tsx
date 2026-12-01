import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import { apiFetch } from "../test/fixtures";
import { AppRoutes } from "../App";
import { DESKTOP_QUERY } from "../hooks/useIsDesktop";
import type { TransitMapProps } from "../map/TransitMap";

// Counts how many times the map is created: on a computer it must survive tab changes.
const mounts = vi.hoisted(() => ({ count: 0 }));

vi.mock("../map/TransitMap", async () => {
  const { useEffect } = await import("react");
  return {
    default: function FakeMap(props: TransitMapProps) {
      useEffect(() => {
        mounts.count += 1;
      }, []);
      return (
        <div data-testid="map" data-selected={props.selectedStop ?? ""}>
          <button type="button" onClick={() => props.onSelectStop("SEM:GENVH")}>
            tap Victor Hugo
          </button>
        </div>
      );
    },
  };
});

const originalMatchMedia = window.matchMedia;

function wideWindow(wide: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: wide && query === DESKTOP_QUERY,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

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

beforeEach(() => {
  mounts.count = 0;
  vi.stubGlobal("fetch", vi.fn(apiFetch()));
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe("computer layout", () => {
  it("puts the tabs and the screen in a panel, with the map beside it", async () => {
    wideWindow(true);
    const { container } = renderApp("/");
    const panel = container.querySelector(".desktop-panel");
    expect(panel).not.toBeNull();
    expect(panel).toContainElement(screen.getByRole("navigation", { name: "Navigation principale" }));
    expect(panel).toContainElement(screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" }));
    expect(container.querySelector(".desktop-map")).toContainElement(await screen.findByTestId("map"));
    // No bottom sheet on a computer.
    expect(container.querySelector(".sheet")).toBeNull();
  });

  it("keeps the same map when switching tabs", async () => {
    wideWindow(true);
    const user = userEvent.setup();
    renderApp("/");
    await screen.findByTestId("map");
    await user.click(screen.getByRole("link", { name: "Horaires" }));
    expect(screen.getByRole("heading", { level: 1, name: "Horaires" })).toHaveFocus();
    await user.click(screen.getByRole("link", { name: "Carte" }));
    expect(screen.getByTestId("map")).toBeInTheDocument();
    expect(mounts.count).toBe(1);
  });

  it("opens a stop tapped on the map from another tab", async () => {
    wideWindow(true);
    const user = userEvent.setup();
    renderApp("/horaires");
    await user.click(await screen.findByRole("button", { name: "tap Victor Hugo" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Victor Hugo" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Carte" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("map")).toHaveAttribute("data-selected", "SEM:GENVH");
  });

  it("has no accessibility violations", async () => {
    wideWindow(true);
    const { container } = renderApp("/");
    await screen.findByTestId("map");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("puts Réglages with the map buttons at the top right, and + / − apart", async () => {
    wideWindow(true);
    const { container } = renderApp("/");
    await screen.findByTestId("map");
    const side = container.querySelector(".map-side");
    expect(side).toContainElement(screen.getByRole("link", { name: "Réglages" }));
    expect(side).toContainElement(screen.getByRole("button", { name: "Me localiser" }));
    const zoom = container.querySelector(".map-zoom");
    expect(zoom).toContainElement(screen.getByRole("button", { name: "Zoomer" }));
    expect(zoom).toContainElement(screen.getByRole("button", { name: "Dézoomer" }));
  });

  it("keeps the phone layout on a narrow window", async () => {
    wideWindow(false);
    const { container } = renderApp("/");
    await waitFor(() => expect(container.querySelector(".sheet")).not.toBeNull());
    expect(container.querySelector(".desktop-panel")).toBeNull();
    // + / − on the phone too, for one hand.
    const zoom = container.querySelector(".map-zoom");
    expect(zoom).toContainElement(screen.getByRole("button", { name: "Zoomer" }));
    expect(zoom).toContainElement(screen.getByRole("button", { name: "Dézoomer" }));
  });
});

describe("phone layout: the map is kept", () => {
  it("keeps the same map, hidden, when switching tabs, and shows it again", async () => {
    wideWindow(false);
    const user = userEvent.setup();
    const { container } = renderApp("/");
    await screen.findByTestId("map");
    // Horaires is drawn over the map too; Compte is not.
    await user.click(screen.getByRole("link", { name: "Horaires" }));
    expect(container.querySelector(".phone-map")).not.toHaveAttribute("data-off");
    await user.click(screen.getByRole("link", { name: "Compte" }));
    const layer = container.querySelector(".phone-map");
    expect(layer).toHaveAttribute("data-off");
    expect(layer).toHaveAttribute("inert");
    await user.click(screen.getByRole("link", { name: "Carte" }));
    expect(container.querySelector(".phone-map")).not.toHaveAttribute("data-off");
    expect(mounts.count).toBe(1);
  });

  it("does not load the map before a map screen is opened", async () => {
    wideWindow(false);
    const user = userEvent.setup();
    const { container } = renderApp("/reglages");
    await screen.findByRole("heading", { level: 1, name: "Réglages" });
    expect(container.querySelector(".phone-map")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Carte" }));
    expect(await screen.findByTestId("map")).toBeInTheDocument();
  });
});
