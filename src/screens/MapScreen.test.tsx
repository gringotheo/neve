import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import {
  apiFetch,
  CABLE_CALENDAR,
  CABLE_ROUTE,
  CABLE_STATIONS,
  CABLE_TIMETABLE,
  CLUSTERS,
  ROUTES,
  stopTimes,
  timetable,
  VOI_VEHICLES,
} from "../test/fixtures";
import type { TimetableDirection } from "../api/types";
import { MapScreen, MapStage } from "./MapScreen";
import { useMapPrefs, MAP_GROUP_DEFAULTS, POI_DEFAULTS } from "../store/mapPrefs";
import { useFavorites } from "../store/favorites";
import { setSharedSheetHeight } from "../store/sheetHeight";
import { usePosition } from "../store/position";
import { useTrip } from "../store/trip";
import type { TransitMapProps } from "../map/TransitMap";

// The real map needs WebGL, which jsdom lacks. This stand-in shows what the
// screen passes to the map, and lets a test "tap" a stop or the empty map.
vi.mock("../map/TransitMap", () => ({
  default: (props: TransitMapProps) => (
    <div
      data-testid="map"
      data-selected={props.selectedStop ?? ""}
      data-line={props.selectedLine ?? ""}
      data-lines={props.lines?.features.length ?? 0}
      data-stops={props.stops?.features.length ?? 0}
      data-position={props.position ? `${props.position.lat},${props.position.lon}` : ""}
      data-tram={String(props.visible.tram)}
      data-theme={props.theme}
      data-pois={(props.pois?.features ?? []).map((f) => `${f.properties.key}=${f.properties.label}`).join(" ")}
      data-poi={props.selectedPoi ?? ""}
      data-traffic={(props.traffic?.features ?? []).map((f) => `${f.properties.id}=${f.properties.level}`).join(" ")}
    >
      <button type="button" onClick={() => props.onSelectPoi?.("parking:38185-P-003")}>
        tap Hoche car park
      </button>
      <button type="button" onClick={() => props.onSelectStop("SEM:GENVH")}>
        tap Victor Hugo
      </button>
      <button type="button" onClick={() => props.onSelectStop(null)}>
        tap empty map
      </button>
      <button type="button" onClick={() => props.onSelectStops?.(["SEM:GENVH", "SEM:GENCHAV"])}>
        tap two stops
      </button>
    </div>
  ),
}));

function LocationProbe() {
  const { search } = useLocation();
  return <span data-testid="search">{search}</span>;
}

function renderMap(path = "/", retry: number | false = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/"
            element={
              <main id="main">
                {/* On a phone the map lives in the app frame, beside the screen. */}
                <MapStage />
                <MapScreen />
                <LocationProbe />
              </main>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function mockGeolocation(impl: (ok: PositionCallback, err: PositionErrorCallback) => void) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: vi.fn(impl) },
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(apiFetch()));
  useMapPrefs.setState({ visible: { ...MAP_GROUP_DEFAULTS }, pois: { ...POI_DEFAULTS }, traffic: false });
  useFavorites.setState({ stops: [], lines: [] });
  usePosition.setState({ position: null, request: 0 });
});

/** The app's sheet starts large (one shared height). */
const largeHome = () => setSharedSheetHeight(2);

