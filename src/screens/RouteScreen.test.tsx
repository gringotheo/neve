import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import { apiFetch, EVENTS, PLAN, ROUTES, TRAM_B } from "../test/fixtures";
import { AppRoutes } from "../App";
import { clockAt } from "../lib/trips";
import { useTrip } from "../store/trip";
import { usePosition } from "../store/position";
import { useFavorites } from "../store/favorites";
import { useRecents } from "../store/recents";

// The map stand-in shows how many features of a trip it was given to draw.
vi.mock("../map/TransitMap", () => ({
  default: (props: { trip?: GeoJSON.FeatureCollection | null }) => (
    <div data-testid="map" data-trip={props.trip?.features.length ?? 0} />
  ),
}));

function renderAt(path = "/itineraire") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function mockGeolocation(impl: (ok: PositionCallback, err: PositionErrorCallback) => void) {
  const getCurrentPosition = vi.fn(impl);
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition } });
  return getCurrentPosition;
}

const toField = () => screen.getByRole("searchbox", { name: "Arrivée" });
const fromField = () => screen.getByRole("searchbox", { name: "Départ" });

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(apiFetch()));
  useTrip.setState({ from: { kind: "me" }, to: null, when: { kind: "now" }, drawn: null });
  usePosition.setState({ position: null, request: 0 });
  useRecents.setState({ places: [] });
  useFavorites.setState({ stops: [], lines: [] });
});

