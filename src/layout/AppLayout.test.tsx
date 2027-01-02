import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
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

let isWide = false;
const turnListeners = new Set<() => void>();

function wideWindow(wide: boolean) {
  isWide = wide;
  turnListeners.clear();
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() {
      return isWide && query === DESKTOP_QUERY;
    },
    media: query,
    onchange: null,
    addEventListener: (_: string, fn: () => void) => query === DESKTOP_QUERY && turnListeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => turnListeners.delete(fn),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

/** The phone is turned: the window crosses the wide layout's width. */
function turn(wide: boolean) {
  act(() => {
    isWide = wide;
    turnListeners.forEach((fn) => fn());
  });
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

/** True when `a` comes before `b` in the page, so Tab reaches it first. */
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("turning the phone", () => {
  it("keeps the map, the typed text and the focus, in each layout's tab order", async () => {
    wideWindow(false);
    const user = userEvent.setup();
    const { container } = renderApp("/");
    const map = await screen.findByTestId("map");
    const field = screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" });
    await user.type(field, "Victor");
    const nav = () => screen.getByRole("navigation", { name: "Navigation principale" });
    const main = () => container.querySelector("main")!;
    for (const wide of [true, false, true, false]) {
      turn(wide);
      expect(screen.getByTestId("map")).toBe(map);
      expect(screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" })).toBe(field);
      expect(field).toHaveValue("Victor");
      expect(field).toHaveFocus();
      if (wide) {
        expect(before(nav(), main())).toBe(true);
        expect(before(main(), map)).toBe(true);
        expect(container.querySelector(".sheet")).toBeNull();
        expect(container.querySelector("[data-sheet-host], [data-sheet-size], [style*='--sheet-visible']")).toBeNull();
      } else {
        expect(before(map, main())).toBe(true);
        expect(before(main(), nav())).toBe(true);
        expect(container.querySelector(".sheet")).not.toBeNull();
      }
    }
    expect(mounts.count).toBe(1);
  });

  it("keeps a page without a map, and a map once made", async () => {
    wideWindow(false);
    const { container } = renderApp("/reglages");
    const title = await screen.findByRole("heading", { level: 1, name: "Réglages" });
    turn(true);
    const map = await screen.findByTestId("map");
    turn(false);
    expect(screen.getByRole("heading", { level: 1, name: "Réglages" })).toBe(title);
    expect(title).not.toHaveFocus();
    expect(screen.getByTestId("map")).toBe(map);
    expect(container.querySelector(".phone-map")).toHaveAttribute("inert");
    expect(mounts.count).toBe(1);
  });
});