describe("map screen: home", () => {
  it("gives the map the lines and stops, and shows search + favourites", async () => {
    renderMap();
    const map = await screen.findByTestId("map");
    await waitFor(() => expect(map).toHaveAttribute("data-lines", "2"));
    await waitFor(() => expect(map).toHaveAttribute("data-stops", "2"));
    expect(screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Favoris" })).toBeInTheDocument();
  });

  it("shows the same home at every sheet height: every favourite and Ajouter (one layout)", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH", "SEM:GENCHAV"], lines: [] });
    const user = userEvent.setup();
    renderMap();
    await screen.findByRole("heading", { name: "Favoris" });
    for (const keys of ["", "{ArrowDown}", "{ArrowUp}{ArrowUp}"]) {
      if (keys) {
        screen.getByRole("button", { name: /panneau/ }).focus();
        await user.keyboard(keys);
      }
      expect(screen.getByRole("heading", { name: "Favoris" })).toBeInTheDocument();
      expect(await screen.findByRole("link", { name: /^Victor Hugo/ })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /^Chavant/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Ajouter" })).toBeInTheDocument();
    }
  });

  it("without favourites, the low sheet still offers Ajouter", async () => {
    useFavorites.setState({ stops: [], lines: [] });
    const user = userEvent.setup();
    renderMap();
    screen.getByRole("button", { name: "Agrandir le panneau" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("region", { name: "Panneau d'informations" })).toHaveAttribute("data-size", "small");
    expect(screen.getByRole("button", { name: "Ajouter" })).toBeInTheDocument();
  });

  it("reports when the lines can't be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    renderMap();
    expect(screen.getByText("Chargement des lignes…")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Impossible de charger les lignes. Vérifiez la connexion.")).toBeInTheDocument());
    // No network: the pill says so, over the map.
    expect(screen.getByText("Hors ligne")).toBeInTheDocument();
  });
});

describe("map screen: lines on the map", () => {
  it("opens a sheet of switches, hides trams, and closes with Escape back on its button", async () => {
    const user = userEvent.setup();
    renderMap();
    const button = screen.getByRole("button", { name: "Sur la carte" });
    expect(button).toHaveAttribute("aria-expanded", "false");

    await user.click(button);
    const sheet = screen.getByRole("dialog", { name: "Sur la carte" });
    expect(sheet).toBeInTheDocument();
    const trams = screen.getByRole("switch", { name: "Trams" });
    expect(trams).toBeChecked();
    expect(screen.getByRole("switch", { name: "Cars Région" })).not.toBeChecked();
    expect(screen.queryByText("Votre choix est gardé sur cet appareil.")).not.toBeInTheDocument(); // removed, phone test P5

    await user.click(trams);
    expect(await screen.findByTestId("map")).toHaveAttribute("data-tram", "false");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(button).toHaveFocus();
  });

  it("describes each group with the real line names and shows mini badges", async () => {
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Sur la carte" }));
    // Fixture routes: one tram (A), one Chrono (C3).
    await waitFor(() => expect(screen.getByRole("switch", { name: "Trams" })).toHaveAccessibleDescription("A"));
    expect(screen.getByRole("switch", { name: "Chrono" })).toHaveAccessibleDescription("C3");
    expect(screen.getByRole("switch", { name: "Bus M réso" })).toHaveAccessibleDescription("Proximo, Flexo, Nature");
    expect(document.querySelectorAll(".badge-stack .line-badge").length).toBeGreaterThan(0);
    // School lines are not drawn (the API has shapes for only a few of them).
    // 5 line groups, then 8 service layers (car parks, bikes… + Citiz and Voi), then the "Route"
    // group (road traffic, webcams): every service and road layer off by default.
    expect(screen.getAllByRole("switch")).toHaveLength(15);
    expect(screen.getByRole("switch", { name: "Téléphérique" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Téléphérique" })).toHaveAccessibleDescription("Grenoble-Bastille");
    const services = within(screen.getByRole("list", { name: "Services" }));
    for (const name of ["Parkings", "Recharge électrique", "Consignes Métrovélo", "Agences Métrovélo", "Covoiturage", "Agences de mobilité", "Autopartage Citiz", "Vélos et trottinettes Voi"])
      expect(services.getByRole("switch", { name })).not.toBeChecked();
    const road = within(screen.getByRole("list", { name: "Route" }));
    for (const name of ["Trafic routier", "Webcams"]) expect(road.getByRole("switch", { name })).not.toBeChecked();
    expect(screen.queryByRole("switch", { name: "Lignes scolaires" })).toBeNull();
  });
});

describe("map screen: my location", () => {
  it("explains a refused permission", async () => {
    mockGeolocation((_ok, err) => err({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError));
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Me localiser" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Position refusée");
  });

  it("sends the position to the map", async () => {
    mockGeolocation((ok) => ok({ coords: { latitude: 45.19, longitude: 5.72 } } as GeolocationPosition));
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Me localiser" }));
    expect(await screen.findByTestId("map")).toHaveAttribute("data-position", "45.19,5.72");
  });

  it("does not ask for the position before the button is pressed", () => {
    mockGeolocation(() => {});
    renderMap();
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "À proximité" })).not.toBeInTheDocument();
  });

  it("lists the nearest stops with their distance and departures once located", async () => {
    largeHome(); // These live in the home sheet's large size
    // Next to Victor Hugo; Chavant is ~600 m away; the hidden alias is never listed.
    mockGeolocation((ok) => ok({ coords: { latitude: 45.1892, longitude: 5.7252 } } as GeolocationPosition));
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/clusters/SEM%3AGENCHAV/stoptimes": stopTimes(Date.now() / 1000) })));
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Me localiser" }));
    const section = (await screen.findByRole("heading", { name: "À proximité" })).closest("section")!;
    const cards = within(section).getAllByRole("link");
    expect(cards.map((c) => c.textContent)).toEqual([
      expect.stringMatching(/^Victor HugoGrenobleà 10 m/),
      expect.stringMatching(/^ChavantGrenobleà 6\d0 m/),
    ]);
    expect(cards[0]).toHaveAttribute("href", "/?arret=SEM%3AGENVH");
    expect(within(section).queryByText("Arrêt caché")).not.toBeInTheDocument();
    expect(await within(cards[0]).findByText("L'Étoile")).toBeInTheDocument();
    expect(await axe(section)).toHaveNoViolations();
  });

  it("keeps a nearby stop listed even with no departure coming (a line cut by a disruption)", async () => {
    largeHome(); // These live in the home sheet's large size
    mockGeolocation((ok) => ok({ coords: { latitude: 45.1892, longitude: 5.7252 } } as GeolocationPosition));
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/clusters/SEM%3AGENCHAV/stoptimes": [] })));
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Me localiser" }));
    const section = (await screen.findByRole("heading", { name: "À proximité" })).closest("section")!;
    const chavant = within(section).getByRole("link", { name: /Chavant/ });
    expect(await within(chavant).findByText("Pas de départ prévu")).toBeInTheDocument();
  });

  it("leaves out a stop served only by SNCF RE coaches (M has no times for them)", async () => {
    largeHome(); // These live in the home sheet's large size
    mockGeolocation((ok) => ok({ coords: { latitude: 45.1892, longitude: 5.7252 } } as GeolocationPosition));
    const coach = { id: "SNC:E01", gtfsId: "x", shortName: "E01", longName: "RE Chamonix / Grenoble", color: "004da3", textColor: "ffffff", mode: "BUS", type: "SNC" };
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/clusters/SEM%3AGENCHAV/routes": [coach] })));
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Me localiser" }));
    const section = (await screen.findByRole("heading", { name: "À proximité" })).closest("section")!;
    await within(section).findByRole("link", { name: /Victor Hugo/ });
    expect(within(section).getAllByRole("link")).toHaveLength(1);
  });

  it("says so when no stop is within 1 km", async () => {
    largeHome(); // These live in the home sheet's large size
    mockGeolocation((ok) => ok({ coords: { latitude: 45.76, longitude: 4.84 } } as GeolocationPosition));
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Me localiser" }));
    expect(await screen.findByText("Aucun arrêt à moins de 1 km")).toBeInTheDocument();
  });
});

describe("map screen: tapping a stop", () => {
  it("opens the stop with its live departures, then closes it", async () => {
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole("button", { name: "tap Victor Hugo" }));

    expect(screen.getByTestId("search")).toHaveTextContent("?arret=SEM%3AGENVH");
    const heading = await screen.findByRole("heading", { level: 2, name: "Victor Hugo" });
    expect(heading).toHaveFocus();
    expect(screen.getByText("Grenoble")).toBeInTheDocument();

    // Header: the stop's lines once each, grouped by mode with its icon (tram, then bus).
    const header = await screen.findByRole("list", { name: "Lignes à cet arrêt" });
    const modes = within(header).getAllByRole("listitem");
    expect(modes.map((m) => within(m).getAllByRole("img").map((i) => i.getAttribute("aria-label")).filter((l) => l !== "Perturbation"))).toEqual([
      ["Tram", "Ligne A"],
      ["Bus", "Ligne C3", "Ligne 16"],
    ]);

    // V6 rows: one per line + direction, ordered by line (tram → Chrono → bus), badges in the official shapes.
    const list = await screen.findByRole("list", { name: "Prochains départs" });
    // The lines strip comes before the departures.
    const strip = screen.getByRole("list", { name: "Lignes à cet arrêt" });
    expect(strip.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((l) => within(l).getAllByRole("img")[0].getAttribute("aria-label"))).toEqual([
      "Ligne A",
      "Ligne A",
      "Ligne C3",
      "Ligne 16",
    ]);
    await waitFor(() => expect(within(rows[3]).getAllByRole("img")[0]).toHaveStyle({ borderRadius: "6px" })); // Proximo: rounded square

    // Destination, its town, next time (4′ is read and copied as "4 min"), crowding, then the following time.
    expect(rows.map((d) => d.textContent)).toEqual([
      "AL'ÉtoileLe Pont-de-ClaixÀ l'approcheAffluence : Modéréepuis 5 min",
      "ALa PoyaFontaine1 minpuis 5 min",
      "C3Centre du graphismeÉchirolles3 minpuis 18 min",
      expect.stringMatching(/^16Les AllovesSaint-Martin-d'Hères\d\d:\d\d$/), // over an hour: clock time
    ]);
    expect(rows[1].querySelector(".stop-row-next .wait-min")).toBeInTheDocument();
    expect(within(rows[1]).getAllByRole("img", { name: "temps réel" })).toHaveLength(1); // dot on the next time only
    // Timetable only: no green dot. No caption explaining the dot.
    expect(within(rows[3]).queryByRole("img", { name: "temps réel" })).toBeNull();
    expect(screen.queryByText(/Point vert/)).toBeNull();

    // C3 is disrupted: ⚠ on its badge (header + row), and one compact line that opens M's message.
    await waitFor(() => expect(within(rows[2]).getByRole("img", { name: "Perturbation" })).toBeInTheDocument());
    expect(within(header).getAllByRole("img", { name: "Perturbation" })).toHaveLength(1);
    expect(within(rows[0]).queryByRole("img", { name: "Perturbation" })).toBeNull();
    const alerts = screen.getByRole("region", { name: "Perturbations" });
    expect(within(alerts).getAllByRole("listitem")).toHaveLength(1); // the future A event is not shown
    const summary = within(alerts).getByText("fermeture de voiries Rue Aimé Pupin, Grenoble");
    expect(within(alerts).getByText(/est déviée/)).not.toBeVisible();
    await user.click(summary);
    expect(within(alerts).getByText(/est déviée/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Fermer l'arrêt" }));
    expect(screen.getByTestId("search")).toHaveTextContent("");
    expect(screen.getByRole("heading", { name: "Favoris" })).toBeInTheDocument();
  });

  it("puts the ★ lines first, and keeps every departure on the low sheet (one layout)", async () => {
    useFavorites.setState({ stops: [], lines: ["SEM:C3"] });
    const user = userEvent.setup();
    renderMap("/?arret=SEM%3AGENVH");
    const list = await screen.findByRole("list", { name: "Prochains départs" });
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(4));
    expect(within(within(list).getAllByRole("listitem")[0]).getAllByRole("img")[0]).toHaveAccessibleName("Ligne C3");
    screen.getByRole("button", { name: "Agrandir le panneau" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("region", { name: "Panneau d'informations" })).toHaveAttribute("data-size", "small");
    expect(within(screen.getByRole("list", { name: "Prochains départs" })).getAllByRole("listitem")).toHaveLength(4);
  });

  it("the star adds the stop to the favourites and removes it again", async () => {
    const user = userEvent.setup();
    renderMap("/?arret=SEM%3AGENVH");
    const star = await screen.findByRole("button", { name: "Favori" });
    expect(star).toHaveAttribute("aria-pressed", "false");
    await user.click(star);
    expect(star).toHaveAttribute("aria-pressed", "true");
    expect(useFavorites.getState().stops).toEqual(["SEM:GENVH"]);
    await user.click(star);
    expect(useFavorites.getState().stops).toEqual([]);
  });

  it("offers to retry when departures can't be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/clusters/SEM%3AGENVH/stoptimes": { error: "Missing origin header" } })));
    renderMap("/?arret=SEM%3AGENVH");
    expect(await screen.findByRole("alert", undefined, { timeout: 4000 })).toHaveTextContent("Impossible de charger les départs de cet arrêt.");
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });

  it("a stop whose first load failed keeps the same alert through polls, announces a new failure after Réessayer, clears on success", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const ok = apiFetch();
      let failing = true;
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) =>
          failing && String(input).includes("/stoptimes") ? Promise.resolve(new Response("{}", { status: 500 })) : ok(input)
        )
      );
      renderMap("/?arret=SEM%3AGENVH");
      const first = await screen.findByRole("alert", undefined, { timeout: 4000 });
      expect(first).toHaveTextContent("Impossible de charger les départs de cet arrêt.");
      await vi.advanceTimersByTimeAsync(31_000);
      await vi.advanceTimersByTimeAsync(31_000);
      // Two failed polls later: the very same element (no unmount, so no new announcement).
      expect(screen.getByRole("alert")).toBe(first);
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await user.click(screen.getByRole("button", { name: "Réessayer" }));
      const second = await screen.findByRole("alert", undefined, { timeout: 4000 });
      expect(second).not.toBe(first);
      failing = false;
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the stop when the empty map is tapped", async () => {
    const user = userEvent.setup();
    renderMap("/?arret=SEM%3AGENVH");
    await screen.findByRole("heading", { level: 2, name: "Victor Hugo" });
    await user.click(screen.getByRole("button", { name: "tap empty map" }));
    expect(screen.getByRole("heading", { name: "Favoris" })).toBeInTheDocument();
  });

  it("opens directly from a link with ?arret=", async () => {
    renderMap("/?arret=SEM%3AGENVH");
    expect(await screen.findByRole("heading", { level: 2, name: "Victor Hugo" })).toBeInTheDocument();
    expect(screen.getByTestId("map")).toHaveAttribute("data-selected", "SEM:GENVH");
  });
});