describe("Itinéraire: From / To", () => {
  it("with no destination: 'Vers où ?' at the app's height; a field's tap raises it and it stays large (I1 + A2)", async () => {
    const user = userEvent.setup();
    renderAt();
    const sheet = screen.getByRole("region", { name: "Itinéraire" });
    const to = screen.getByRole("searchbox", { name: "Arrivée" });
    expect(to.closest(".route-field")).toHaveAttribute("data-editing"); // its ring: the field the list fills
    expect(sheet).toHaveAttribute("data-snap", "1");
    await user.click(to);
    expect(sheet).toHaveAttribute("data-snap", "2");
    to.blur(); // the keyboard closed: nothing gets the focus
    await new Promise((r) => setTimeout(r, 500));
    expect(sheet).toHaveAttribute("data-snap", "2"); // no yo-yo
    expect(to.closest(".route-field")).toHaveAttribute("data-editing");
  });

  it("starts from 'Ma position', with 'Vers où ?' open and no location asked yet", async () => {
    const geo = mockGeolocation(() => undefined);
    renderAt();
    expect(await screen.findByRole("heading", { level: 1, name: "Itinéraire" })).toBeInTheDocument();
    expect(fromField()).toHaveValue("Ma position");
    expect(toField()).toHaveAttribute("placeholder", "Vers où ?");
    expect(screen.getByRole("button", { name: /Heure\s*:\s*Départ \d{2}:\d{2}/ })).toBeInTheDocument();
    expect(geo).not.toHaveBeenCalled();
  });

  it("finds stops and places, Grenoble first; picking one fills To and asks for the position once", async () => {
    const geo = mockGeolocation((ok) => ok({ coords: { latitude: 45.19, longitude: 5.72 } } as GeolocationPosition));
    const user = userEvent.setup();
    renderAt();
    await user.click(toField());
    await user.type(toField(), "biblio");
    const places = await screen.findByRole("region", { name: "Lieux et adresses" }, { timeout: 2000 });
    const names = within(places)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names[0]).toMatch(/^Bibliothèque/);
    expect(names[names.length - 1]).toMatch(/Chemin De La Bibliothèque/); // M listed it first
    await user.click(within(places).getByRole("button", { name: /Universitaire Droit et Lettres/ }));
    expect(toField()).toHaveValue("Bibliothèque Universitaire Droit et Lettres");
    expect(geo).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(usePosition.getState().position).toEqual({ lat: 45.19, lon: 5.72 }));
    expect(usePosition.getState().request).toBe(0); // the map isn't moved by a trip search
  });

  it("when the position is refused, says so and opens the From field", async () => {
    mockGeolocation((_ok, err) =>
      err({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "" } as GeolocationPositionError)
    );
    const user = userEvent.setup();
    renderAt();
    await user.click(toField());
    await user.type(toField(), "victor");
    await user.click(await screen.findByRole("button", { name: /Victor Hugo/ }));
    expect(await screen.findByText(/Localisation refusée|refus/i)).toBeInTheDocument();
    await waitFor(() => expect(fromField()).toHaveValue(""));
    // Another start chosen: the message about "Ma position" goes.
    await user.type(fromField(), "biblio");
    const places = await screen.findByRole("region", { name: "Lieux et adresses" }, { timeout: 2000 });
    await user.click(within(places).getByRole("button", { name: /Universitaire Droit et Lettres/ }));
    await waitFor(() => expect(screen.queryByText(/refus/i)).toBeNull());
  });

  it("iOS's ✓ above the keyboard keeps typed text like the search key (K)", async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(toField());
    await user.type(toField(), "biblio");
    await screen.findByRole("region", { name: "Lieux et adresses" }, { timeout: 2000 });
    fireEvent.blur(toField()); // the keyboard closed: nothing else gets the focus
    expect(toField()).toHaveValue("biblio");
    expect(screen.getByRole("region", { name: "Lieux et adresses" })).toBeInTheDocument();
    await user.click(toField());
    await user.clear(toField());
    fireEvent.blur(toField());
    expect(screen.queryByRole("region", { name: "Lieux et adresses" })).toBeNull();
    expect(toField()).toHaveAttribute("placeholder", "Vers où ?");
  });

  it("⇅ with only \"Ma position\": it moves to the destination and stays there; the empty start is the one being filled", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch()));
    useFavorites.setState({ stops: ["SEM:GENVH"], lines: [] });
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Inverser départ et arrivée" }));
    expect(useTrip.getState()).toMatchObject({ from: null, to: { kind: "me" } });
    expect(toField()).toHaveValue("Ma position");
    expect(fromField().closest(".route-field")).toHaveAttribute("data-editing");
    await user.click(within(await screen.findByRole("region", { name: "Favoris" })).getByRole("button", { name: /Victor Hugo/ }));
    expect(useTrip.getState()).toMatchObject({ from: { code: "SEM:GENVH" }, to: { kind: "me" } });
  });

  it("start field: closing the keyboard keeps the favourites, and a favourite becomes the start", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch()));
    useFavorites.setState({ stops: ["SEM:GENVH"], lines: [] });
    useTrip.setState({ from: { kind: "me" }, to: BU });
    const user = userEvent.setup();
    renderAt();
    await user.click(fromField());
    fireEvent.blur(fromField()); // the keyboard's ✓ / search key: nothing else gets the focus
    const favs = await screen.findByRole("region", { name: "Favoris" });
    await user.click(within(favs).getByRole("button", { name: /Victor Hugo/ }));
    expect(useTrip.getState().from).toMatchObject({ kind: "stop", code: "SEM:GENVH" });
    expect(useTrip.getState().to).toMatchObject({ id: BU.id });
  });

  it("the keyboard's search key hides the keyboard but keeps the text and its results", async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(toField());
    await user.type(toField(), "biblio");
    await screen.findByRole("region", { name: "Lieux et adresses" }, { timeout: 2000 });
    await user.keyboard("{Enter}");
    expect(toField()).not.toHaveFocus();
    expect(toField()).toHaveValue("biblio");
    expect(screen.getByRole("region", { name: "Lieux et adresses" })).toBeInTheDocument();
  });

  it("leaving the empty destination field keeps the favourites (tab tapped again)", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH"], lines: [] });
    const user = userEvent.setup();
    renderAt();
    expect(await screen.findByRole("region", { name: "Favoris" })).toBeInTheDocument();
    await user.click(toField());
    fireEvent.blur(toField()); // focus went to the tab bar (or the keyboard closed)
    expect(screen.getByRole("region", { name: "Favoris" })).toBeInTheDocument();
    // Picking a start with no destination yet comes back to "Vers où ?" too.
    await user.click(fromField());
    await user.clear(fromField());
    await user.click(within(await screen.findByRole("region", { name: "Favoris" })).getByRole("button", { name: /Victor Hugo/ }));
    expect(fromField()).toHaveValue("Victor Hugo");
    expect(screen.getByRole("region", { name: "Favoris" })).toBeInTheDocument();
  });

  it("offers favourite stops before typing, and only matches once typing", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH"], lines: [] });
    const user = userEvent.setup();
    renderAt();
    const favs = await screen.findByRole("region", { name: "Favoris" });
    expect(within(favs).getByRole("button", { name: /Victor Hugo/ })).toBeInTheDocument();
    await user.type(toField(), "biblio");
    await screen.findByRole("region", { name: "Lieux et adresses" }, { timeout: 2000 });
    expect(screen.queryByRole("region", { name: "Favoris" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Victor Hugo/ })).toBeNull();
  });

  it("swaps From and To", async () => {
    // Position already known: swapping starts a search, and must not ask again.
    usePosition.setState({ position: { lat: 45.19, lon: 5.72 }, request: 0 });
    useTrip.setState({
      from: { kind: "me" },
      to: { kind: "stop", code: "SEM:GENVH", name: "Victor Hugo", town: "Grenoble", lat: 45.1891, lon: 5.7252 },
    });
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Inverser départ et arrivée" }));
    expect(fromField()).toHaveValue("Victor Hugo");
    expect(toField()).toHaveValue("Ma position");
  });

  it("'Y aller' on a stop opens Itinéraire with the stop as destination", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch()));
    const user = userEvent.setup();
    renderAt("/?arret=SEM%3AGENVH");
    await user.click(await screen.findByRole("button", { name: "Y aller" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Itinéraire" })).toBeInTheDocument();
    expect(toField()).toHaveValue("Victor Hugo");
  });

  it("✕ removes a chosen destination: the favourites come back", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch()));
    useFavorites.setState({ stops: ["SEM:GENVH"], lines: [] });
    useTrip.setState({ from: { kind: "me" }, to: BU });
    const user = userEvent.setup();
    renderAt();
    expect(toField()).toHaveValue(BU.name);
    expect(screen.queryByRole("button", { name: "Retirer le départ" })).toBeNull(); // "Ma position" is the default
    await user.click(screen.getByRole("button", { name: "Retirer la destination" }));
    expect(useTrip.getState().to).toBeNull();
    expect(toField()).toHaveValue("");
    expect(await screen.findByRole("region", { name: "Favoris" })).toBeInTheDocument();
  });

  it("has no accessibility violations, with results open", async () => {
    useFavorites.setState({ stops: ["SEM:GENVH"], lines: [] });
    const { container } = renderAt();
    await screen.findByRole("region", { name: "Favoris" });
    expect(await axe(container)).toHaveNoViolations();
  });

});