describe("map screen: accessibility", () => {
  it("has no violations on the home sheet", async () => {
    const { container } = renderMap();
    await screen.findByTestId("map");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("has no violations with a stop open", async () => {
    const { container } = renderMap("/?arret=SEM%3AGENVH");
    await screen.findByRole("list", { name: "Prochains départs" });
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("map screen: a link to a stop M no longer lists", () => {
  const GONE = "/?arret=TPV%3AS0000000";
  /** As for a removed code: not in M's list, and no departures (M answers 204). */
  const removed = (more: Record<string, unknown> = {}) =>
    apiFetch({ "/clusters/TPV%3AS0000000/routes": [], "/clusters/TPV%3AS0000000/stoptimes": [], ...more });
  const title = () => screen.getByRole("heading", { level: 2 });
  const star = () => screen.queryByRole("button", { name: "Favori" });
  const WHY = "M ne liste plus cet arrêt (renommé ou supprimé).";
  const NONE = "Aucun départ prévu pour le moment.";

  it("says so instead of « no departures », with no ☆", async () => {
    vi.stubGlobal("fetch", vi.fn(removed()));
    const { container } = renderMap(GONE);
    expect(await screen.findByText(WHY)).toBeInTheDocument();
    expect(title()).toHaveTextContent("Arrêt introuvable");
    expect(screen.queryByText(NONE)).toBeNull();
    expect(star()).toBeNull();
    expect(screen.getByRole("button", { name: "Fermer l'arrêt" })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("keeps the ☆ of a favourite, so it can be removed and put back", async () => {
    useFavorites.setState({ stops: ["TPV:S0000000"] });
    vi.stubGlobal("fetch", vi.fn(removed()));
    const user = userEvent.setup();
    const { container } = renderMap(GONE);
    await screen.findByText(WHY);
    expect(star()).toHaveAttribute("aria-pressed", "true");
    expect(await axe(container)).toHaveNoViolations();
    await user.click(star()!);
    expect(useFavorites.getState().stops).toEqual([]);
    expect(star()).toHaveAttribute("aria-pressed", "false");
    expect(star()).toHaveFocus();
    await user.click(star()!);
    expect(useFavorites.getState().stops).toEqual(["TPV:S0000000"]);
  });

  it.each(["/points/json?types=clusters", "/stoptimes"])("shows neither text while %s is still to answer", async (slow) => {
    const ok = removed();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetched = vi.fn((input: RequestInfo | URL) => (String(input).includes(slow) ? gate.then(() => ok(input)) : ok(input)));
    vi.stubGlobal("fetch", fetched);
    renderMap(GONE);
    // Everything else has answered.
    await waitFor(() => expect(fetched.mock.calls.some(([u]) => String(u).includes(slow))).toBe(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(title()).toHaveTextContent("…");
    expect(screen.getByText("Chargement des départs…")).toBeInTheDocument();
    expect(screen.queryByText(WHY)).toBeNull();
    expect(screen.queryByText(NONE)).toBeNull();
    await act(async () => release());
    expect(await screen.findByText(WHY)).toBeInTheDocument();
  });

  it("a code missing from the list but with departures shows them as before (a brand new stop)", async () => {
    vi.stubGlobal("fetch", vi.fn(removed({ "/clusters/TPV%3AS0000000/stoptimes": stopTimes(Date.now() / 1000) })));
    renderMap(GONE);
    await screen.findByRole("list", { name: "Prochains départs" });
    await waitFor(() => expect(screen.getByTestId("map")).toHaveAttribute("data-stops", "2"));
    expect(title()).toHaveTextContent("…");
    expect(screen.queryByText(WHY)).toBeNull();
    expect(star()).not.toBeNull();
  });

  it.each([
    ["a passage already gone", { realtimeDeparture: -600 }],
    ["a cancelled passage", { cancelled: true }],
  ])("a brand new stop whose answer holds only %s is not « introuvable »", async (_, change) => {
    const [first] = stopTimes(Date.now() / 1000);
    const only = [{ ...first, times: [{ ...first.times[0], ...change }] }];
    vi.stubGlobal("fetch", vi.fn(removed({ "/clusters/TPV%3AS0000000/stoptimes": only })));
    renderMap(GONE);
    expect(await screen.findByText(NONE)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("map")).toHaveAttribute("data-stops", "2"));
    expect(screen.queryByText(WHY)).toBeNull();
    expect(title()).toHaveTextContent("…");
    expect(star()).not.toBeNull();
  });

  it.each([
    ["M's error", () => Promise.resolve(new Response("{}", { status: 500 }))],
    ["no network", () => Promise.reject(new TypeError("offline"))],
  ])("departures failed (%s): the error, never « introuvable »", async (_, fail) => {
    const ok = removed();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => (/stoptimes|ficheHoraires|\/routes$/.test(String(input)) && String(input).includes("TPV") ? fail() : ok(input)))
    );
    renderMap(GONE);
    expect(await screen.findByRole("alert", undefined, { timeout: 4000 })).toHaveTextContent("Impossible de charger les départs de cet arrêt.");
    expect(title()).toHaveTextContent("…");
    expect(screen.queryByText(WHY)).toBeNull();
  });

  it("no network, saved times with nothing in them: not « introuvable »", async () => {
    // Its one line has a saved day, but no passage at this code.
    const ok = removed({ "/clusters/TPV%3AS0000000/routes": [ROUTES[2]] });
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => (String(input).includes("/stoptimes") ? Promise.reject(new TypeError("offline")) : ok(input)))
    );
    renderMap(GONE);
    expect(await screen.findByText(NONE, undefined, { timeout: 4000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("map")).toHaveAttribute("data-stops", "2"));
    expect(screen.queryByText(WHY)).toBeNull();
  });

  it("an old code still in the list, hidden, keeps its name and its « no departures »", async () => {
    const alias = { type: "clusters", code: "SE2:VH", id: "SE2:VH", city: "Grenoble", name: "Victor Hugo", visible: false };
    const list = { features: [{ properties: alias, geometry: { coordinates: [5.7252, 45.1891] } }] };
    const ok = apiFetch({ "/clusters/SE2%3AVH/routes": [], "/clusters/SE2%3AVH/stoptimes": [] });
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes("types=clusters") ? Promise.resolve(Response.json(list)) : ok(input)
      )
    );
    renderMap("/?arret=SE2%3AVH");
    expect(await screen.findByText(NONE)).toBeInTheDocument();
    expect(title()).toHaveTextContent("Victor Hugo");
    expect(screen.queryByText(WHY)).toBeNull();
    expect(star()).not.toBeNull();
  });
});

describe("map screen: favourites", () => {
  it("shows only the Ajouter tile when there are none, and it leads to the search field", async () => {
    const user = userEvent.setup();
    renderMap();
    const add = screen.getByRole("button", { name: "Ajouter" });
    await user.click(add);
    expect(screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" })).toHaveFocus();
  });

  it("shows a favourite stop as a card with its town and next 2 departures, linking to the stop", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH"] });
    renderMap();
    const tile = await screen.findByRole("link", { name: /Victor Hugo/ });
    expect(tile).toHaveAttribute("href", "/?arret=SEM%3AGENVH");
    await waitFor(() => expect(tile.querySelectorAll(".tile-row").length).toBe(2));
    expect(tile).toHaveTextContent("L'Étoile");
    expect(tile).toHaveTextContent("La Poya");
    expect(tile).toHaveAccessibleName(/Victor Hugo.*Grenoble.*Ligne A.*L'Étoile.*temps réel.*À l'approche/);
  });

  it("a favourite card keeps M's error through the polls, no skeleton rows in between", { timeout: 30_000 }, async () => {
    useFavorites.setState({ stops: ["SEM:GENVH"] });
    const ok = apiFetch();
    let tries = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (!String(input).includes("/stoptimes")) return ok(input);
        tries++;
        return new Promise((resolve) => setTimeout(() => resolve(new Response("{}", { status: 500 })), 2000));
      })
    );
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 19, 11), toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"], shouldAdvanceTime: true });
    try {
      renderMap();
      await waitFor(() => expect(document.querySelector("a.tile")).not.toBeNull(), { timeout: 8000 });
      const tile = document.querySelector("a.tile") as HTMLElement;
      await waitFor(() => expect(tile).toHaveTextContent("Impossible de charger les départs de cet arrêt"), { timeout: 8000 });
      const first = tries;
      for (let i = 0; i < 70; i++) {
        await vi.advanceTimersByTimeAsync(1000);
        expect(tile.querySelector(".skeleton-tile-row")).toBeNull();
        expect(tile).toHaveTextContent("Impossible de charger les départs de cet arrêt");
      }
      expect(tries).toBeGreaterThan(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a favourite stop M no longer lists says so and can be removed (M4)", async () => {
    useFavorites.setState({ stops: ["SEM:GONE"] });
    const user = userEvent.setup();
    renderMap();
    expect(await screen.findByText("Arrêt introuvable")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Arrêt introuvable/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Retirer des favoris" }));
    expect(screen.queryByText("Arrêt introuvable")).toBeNull();
    expect(useFavorites.getState().stops).toEqual([]);
  });

  it("shows the ★ lines as logos under the favourite stops, opening the line (Q3a); none = no section", async () => {
    largeHome(); // These live in the home sheet's large size
    const { unmount } = renderMap();
    await screen.findByRole("heading", { name: "Favoris" });
    expect(screen.queryByRole("heading", { name: "Mes lignes" })).toBeNull();
    unmount();
    useFavorites.setState({ lines: ["SEM:C3", "SEM:A"] });
    renderMap();
    const section = (await screen.findByRole("heading", { name: "Mes lignes" })).closest("section")!;
    const links = await within(section).findAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["A", "C3"]); // the Horaires order
    expect(links[0]).toHaveAttribute("href", "/?ligne=SEM%3AA");
    expect(links[0]).toHaveAccessibleName("Ligne A");
  });

  // Edit mode.
  it("shows Modifier from 1 favourite, none without", async () => {
    const { unmount } = renderMap();
    await screen.findByRole("heading", { name: "Favoris" });
    expect(screen.queryByRole("button", { name: "Modifier les favoris" })).toBeNull();
    unmount();
    useFavorites.setState({ stops: ["SEM:GENVH"] });
    renderMap();
    expect(await screen.findByRole("button", { name: "Modifier les favoris" })).toBeInTheDocument();
  });

  it("edit mode: ↓ on ≡ moves a stop and says where, − removes at once, Terminé goes back", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH", "SEM:GENCHAV"], lines: ["SEM:A"] });
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole("button", { name: "Modifier les favoris" }));
    // Only the list: no search field, no cards, no ★ lines.
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Mes lignes" })).toBeNull();
    const ok = screen.getByRole("button", { name: "Terminé" });
    expect(ok).toHaveFocus(); // the same button: focus stays

    const grip = await screen.findByRole("button", { name: "Déplacer Victor Hugo" });
    expect(grip).toHaveAccessibleDescription("Flèches haut et bas pour déplacer");
    grip.focus();
    await user.keyboard("{ArrowDown}");
    expect(useFavorites.getState().stops).toEqual(["SEM:GENCHAV", "SEM:GENVH"]);
    expect(screen.getByRole("button", { name: "Déplacer Victor Hugo" })).toHaveFocus();
    expect(screen.getByText("Victor Hugo : 2 sur 2")).toBeInTheDocument();
    await user.keyboard("{ArrowDown}"); // already last: nothing
    expect(useFavorites.getState().stops).toEqual(["SEM:GENCHAV", "SEM:GENVH"]);

    await user.click(screen.getByRole("button", { name: "Retirer Chavant" }));
    expect(useFavorites.getState().stops).toEqual(["SEM:GENVH"]);
    expect(screen.getByRole("button", { name: "Retirer Victor Hugo" })).toHaveFocus();
    expect(screen.getByText("Chavant retiré des favoris")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Terminé" }));
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Modifier les favoris" })).toHaveFocus();
  });

  it("edit mode: Escape goes back; removing the last favourite ends it on Ajouter", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH"] });
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole("button", { name: "Modifier les favoris" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Modifier les favoris" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Modifier les favoris" }));
    await user.click(await screen.findByRole("button", { name: "Retirer Victor Hugo" }));
    expect(useFavorites.getState().stops).toEqual([]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Ajouter" })).toHaveFocus());
    expect(screen.queryByRole("button", { name: "Modifier les favoris" })).toBeNull();
  });

  it("edit mode has no accessibility violations", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH", "SEM:GENCHAV"] });
    const user = userEvent.setup();
    const { container } = renderMap();
    await user.click(await screen.findByRole("button", { name: "Modifier les favoris" }));
    await screen.findByRole("button", { name: "Déplacer Chavant" });
    expect(await axe(container)).toHaveNoViolations();
  });

  // Position known → walk + when to leave.
  it("once located, a favourite shows the walk and only the departures you can still catch", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH"] });
    renderMap();
    const tile = await screen.findByRole("link", { name: /Victor Hugo/ });
    await waitFor(() => expect(tile.querySelectorAll(".tile-row").length).toBe(2));
    expect(tile).toHaveTextContent("À l'approche"); // no position: as before
    expect(tile).not.toHaveTextContent("à pied");
    // Standing at the stop: a 1 min walk + 1 min margin. The A in 20 s is gone; C3 in 3 min 20
    // → leave in 1 min; A in 5 min 30 → leave in 3 min.
    act(() => usePosition.setState({ position: { lat: 45.1891, lon: 5.7252 } }));
    await waitFor(() => expect(tile).toHaveTextContent("1 min à pied"));
    expect(tile).not.toHaveTextContent("À l'approche");
    const rows = [...tile.querySelectorAll(".tile-row")].map((r) => r.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/Centre du graphisme.*Partez dans 1 min/);
    expect(rows[1]).toMatch(/L'Étoile.*Partez dans 3 min/);
  });

  it("warns on home when a favourite stop's line is disrupted, and opens that stop", async () => {
    largeHome(); // These live in the home sheet's large size
    useFavorites.setState({ stops: ["SEM:GENVH"] });
    renderMap();
    const banner = await screen.findByRole("link", { name: /fermeture de voiries/ });
    expect(banner).toHaveAccessibleName(/^fermeture de voiries Rue Aimé Pupin, Grenoble\s*Victor Hugo\s*Ligne C3$/);
    expect(banner).toHaveAttribute("href", "/?arret=SEM%3AGENVH");
  });
});

describe("map screen: search", () => {
  const field = () => screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" });

  it("the keyboard's search key hides the keyboard and keeps the text and results (K)", async () => {
    const user = userEvent.setup();
    renderMap();
    await screen.findByTestId("map");
    await user.type(field(), "vict");
    await screen.findByRole("region", { name: "Arrêts" });
    await user.keyboard("{Enter}");
    expect(field()).not.toHaveFocus();
    expect(field()).toHaveValue("vict");
    expect(screen.getByRole("region", { name: "Arrêts" })).toBeInTheDocument();
  });

  it("finds a stop while typing, ignoring accents, and opens it", async () => {
    const user = userEvent.setup();
    renderMap();
    await screen.findByTestId("map");
    await user.type(field(), "VÏCT");
    const stops = await screen.findByRole("region", { name: "Arrêts" });
    const result = within(stops).getByRole("link", { name: /Victor Hugo/ });
    expect(result).toHaveAttribute("href", "/?arret=SEM%3AGENVH");
    expect(result.querySelector("mark")).toHaveTextContent("Vict");
    expect(screen.getAllByRole("status").some((el) => el.textContent === "Résultats : 1")).toBe(true);
    expect(screen.queryByRole("heading", { name: "Favoris" })).toBeNull();
    await user.click(result);
    expect(await screen.findByRole("heading", { level: 2, name: "Victor Hugo" })).toBeInTheDocument();
  });

  it("finds a line by its number and opens the line screen, the line alone on the map", async () => {
    const user = userEvent.setup();
    renderMap();
    await screen.findByTestId("map");
    await user.type(field(), "c3");
    const lines = await screen.findByRole("region", { name: "Lignes" });
    await user.click(within(lines).getByRole("link", { name: /Ligne C3/ }));
    expect(screen.getByTestId("search")).toHaveTextContent("?ligne=SEM%3AC3");
    expect(await screen.findByRole("heading", { level: 2, name: "Chrono C3" })).toHaveFocus();
    expect(screen.getByTestId("map")).toHaveAttribute("data-line", "SEM:C3");
    // Opened from a search: you came for the times, the sheet opens full.
    expect(screen.getByRole("region", { name: "Panneau d'informations" })).toHaveAttribute("data-snap", "2");
    expect(await screen.findByText("3 arrêts")).toBeInTheDocument();
    // Direction toggle named after the last stops; rail with the next 2 timetable times per stop.
    const swap = screen.getByRole("button", { name: "Direction Chavant. Passer en direction Centre du graphisme" });
    const rail = screen.getByRole("list", { name: "Arrêts de la ligne" });
    const stops = within(rail).getAllByRole("button");
    expect(stops.map((s) => s.textContent)).toEqual([
      "Centre du graphisme5 minpuis 15 min",
      "Victor Hugo7 minpuis 17 min",
      "Chavant1 minpuis 19 min", // the trip that skips Chavant ("|") is not counted
    ]);
    expect(within(rail).queryByRole("img", { name: "temps réel" })).toBeNull(); // timetable only
    // C3 is disrupted: its message is on the line screen too.
    expect(await screen.findByRole("region", { name: "Perturbations" })).toBeInTheDocument();
    await user.click(swap);
    expect(screen.getByTestId("search")).toHaveTextContent("sens=1");
    const swapped = screen.getByRole("list", { name: "Arrêts de la ligne" });
    expect(within(swapped).getAllByRole("button")[0]).toHaveTextContent(/^Chavant/);
    // A stop tapped on the rail stays on the line and becomes its highlighted stop (R1).
    await user.click(within(swapped).getByRole("button", { name: /^Victor Hugo/ }));
    expect(screen.getByTestId("search")).toHaveTextContent(/ligne=SEM%3AC3.*sens=1.*arret=SEM%3AGENVH|ligne=SEM%3AC3.*arret=SEM%3AGENVH/);
    expect(within(swapped).getByRole("button", { current: "location" })).toHaveTextContent(/^Victor Hugo/);
    expect(screen.getByRole("heading", { level: 2, name: "Chrono C3" })).toBeInTheDocument();
  });

  it("opens a line from a stop row, on that row's direction, with the stop live and highlighted", async () => {
    const user = userEvent.setup();
    renderMap("/?arret=SEM%3AGENVH");
    const list = await screen.findByRole("list", { name: "Prochains départs" });
    await user.click(within(list).getByRole("link", { name: /Ligne C3/ }));
    expect(screen.getByTestId("search")).toHaveTextContent("?ligne=SEM%3AC3&arret=SEM%3AGENVH&vers=Centre+du+graphisme");
    expect(await screen.findByRole("button", { name: /^Direction Centre du graphisme\./ })).toBeInTheDocument();
    const snapBefore = screen.getByRole("region", { name: "Panneau d'informations" }).getAttribute("data-snap")!;
    const here = await screen.findByRole("button", { current: "location" });
    expect(here).toHaveTextContent(/^Victor Hugo/);
    // Real time at this stop (C3 to Centre du graphisme leaves in 3 min live, then 18).
    await waitFor(() => expect(within(here).getByRole("img", { name: "temps réel" })).toBeInTheDocument());
    expect(here).toHaveTextContent("Victor Hugo3 minpuis 18 min");
    // "Fiche horaire" opens in the same sheet, its pill "Arrêts" switches back; ‹ leaves the line.
    await user.click(screen.getByRole("button", { name: "Fiche horaire" }));
    expect(screen.getByTestId("search")).toHaveTextContent("fiche=1&sens=1");
    expect(await screen.findByRole("heading", { level: 2, name: "Chrono C3" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Fiche horaire" })).toBeNull(); // the pill now says "Arrêts"
    // The fiche is a long table: the sheet opens full; back on the line, it returns to the height
    // it had before (one shared height).
    const sheet = screen.getByRole("region", { name: "Panneau d'informations" });
    expect(sheet).toHaveAttribute("data-snap", "2");
    expect(snapBefore).not.toBe("2");
    await user.click(screen.getByRole("button", { name: "Arrêts" }));
    expect(await screen.findByRole("button", { name: "Fiche horaire" })).toBeInTheDocument();
    expect(sheet).toHaveAttribute("data-snap", snapBefore);
    // ‹ again: back to the stop, which now shows ‹ too (opened from somewhere, not the map).
    await user.click(screen.getByRole("button", { name: "Retour" }));
    expect(screen.getByTestId("search")).toHaveTextContent("?arret=SEM%3AGENVH");
    expect(await screen.findByRole("heading", { level: 2, name: "Victor Hugo" })).toBeInTheDocument();
  });

  it("a stop opened from a line's stops shows only that line, with a way to see all", async () => {
    const user = userEvent.setup();
    renderMap("/?arret=SEM%3AGENVH&seule=SEM%3AC3");
    const list = await screen.findByRole("list", { name: "Prochains départs" });
    const names = within(list).getAllByRole("link").map((l) => l.getAttribute("aria-label") ?? l.textContent);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((n) => /C3/.test(n ?? ""))).toBe(true);
    await user.click(screen.getByRole("button", { name: "Voir toutes les lignes" }));
    expect(screen.getByTestId("search")).toHaveTextContent("?arret=SEM%3AGENVH");
    const all = await screen.findByRole("list", { name: "Prochains départs" });
    await waitFor(() => expect(within(all).getAllByRole("link").length).toBeGreaterThan(names.length));
    expect(screen.queryByRole("button", { name: "Voir toutes les lignes" })).toBeNull();
  });

  it("says when nothing matches", async () => {
    const user = userEvent.setup();
    renderMap();
    await screen.findByTestId("map");
    await user.type(field(), "zzz");
    await waitFor(() => expect(screen.getAllByText("Aucun résultat pour « zzz »").length).toBeGreaterThan(0));
  });

  it("the ✕ empties the field; Escape also leaves search and brings back the favourites", async () => {
    const user = userEvent.setup();
    renderMap();
    await screen.findByTestId("map");
    await user.type(field(), "vict");
    await user.click(screen.getByRole("button", { name: "Effacer" }));
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Favoris" })).toBeInTheDocument();
    await user.type(field(), "vict{Escape}");
    expect(field()).toHaveValue("");
    expect(field()).not.toHaveFocus();
    expect(screen.getByRole("heading", { name: "Favoris" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Annuler" })).toBeNull(); // the ✕ is enough
  });

  it("has no accessibility violations with results shown", async () => {
    const user = userEvent.setup();
    const { container } = renderMap();
    await screen.findByTestId("map");
    await user.type(field(), "c");
    await screen.findByRole("region", { name: "Lignes" });
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("line screen: nothing left tonight", () => {
  it("shows one – per stop with no divider, and says when service starts again", async () => {
    // Every trip already gone; the next one (asked separately, nbTrips=1) leaves later.
    const gone = timetable(Date.now());
    for (const dir of Object.values(gone) as TimetableDirection[])
      for (const a of dir.arrets) a.trips = a.trips.map((x) => (typeof x === "number" ? x - 4000 : x));
    const later = timetable(Date.now() + 5 * 3_600_000);
    const base = apiFetch({ "/ficheHoraires/json": gone });
    const stub = apiFetch({ "/ficheHoraires/json": later });
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => (String(input).includes("nbTrips=1") ? stub(input) : base(input))));
    renderMap("/?ligne=SEM%3AC3");
    const message = await screen.findByText(/Service terminé pour ce soir|Pas de passage pour le moment/);
    await waitFor(() => expect(message.closest(".line-ended")).toHaveTextContent(/(Reprise|Prochain passage) (demain )?à \d\d:\d\d/));
    const rail = screen.getByRole("list", { name: "Arrêts de la ligne" });
    for (const stop of within(rail).getAllByRole("button")) {
      // One "–" where the 2nd time would be, nothing in the 1st column, no divider.
      expect(stop.querySelector(".rail-next")).toBeEmptyDOMElement();
      expect(stop.querySelector(".rail-then")).toHaveTextContent(/^–$/);
      expect(stop.querySelector(".rail-then")).not.toHaveAttribute("data-divider");
    }
  });
});

describe("stops M lists once per network", () => {
  it("search results show each stop's lines", async () => {
    const user = userEvent.setup();
    renderMap();
    await user.type(screen.getByRole("searchbox", { name: "Chercher un arrêt, une ligne" }), "victor");
    const result = await screen.findByRole("link", { name: /Victor Hugo/ });
    await waitFor(() => expect(result).toHaveAccessibleName(/lignes A, C3, 16/));
  });

  it("a tap on several stops asks which one, with each one's lines", async () => {
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole("button", { name: "tap two stops" }));
    const dialog = await screen.findByRole("dialog", { name: "Quel arrêt ?" });
    expect(within(dialog).getByRole("button", { name: /Victor Hugo/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /Chavant/ }));
    expect(screen.getByTestId("search")).toHaveTextContent("?arret=SEM%3AGENCHAV");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); // after its closing slide
  });
});

describe("stop: no network at all", () => {
  it("shows the planned times from its lines' saved days, never as live", async () => {
    // Midday: the saved days must hold departures still to come, whatever the real hour.
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 19, 11), toFake: ["Date"] });
    try {
      const ok = apiFetch();
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => (String(input).includes("/stoptimes") ? Promise.reject(new TypeError("offline")) : ok(input)))
      );
      renderMap("/?arret=SEM%3AGENVH");
      const list = await screen.findByRole("list", { name: "Prochains départs" }, { timeout: 4000 });
      expect(within(list).getAllByRole("listitem").length).toBeGreaterThan(0);
      expect(within(list).queryAllByRole("img", { name: "temps réel" })).toHaveLength(0);
      expect(screen.queryByText("Impossible de charger les départs de cet arrêt.")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("planned times stay through each new live try", () => {
  const MIDDAY = Date.UTC(2026, 10, 19, 11);
  type Answer = "offline" | "m-error" | "ok";
  // The app's real try is two attempts (retry 1, as in lib/queryClient): the tests below use it.
  const LIST = 'ul[aria-label="Prochains départs"]';
  const view = () =>
    document.querySelector(".error-text")
      ? "error"
      : document.querySelector(".skeleton-departures")
        ? "skeleton"
        : document.querySelectorAll(`${LIST} li`).length
          ? "rows"
          : "none";
  const live = () => document.querySelectorAll(`${LIST} .live-dot`).length;
  const stub = (next: () => Answer, latency = 2000, plannedDown = () => false) => {
    const ok = apiFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/clusters/") && url.endsWith("/routes") && plannedDown()) return Promise.reject(new TypeError("offline"));
        if (!url.includes("/stoptimes")) return ok(input);
        const answer = next();
        if (answer === "ok") return ok(input);
        // A try takes a while to fail, as on a bad connection: the window where a skeleton could show.
        return new Promise((resolve, reject) =>
          setTimeout(() => (answer === "offline" ? reject(new TypeError("offline")) : resolve(new Response("{}", { status: 500 }))), latency)
        );
      })
    );
  };
  const clock = () =>
    vi.useFakeTimers({ now: MIDDAY, toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"], shouldAdvanceTime: true });
  // Advance second by second, giving every view seen.
  const watch = async (seconds: number, seen: string[] = []) => {
    for (let i = 0; i < seconds; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      const v = view();
      if (seen[seen.length - 1] !== v) seen.push(v);
    }
    return seen;
  };
  // A try slower than the 10 s clock tick, so a re-render always lands between its two attempts.
  const SLOW = 9500;
  const planned = async (slow = false) => {
    renderMap("/?arret=SEM%3AGENVH", 1); // the app's own default: one retry per try
    if (slow) await vi.advanceTimersByTimeAsync(2 * SLOW + 3000);
    await waitFor(() => expect(view()).toBe("rows"), { timeout: 12_000 });
  };

  it("stop: rows never turn into a skeleton during failed polls, then live data takes over", { timeout: 30_000 }, async () => {
    clock();
    try {
      let answer: Answer = "offline";
      stub(() => answer);
      await planned();
      expect(await watch(70)).toEqual(["rows"]);
      expect(live()).toBe(0);
      answer = "ok";
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(() => expect(live()).toBeGreaterThan(0));
    } finally {
      vi.useRealTimers();
    }
  });

  it("stop: offline then M answering 500 goes straight from rows to the error, no skeleton, same alert through the polls, then offline brings rows back, then live", { timeout: 40_000 }, async () => {
    clock();
    try {
      let answer: Answer = "offline";
      stub(() => answer, SLOW);
      await planned(true);
      answer = "m-error";
      const seen = await watch(60);
      expect(seen).toEqual(["rows", "error"]);
      const alert = document.querySelector(".error-text");
      expect(await watch(70)).toEqual(["error"]);
      expect(document.querySelector(".error-text")).toBe(alert);
      answer = "offline";
      expect(await watch(80)).toEqual(["error", "rows"]);
      answer = "ok";
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(() => expect(live()).toBeGreaterThan(0));
    } finally {
      vi.useRealTimers();
    }
  });

  it("stop: a try that gets 500 first and then no network counts as no network: rows never drop", { timeout: 40_000 }, async () => {
    clock();
    try {
      let answer: Answer = "offline";
      let calls = 0;
      stub(() => (answer === "offline" ? "offline" : calls++ % 2 === 0 ? "m-error" : "offline"), SLOW);
      await planned(true);
      answer = "m-error";
      expect(await watch(120)).toEqual(["rows"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stop: planned times whose own refresh fails stay on screen without an error", { timeout: 40_000 }, async () => {
    clock();
    try {
      let down = false;
      stub(() => "offline", 2000, () => down);
      await planned();
      down = true;
      expect(await watch(150)).toEqual(["rows"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("home card: rows stay through failed polls", { timeout: 30_000 }, async () => {
    clock();
    try {
      useFavorites.setState({ stops: ["SEM:GENVH"] });
      stub(() => "offline");
      renderMap("/", 1);
      const rowCount = () => document.querySelectorAll(".tile .tile-row").length;
      await waitFor(() => expect(rowCount()).toBeGreaterThan(0), { timeout: 12_000 });
      const count = rowCount();
      for (let i = 0; i < 70; i++) {
        await vi.advanceTimersByTimeAsync(1000);
        expect(rowCount()).toBe(count);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("stop: real time that stopped updating", () => {
  it("after 2 min without a successful refresh: no live dot, says since when, Réessayer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const ok = apiFetch();
      let offline = false;
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => (offline && String(input).includes("/stoptimes") ? Promise.reject(new TypeError("offline")) : ok(input)))
      );
      renderMap("/?arret=SEM%3AGENVH");
      const list = await screen.findByRole("list", { name: "Prochains départs" });
      expect(within(list).getAllByRole("img", { name: "temps réel" }).length).toBeGreaterThan(0);
      offline = true; // a tunnel: every refresh fails from now on
      await vi.advanceTimersByTimeAsync(150_000);
      expect(await screen.findByText("Pas de mise à jour depuis 2 min")).toBeInTheDocument();
      expect(screen.getByText("Pas de mise à jour depuis 2 min").closest(".offline-note")?.querySelector("svg")).toBeInTheDocument();
      expect(within(screen.getByRole("list", { name: "Prochains départs" })).queryAllByRole("img", { name: "temps réel" })).toHaveLength(0);
      offline = false;
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: "Réessayer" }));
      await waitFor(() => expect(screen.queryByText(/Pas de mise à jour/)).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });
});


describe("map screen: services", () => {
  it("draws nothing until a layer is switched on, then its pins with live free places", async () => {
    const user = userEvent.setup();
    renderMap();
    const map = await screen.findByTestId("map");
    expect(map).toHaveAttribute("data-pois", "");
    await user.click(screen.getByRole("button", { name: "Sur la carte" }));
    await user.click(screen.getByRole("switch", { name: "Parkings" }));
    // Hoche has a fresh count; Allevard none; Chavant's is two hours old.
    await waitFor(() =>
      expect(map).toHaveAttribute("data-pois", "parking:38006-P-001= parking:38185-P-003=389 parking:38185-P-009=")
    );
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes("types=irve"))).toBe(false); // 1.4 MB: only when on
  });

  it("opens a car park's card from its pin: live free places, prices, height, address", async () => {
    const user = userEvent.setup();
    useMapPrefs.setState({ pois: { ...POI_DEFAULTS, parking: true } });
    const { container } = renderMap();
    await user.click(await screen.findByRole("button", { name: "tap Hoche car park" }));
    expect(screen.getByTestId("search")).toHaveTextContent("?lieu=parking%3A38185-P-003");
    expect(await screen.findByRole("heading", { level: 2, name: "Hoche - Centre" })).toHaveFocus();
    expect(screen.getByText("Grenoble · Parking")).toBeInTheDocument();
    expect(await screen.findByText("389")).toBeInTheDocument();
    expect(screen.getByText("places libres")).toBeInTheDocument();
    expect(screen.getByText(/^sur 660 à \d\d:\d\d$/)).toBeInTheDocument();
    expect(screen.getByText("2,00 €")).toBeInTheDocument();
    expect(screen.getByText("21,80 €")).toBeInTheDocument();
    expect(screen.getByText("1,90 m")).toBeInTheDocument();
    expect(screen.getByText("Rue François Raoult, 38000 Grenoble")).toBeInTheDocument();
    expect(screen.getByTestId("map")).toHaveAttribute("data-poi", "parking:38185-P-003");
    expect(await axe(container)).toHaveNoViolations();

    // Same header buttons as a stop: "Y aller" (arrow) then ✕.
    expect(screen.getByRole("button", { name: "Y aller" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Fermer l'arrêt" }));
    expect(screen.getByTestId("search")).toHaveTextContent(/^$/);
  });

  it("shows a car park without a live count by its total, a free one as free; Y aller opens Itinéraire", async () => {
    renderMap("/?lieu=parking:38006-P-001");
    expect(await screen.findByRole("heading", { level: 2, name: "Allevard Place de Verdun" })).toBeInTheDocument();
    expect(screen.getByText("12 places")).toBeInTheDocument();
    expect(screen.getByText("Gratuit")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Y aller" }));
    expect(useTrip.getState().to).toMatchObject({ kind: "place", id: "parking:38006-P-001", name: "Allevard Place de Verdun" });
  });

  it("shows an EV station's plugs and power, and an agency's hours with today marked", async () => {
    const { unmount } = renderMap("/?lieu=ev:FREBNPBEPXE");
    expect(await screen.findByText("2 points de charge · jusqu'à 22 kW")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Prises" })).toHaveTextContent("Type 2Prise E/F");
    expect(screen.queryByText(/bornes sont libres/)).toBeNull(); // no filler text
    unmount();

    const { container } = renderMap("/?lieu=agency:AL");
    expect(await screen.findByRole("heading", { level: 2, name: "Agence de Mobilité Centre-Ville" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Dimanche Fermée" })).toBeInTheDocument();
    expect(container.querySelectorAll('tr[aria-current="date"]')).toHaveLength(1);
    expect(screen.getByRole("link", { name: "0438703870" })).toHaveAttribute("href", "tel:0438703870");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("says so for a place M doesn't send any more", async () => {
    renderMap("/?lieu=parking:gone");
    expect(await screen.findByRole("heading", { level: 2, name: "Lieu introuvable" })).toBeInTheDocument();
  });
});

describe("map screen: extras (Citiz, Voi, webcams, road traffic, air)", () => {
  it("a Citiz station: free cars counted from the cars, each car's state, price from M's bands, booking on Citiz's site", async () => {
    const { container } = renderMap("/?lieu=citiz:727");
    expect(await screen.findByRole("heading", { level: 2, name: "Randon" })).toBeInTheDocument();
    expect(screen.getByText("Grenoble · Autopartage Citiz")).toBeInTheDocument();
    expect(screen.getByText("voiture libre")).toBeInTheDocument();
    expect(screen.getByText("sur 4 à 17:54")).toBeInTheDocument();
    const cars = within(screen.getByRole("list", { name: "Voitures" })).getAllByRole("listitem");
    // French percent: a non-breaking space before "%" (Intl), so "28 %" never splits.
    expect(cars.map((c) => c.textContent)).toEqual([
      "Renault Clio HybrideHybride · réservoir 28\u00a0%Libre",
      "Smart ForFourThermique · réservoir 65\u00a0%Réservée",
      "Dacia SanderoThermique · réservoir 33\u00a0%Indisponible",
      "Toyota YarisHybride · réservoir 89\u00a0%Indisponible",
    ]);
    expect(screen.getByText("1,25 € / 15 min + 0,44 € / km")).toBeInTheDocument();
    expect(screen.queryByText(/300 km|autonomie/)).toBeNull(); // M's placeholder range is never shown
    const book = screen.getByRole("link", { name: "Réserver sur Citiz · s'ouvre hors de l'appli" });
    expect(book).toHaveAttribute("href", "https://aura.citiz.coop/");
    expect(book).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("button", { name: "Y aller" })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("a Voi scooter: its range and Voi's prices, a link to Voi's app; a vehicle gone says so", async () => {
    const { container, unmount } = renderMap(`/?lieu=voi:${VOI_VEHICLES[0].bike_id}`);
    expect(await screen.findByRole("heading", { level: 2, name: "Trottinette Voi" })).toBeInTheDocument();
    expect(screen.getByText("Libre-service")).toBeInTheDocument();
    expect(screen.getByText("41 km")).toBeInTheDocument();
    expect(screen.getByText("0,49 €")).toBeInTheDocument();
    expect(screen.getByText("0,25 € / min")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ouvrir l'appli Voi · s'ouvre hors de l'appli" })).toHaveAttribute("href", VOI_VEHICLES[0].rental_uris!.ios!);
    expect(await axe(container)).toHaveNoViolations();
    unmount();

    renderMap("/?lieu=voi:gone");
    expect(await screen.findByRole("heading", { level: 2, name: "Ce véhicule n'est plus disponible." })).toBeInTheDocument();
  });

  it("a webcam: nothing loads until the tap (≈ 1.3 MB), then the video plays; no « Y aller »; one without video says so", async () => {
    const user = userEvent.setup();
    const { container, unmount } = renderMap("/?lieu=cam:Rondeau_S");
    expect(await screen.findByRole("heading", { level: 2, name: "Le Rondeau - Direction Sisteron" })).toBeInTheDocument();
    expect(screen.getByText("Échirolles · Webcam")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Y aller" })).toBeNull();
    const play = await screen.findByRole("button", { name: "Lire la vidéo de 17:54" });
    expect(container.querySelector("video")).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
    await user.click(play);
    const video = container.querySelector("video")!;
    expect(video).toHaveAttribute("src", "https://data.mobilites-m.fr/api/cam/video?name=Rondeau_S.mp4");
    expect(video.muted).toBe(true);
    unmount();

    renderMap("/?lieu=cam:Vizille");
    expect(await screen.findByText("Pas d'image en ce moment")).toBeInTheDocument();
  });

  it("road traffic: off by default; switched on, the map gets M's measured sections only", async () => {
    const user = userEvent.setup();
    renderMap();
    const map = await screen.findByTestId("map");
    expect(map).toHaveAttribute("data-traffic", "");
    await user.click(screen.getByRole("button", { name: "Sur la carte" }));
    await user.click(screen.getByRole("switch", { name: "Trafic routier" }));
    await waitFor(() => expect(map).toHaveAttribute("data-traffic", "N1_CLE_02=1 N0_DDE_006=2"));
  });

  it("Citiz and Voi switched on: Citiz pins carry their free cars, Voi only what you can hire", async () => {
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "Sur la carte" }));
    await user.click(screen.getByRole("switch", { name: "Autopartage Citiz" }));
    await user.click(screen.getByRole("switch", { name: "Vélos et trottinettes Voi" }));
    const map = screen.getByTestId("map");
    await waitFor(() => expect(map.getAttribute("data-pois")).toContain("citiz:727=1"));
    await waitFor(() => expect(map.getAttribute("data-pois")!.split(" ").filter((p) => p.startsWith("voi:"))).toHaveLength(2));
  });

  it("home: today's air for Grenoble, opening the forecast with Atmo's comment and advice", async () => {
    largeHome(); // These live in the home sheet's large size
    const user = userEvent.setup();
    const { container } = renderMap();
    const row = await screen.findByRole("button", { name: /Qualité de l'air : Moyen/ });
    expect(row).toHaveTextContent("Demain : Moyen");
    expect(row).not.toHaveTextContent("Grenoble");
    await user.click(row);
    const dialog = await screen.findByRole("dialog", { name: "Qualité de l'air" });
    const days = within(within(dialog).getAllByRole("list")[0]).getAllByRole("listitem");
    expect(days.map((d) => d.textContent)).toEqual(["Aujourd'huiMoyen", "DemainMoyen", "SamediMoyen"]);
    // Canvas AqSheet: grey titles over each part, the source last.
    const forecast = within(dialog).getByRole("region", { name: "Prévision" });
    expect(within(forecast).getByText(/^Jeudi 19 novembre, la qualité de l’air/)).toBeInTheDocument();
    expect(within(within(dialog).getByRole("region", { name: "Polluants principaux" })).getByText("O3, NO2")).toBeInTheDocument();
    expect(within(within(dialog).getByRole("region", { name: "Conseils" })).getByText("Déplacements")).toBeInTheDocument();
    expect(within(dialog).getByText(/^Prévision Atmo Auvergne-Rhône-Alpes pour Grenoble$/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});


describe("map screen: the Bastille cable car", () => {
  const api = (calendar: unknown = CABLE_CALENDAR) =>
    apiFetch({
      "/routers/default/index/routes": [...ROUTES, CABLE_ROUTE],
      "/points/json": {
        type: "FeatureCollection",
        features: [...CLUSTERS, ...CABLE_STATIONS].map(({ lat, lon, ...props }) => ({
          type: "Feature",
          properties: { type: "clusters", ...props },
          geometry: { type: "Point", coordinates: [lon, lat] },
        })),
      },
      "/calendar": calendar,
      "/ficheHoraires/json": CABLE_TIMETABLE,
      "/clusters/BUL%3AQUAIJAY/routes": [CABLE_ROUTE],
      "/clusters/BUL%3AQUAIJAY/stoptimes": [],
    });
  /** The text people see: the card also holds an unseen one, for its height. */
  const SHOWN = { ignore: "[aria-hidden]" };
  const on = (day: number) => vi.setSystemTime(Date.UTC(2026, 11, day, 11));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    on(13);
    vi.stubGlobal("fetch", vi.fn(api()));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the map its line once the stations are there", async () => {
    renderMap();
    await waitFor(() => expect(screen.getByTestId("map")).toHaveAttribute("data-lines", "3"));
  });

  it.each([
    [13, "Fonctionne aujourd'hui, horaires non disponibles"],
    [14, "Fermé aujourd'hui"],
  ])("station sheet on December %i: %s", async (day, text) => {
    on(day);
    renderMap("/?arret=BUL%3AQUAIJAY");
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText("Aucun départ prévu pour le moment.")).toBeNull();
    expect(await screen.findByRole("img", { name: "Téléphérique" })).toBeInTheDocument();
  });

  it.each([
    [13, "Fonctionne aujourd'hui, horaires non disponibles"],
    [14, "Fermé aujourd'hui"],
  ])("home card on December %i: %s", async (day, text) => {
    on(day);
    useFavorites.setState({ stops: ["BUL:QUAIJAY"] });
    renderMap();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText("Pas de départ prévu")).toBeNull();
  });

  /** The cable car's answers, with the calendar's chosen by the test. */
  const withCalendar = (calendar: () => Promise<Response>) => {
    const ok = api();
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => (String(input).includes("/calendar") ? calendar() : ok(input))));
  };
  const heldCalendar = (body: unknown) => {
    let release = () => {};
    const answer = new Promise<Response>((resolve) => (release = () => resolve(new Response(JSON.stringify(body)))));
    withCalendar(() => answer.then((r) => r.clone()));
    return () => act(async () => release());
  };

  it("keeps the usual texts when M says nothing about today, after its answer", async () => {
    let release = heldCalendar({ ...CABLE_CALENDAR, calendar: [] });
    useFavorites.setState({ stops: ["BUL:QUAIJAY"] });
    const home = renderMap();
    await screen.findByRole("link", { name: /Quai Stéphane Jay/ });
    await waitFor(() => expect(document.querySelector(".skeleton-tile-row")).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText("Pas de départ prévu")).toBeNull();
    await release();
    expect(await screen.findByText("Pas de départ prévu")).toBeInTheDocument();
    home.unmount();

    release = heldCalendar({ ...CABLE_CALENDAR, calendar: [] });
    renderMap("/?arret=BUL%3AQUAIJAY");
    await screen.findByRole("heading", { level: 2, name: "Quai Stéphane Jay" });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText("Aucun départ prévu pour le moment.")).toBeNull();
    expect(document.querySelector(".skeleton-departures")).not.toBeNull();
    await release();
    expect(await screen.findByText("Aucun départ prévu pour le moment.")).toBeInTheDocument();
    expect(document.querySelector(".skeleton-departures")).toBeNull();
  });

  it("line page: a grey bar in the card while the days load", async () => {
    const release = heldCalendar(CABLE_CALENDAR);
    renderMap("/?ligne=BUL%3ABUL");
    expect(await screen.findByRole("button", { name: "Quai Stéphane Jay" })).toBeInTheDocument();
    expect(document.querySelector(".line-ended .skeleton")).not.toBeNull();
    expect(screen.queryByText("Pas de passage pour le moment")).toBeNull();
    await release();
    expect(await screen.findByText("Fonctionne aujourd'hui, horaires non disponibles", SHOWN)).toBeInTheDocument();
    expect(document.querySelector(".line-ended .skeleton")).toBeNull();
  });

  it("line page: days that can't be loaded give the error and Réessayer, stations kept", async () => {
    let fails = true;
    withCalendar(async () => new Response(JSON.stringify(CABLE_CALENDAR), { status: fails ? 500 : 200 }));
    const user = userEvent.setup();
    renderMap("/?ligne=BUL%3ABUL");
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossible de charger les horaires de cette ligne");
    expect(document.querySelector(".line-ended")).toBeNull();
    expect(screen.getByRole("button", { name: "Quai Stéphane Jay" })).toBeInTheDocument();
    fails = false;
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Fonctionne aujourd'hui, horaires non disponibles", SHOWN)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the usual line page once M's timetable names stops", async () => {
    const ok = api();
    const table = apiFetch();
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => (String(input).includes("/ficheHoraires/") ? table(input) : ok(input))));
    renderMap("/?ligne=BUL%3ABUL");
    await waitFor(() => expect(document.querySelector(".direction-switch")).not.toBeNull());
    expect(screen.getByRole("button", { name: "Fiche horaire" })).toBeInTheDocument();
    expect(document.querySelector(".line-ended .skeleton")).toBeNull();
    expect(screen.queryByText("Fonctionne aujourd'hui, horaires non disponibles", SHOWN)).toBeNull();
  });

  it("line page: whether it runs and the two stations, no direction or fiche horaire", async () => {
    const user = userEvent.setup();
    const { container } = renderMap("/?ligne=BUL%3ABUL");
    // Before any answer: already no timetable controls.
    expect(screen.queryByRole("button", { name: "Fiche horaire" })).toBeNull();
    expect(container.querySelector(".direction-switch")).toBeNull();
    expect(await screen.findByRole("heading", { level: 2, name: "Téléphérique BUL" })).toHaveTextContent("Téléphérique");
    expect(await screen.findByText("2 arrêts")).toBeInTheDocument();
    expect(await screen.findByText("Fonctionne aujourd'hui, horaires non disponibles", SHOWN)).toBeInTheDocument();
    const rail = screen.getByRole("list", { name: "Arrêts de la ligne" });
    expect(within(rail).getAllByRole("button").map((b) => b.textContent)).toEqual(["Téléphérique Grenoble-Bastille", "Quai Stéphane Jay"]);
    expect(screen.queryByRole("button", { name: "Fiche horaire" })).toBeNull();
    expect(container.querySelector(".direction-switch")).toBeNull();
    expect(await axe(container)).toHaveNoViolations();

    await user.click(within(rail).getByRole("button", { name: "Quai Stéphane Jay" }));
    expect(within(rail).getByRole("button", { name: "Quai Stéphane Jay" })).toHaveAttribute("aria-current", "location");
    expect(screen.getByTestId("search")).toHaveTextContent("arret=BUL%3AQUAIJAY");
  });
});