const VICTOR_HUGO = { kind: "stop" as const, code: "SEM:GENVH", name: "Victor Hugo", town: "Grenoble", lat: 45.1891, lon: 5.7252 };
const BU = { kind: "place" as const, id: "32223814", name: "Bibliothèque Universitaire Droit et Lettres", town: "Saint-Martin-d'Hères", lat: 45.190713836, lon: 5.772029518 };
const B_DEMO = {
  ...EVENTS.SEM_2_A,
  code: "SEM_9_B",
  dateDebut: "17/11/2020 09:00",
  texte: "B : manifestation Grenoble|jusqu'au 31/12/2099|La ligne B est coupée dans le centre.",
  listeLigne: "SEM_B",
};

describe("Itinéraire: the trips", () => {
  it("lists the trips, tram first, walking last, ⚠ on tram B with M's message", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/routers/default/index/routes": [...ROUTES, TRAM_B], "/dyn/evt/json": { B: B_DEMO } })));
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    renderAt();
    const trips = await screen.findByRole("region", { name: "Trajets" });
    const cards = within(trips).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    // Starts at the stop picked: no walk to its platform (I3), so 20 min, not 22.
    expect(cards[0]).toHaveTextContent(/20 min/);
    expect(cards[0]).toHaveTextContent("Tram B : manifestation Grenoble");
    expect(cards[0]).toHaveTextContent(/Départ de Victor Hugo à \d\d:\d\d/); // where and when to board (L1)
    expect(cards[1]).not.toHaveTextContent(/Départ de/); // walking only: nothing to board
    expect(cards[0]).toHaveTextContent(/Tram B, 3 min à pied/); // what a screen reader hears
    expect(cards[0]).not.toHaveTextContent(/2 min à pied/);
    expect(cards[1]).toHaveTextContent(/55 min/);
    expect(cards[1]).toHaveTextContent("4,2 km à pied");
    // Opened: the disruption is said once, at the top under the legs.
    await userEvent.setup().click(within(cards[0]).getByRole("button"));
    await screen.findByRole("heading", { level: 2, name: /20 min/ });
    expect(screen.getAllByText(/manifestation Grenoble/i)).toHaveLength(1);
    expect(screen.getByText(/manifestation Grenoble/i).closest(".trip-steps")).toBeNull(); // at the top, not in a step
    // Started: the same rule, once at the top (was: under the line's step).
    await userEvent.setup().click(screen.getByRole("button", { name: "Démarrer" }));
    await screen.findByRole("button", { name: "Arrêter" });
    expect(screen.getAllByText(/manifestation Grenoble/i)).toHaveLength(1);
    expect(screen.getByText(/manifestation Grenoble/i).closest(".trip-steps")).toBeNull();
  });

  it("says when M's planner doesn't answer, with Réessayer", async () => {
    const ok = apiFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes("/routers/default/plan") ? Promise.resolve(new Response("", { status: 500 })) : ok(input)
      )
    );
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    renderAt();
    expect(await screen.findByText("Trajet indisponible pour le moment.", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });

  it("says so when start and destination are the same place", async () => {
    useTrip.setState({ from: VICTOR_HUGO, to: VICTOR_HUGO });
    renderAt();
    expect(await screen.findByText("Le départ et l'arrivée sont au même endroit.")).toBeInTheDocument();
  });

  it("from 'Ma position', asks for it once both ends are set, then lists the trips", async () => {
    const geo = mockGeolocation((ok) => ok({ coords: { latitude: 45.1891, longitude: 5.7252 } } as GeolocationPosition));
    useTrip.setState({ from: { kind: "me" }, to: BU });
    renderAt();
    expect(await screen.findByRole("region", { name: "Trajets" })).toBeInTheDocument();
    expect(geo).toHaveBeenCalledTimes(1);
  });

  it("has no accessibility violations with the trips listed", async () => {
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    const { container } = renderAt();
    await screen.findByRole("region", { name: "Trajets" });
    expect(await axe(container)).toHaveNoViolations();
  });

});

describe("Itinéraire: a trip asked before the network went", () => {
  it("says when its times are from instead of counting down to them", async () => {
    // A fixed midday clock: just after midnight a copy from 10 min ago is "yesterday" and reads
    // "Horaires du …" instead. Only the date is faked: timers stay real for the screens.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-19T11:00:00Z"));
    onTestFinished(() => void vi.useRealTimers());
    const savedAt = Date.now() - 10 * 60_000;
    const ok = apiFetch({ "/routers/default/index/routes": [...ROUTES, TRAM_B] });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        // No network: every answer is the service worker's saved copy, stamped with its time.
        const res = await ok(input);
        return new Response(await res.text(), { status: 200, headers: { "x-saved-at": String(savedAt) } });
      })
    );
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    const user = userEvent.setup();
    renderAt();
    const trips = await screen.findByRole("region", { name: "Trajets" });
    await user.click(within(trips).getAllByRole("button")[0]);
    await screen.findByRole("heading", { level: 2, name: "20 min" });
    expect(screen.getByText(`Horaires de ${clockAt(savedAt)}`)).toBeInTheDocument();
    expect(screen.queryByText(/Partez/)).toBeNull();
    expect(screen.getByText("Hors ligne")).toBeInTheDocument();
  });
});

describe("Itinéraire: a trip, step by step", () => {
  it("tapping a trip shows its steps, draws it on the map, and ‹ goes back to the list", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/routers/default/index/routes": [...ROUTES, TRAM_B] })));
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    const user = userEvent.setup();
    renderAt();
    const trips = await screen.findByRole("region", { name: "Trajets" });
    await user.click(within(trips).getAllByRole("button")[0]);
    const steps = (await screen.findAllByRole("list"))[0];
    // Starting on board: one row, ○ (B) Victor Hugo; "Tram B" for screen readers only.
    const rows = within(steps).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(/^BTram B, Victor Hugo/);
    expect(rows.filter((r) => r.textContent?.includes("Victor Hugo"))).toHaveLength(1);
    expect(within(rows[0]).getByText("Tram B,").className).toBe("sr-only");
    expect(steps).not.toHaveTextContent("Depuis"); // the step above names it (I2)
    expect(steps).toHaveTextContent("Direction Gières, Plaine des Sports");
    // Trip header: the duration as the title, then "distance · arrival" (screen readers: "arrivée").
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent(/^20 min$/); // 22 with the walk to the platform, dropped (I3)
    expect(heading.nextElementSibling).toHaveTextContent(/^5 km · \d{2}:\d{2}5 km, arrivée \d{2}:\d{2}$/);
    expect(heading).toHaveFocus();
    // "Partez dans" has no visible live dot (only screen readers hear "temps réel").
    expect(document.querySelector(".trip-detail-head .live-dot")).toBeNull();
    // The list was full height: the trip opens large the first time.
    expect(screen.getByRole("region", { name: "Itinéraire" })).toHaveAttribute("data-snap", "2");
    // Large = everything: the 9 stops passed are unfolded; "10 arrêts · 17 min" folds them (I2).
    const toggle = within(steps).getByRole("button", { name: /10 arrêts · 17 min/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const via = screen.getByRole("list", { name: "Arrêts traversés" });
    expect(within(via).getAllByRole("listitem")).toHaveLength(9);
    expect(via).toHaveTextContent("Notre-Dame – Musée");
    await user.click(toggle);
    expect(screen.queryByRole("list", { name: "Arrêts traversés" })).toBeNull();
    expect(steps).toHaveTextContent("Descendre à Université – Bibliothèques");
    expect(steps).toHaveTextContent("Bibliothèque Universitaire Droit et Lettres");
    expect(Number(screen.getByTestId("map").dataset.trip)).toBeGreaterThan(4);
    // No row of logos, no boarding stop name, no 🗺 button.
    expect(screen.getByRole("region", { name: "Itinéraire" }).querySelector(".trip-legs")).toBeNull();
    expect(screen.queryByRole("button", { name: "Voir le trajet sur la carte" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Retour aux trajets" }));
    expect(await screen.findByRole("region", { name: "Trajets" })).toBeInTheDocument();
    expect(screen.getByTestId("map").dataset.trip).toBe("0");
  });

  it("names a stop with its town when the name alone is ambiguous", async () => {
    useTrip.setState({ from: { kind: "me" }, to: { kind: "address", id: "a", name: "Rue Félix Poulat", town: "Grenoble", lat: 45.19, lon: 5.726 } });
    usePosition.setState({ position: { lat: 45.19, lon: 5.72 }, request: 0 });
    renderAt();
    expect(await screen.findByRole("searchbox", { name: "Arrivée" })).toHaveValue("Rue Félix Poulat, Grenoble");
  });

  it("has no accessibility violations with a trip open", async () => {
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    const user = userEvent.setup();
    const { container } = renderAt();
    const trips = await screen.findByRole("region", { name: "Trajets" });
    await user.click(within(trips).getAllByRole("button")[0]);
    await screen.findByRole("button", { name: "Retour aux trajets" });
    expect(await axe(container)).toHaveNoViolations();
  });

  it("Démarrer follows the trip: the instruction and Arrêter, the trip frozen; Arrêter goes back", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/routers/default/index/routes": [...ROUTES, TRAM_B] })));
    // Walking to the stop, by the clock: 30 s after the trip's start.
    const start = PLAN[1].legs[0].startTime;
    vi.spyOn(Date, "now").mockReturnValue(start + 30_000);
    useTrip.setState({ from: VICTOR_HUGO, to: BU, following: null });
    const user = userEvent.setup();
    const { container } = renderAt();
    const trips = await screen.findByRole("region", { name: "Trajets" });
    await user.click(within(trips).getAllByRole("button")[0]);
    await user.click(await screen.findByRole("button", { name: "Démarrer" }));
    expect(useTrip.getState().following).not.toBeNull();
    // Starting at Victor Hugo itself (the walk to its platform is dropped): waiting for tram B.
    const title = await screen.findByRole("heading", { level: 2, name: "Tram B dans 1 min" });
    expect(title).toHaveFocus();
    expect(screen.getByText("Direction Plaine des Sports")).toBeInTheDocument();
    // Medium: the rail from the current step, its stops listed.
    expect(screen.getByRole("list", { name: "Arrêts traversés" })).toHaveTextContent("Notre-Dame – Musée");
    expect(screen.getByRole("region", { name: "Itinéraire" })).toHaveAttribute("data-snap", "1");
    expect(await axe(container)).toHaveNoViolations();
    await user.click(screen.getByRole("button", { name: "Arrêter" }));
    expect(useTrip.getState().following).toBeNull();
    expect(await screen.findByRole("button", { name: "Démarrer" })).toBeInTheDocument();
    vi.restoreAllMocks();
  });

});

describe("Itinéraire: fixes from the 14-trip test", () => {
  it("a planner failure (SYSTEM_ERROR in a 200 answer) is an error with Réessayer, not 'no trip'", async () => {
    const failure = { error: { id: 500, message: "SYSTEM_ERROR", msg: "Désolé: le calculateur d'itinéraires est temporairement indisponible." } };
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/routers/default/plan": failure })));
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    renderAt();
    expect(await screen.findByText("Trajet indisponible pour le moment.", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
    expect(screen.queryByText("Aucun trajet trouvé entre ces deux endroits.")).toBeNull();
  });

  it("PATH_NOT_FOUND really means no trip", async () => {
    const none = { error: { id: 404, message: "PATH_NOT_FOUND", msg: "Impossible de calculer un itinéraire." } };
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/routers/default/plan": none })));
    useTrip.setState({ from: VICTOR_HUGO, to: BU });
    renderAt();
    expect(await screen.findByText("Aucun trajet trouvé entre ces deux endroits.")).toBeInTheDocument();
  });

});

describe("Itinéraire: when and how", () => {
  const lastPlanUrl = (f: ReturnType<typeof vi.fn>) =>
    f.mock.calls
      .map((c) => String(c[0]))
      .filter((u) => u.includes("/routers/default/plan"))
      .reverse()[0];

  it("arrive by: chosen in the hour picker (Départ / Arrivée, Terminé); 'Maintenant' there goes back to now", async () => {
    const fetchMock = vi.fn(apiFetch());
    vi.stubGlobal("fetch", fetchMock);
    useTrip.setState({ from: VICTOR_HUGO, to: BU, when: { kind: "now" } });
    const user = userEvent.setup();
    renderAt();
    await screen.findByRole("region", { name: "Trajets" });
    expect(lastPlanUrl(fetchMock)).not.toContain("arriveBy");
    await user.click(screen.getByRole("button", { name: /Heure\s*:\s*Départ/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Maintenant" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(dialog).getByRole("radio", { name: "Arrivée" }));
    await user.click(within(dialog).getByRole("button", { name: "Terminé" }));
    await waitFor(() => expect(lastPlanUrl(fetchMock)).toMatch(/arriveBy=true/));
    expect(lastPlanUrl(fetchMock)).toMatch(/date=\d{4}-\d{2}-\d{2}&time=\d{2}%3A\d{2}/);
    expect(await screen.findByRole("button", { name: /Heure\s*:\s*Arrivée \d{2}:\d{2}/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Heure\s*:\s*Arrivée/ }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Maintenant" }));
    await waitFor(() => expect(useTrip.getState().when).toEqual({ kind: "now" }));
    expect(await screen.findByRole("button", { name: /Heure\s*:\s*Départ/ })).toBeInTheDocument();
  });

  it("a trip's 'Ou' line opens the bike and walking trips (replaces the bike toggle)", async () => {
    const fetchMock = vi.fn(apiFetch({ "/routers/default/index/routes": [...ROUTES, TRAM_B] }));
    vi.stubGlobal("fetch", fetchMock);
    useTrip.setState({ from: VICTOR_HUGO, to: BU, when: { kind: "now" } });
    const user = userEvent.setup();
    renderAt();
    const trips = await screen.findByRole("region", { name: "Trajets" });
    expect(screen.queryByRole("button", { name: "Vélo" })).toBeNull();
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("mode=BICYCLE"))).toBe(true));
    // Walking is asked once, shared by the list and the "Ou" line.
    expect(fetchMock.mock.calls.filter((c) => /mode=WALK(&|$)/.test(String(c[0])))).toHaveLength(1);
    await user.click(within(trips).getAllByRole("button")[0]);
    const bike = await screen.findByRole("button", { name: /min à vélo/ });
    expect(screen.getByRole("button", { name: /min à pied/ })).toBeInTheDocument();
    await user.click(bike);
    // On the bike trip, the line offers transit and walking instead.
    expect(await screen.findByRole("button", { name: /min en transports/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /min à vélo/ })).toBeNull();
  });

  it("has no accessibility violations with the hour picker open", async () => {
    useTrip.setState({ from: VICTOR_HUGO, to: BU, when: { kind: "now" } });
    const user = userEvent.setup();
    renderAt();
    await screen.findByRole("region", { name: "Trajets" });
    await user.click(screen.getByRole("button", { name: /Heure\s*:\s*Départ/ }));
    expect(await axe(await screen.findByRole("dialog"))).toHaveNoViolations();
  });
});


describe("Itinéraire: resting list", () => {
  it("with nothing of yours, offers the stops with the most lines; a picked destination comes back under Récents", async () => {
    useFavorites.setState({ stops: [] });
    localStorage.removeItem("m_bigStops");
    const user = userEvent.setup();
    const { unmount, container } = renderAt();
    // Victor Hugo is on 3 main lines in the fixtures, Chavant on 2.
    const main = (await screen.findByRole("heading", { name: "Arrêts principaux" })).closest("section")!;
    expect(within(main).getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringContaining("Victor Hugo"),
      expect.stringContaining("Chavant"),
    ]);
    expect(await axe(container)).toHaveNoViolations();
    const to = screen.getByRole("searchbox", { name: "Arrivée" });
    await user.type(to, "victor");
    await user.click(await screen.findByRole("button", { name: /^Victor Hugo/ }));
    expect(useRecents.getState().places.map((p) => p.name)).toEqual(["Victor Hugo"]);
    unmount();
    useTrip.setState({ to: null });
    renderAt();
    const recents = (await screen.findByRole("heading", { name: "Récents" })).closest("section")!;
    expect(within(recents).getByRole("button", { name: /Victor Hugo/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Arrêts principaux" })).toBeNull();
  });
});
