import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import { apiFetch, timetable } from "../test/fixtures";
import { useFavorites } from "../store/favorites";
import { TimetablePanel } from "./ScheduleScreens";
import { HorairesScreen, MapStage } from "./MapScreen";
import type { TransitMapProps } from "../map/TransitMap";

// The real map needs WebGL: a stand-in that shows which line it draws.
vi.mock("../map/TransitMap", () => ({
  default: (props: TransitMapProps) => <div data-testid="map" data-line={props.selectedLine ?? ""} />,
}));

function Where() {
  const { pathname, search } = useLocation();
  return <span data-testid="where">{pathname + search}</span>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <main id="main">
          <Routes>
            {/* On a phone the map lives in the app frame, beside the screen (H2: the list too). */}
            <Route
              path="/horaires"
              element={
                <>
                  <MapStage />
                  <HorairesScreen />
                </>
              }
            />
            <Route
              path="/horaires/:line"
              element={
                <>
                  <MapStage />
                  <HorairesScreen />
                </>
              }
            />
          </Routes>
          <Where />
        </main>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(apiFetch());
  vi.stubGlobal("fetch", fetchMock);
  useFavorites.setState({ stops: [], lines: [] });
});

describe("Horaires: pick a line", () => {
  it("lists my lines, then trams, Chrono and Proximo as badges; ⚠ on a disrupted line", async () => {
    useFavorites.setState({ stops: [], lines: ["SEM:C3"] });
    const { container } = renderAt("/horaires");
    expect(screen.getByRole("heading", { level: 1, name: "Horaires" })).toBeInTheDocument();
    const mine = await screen.findByRole("region", { name: "Mes lignes" });
    expect(within(mine).getByRole("link", { name: /Ligne C3.*C3 long name/ })).toHaveAttribute("href", "/horaires/SEM%3AC3"); // the line first, like the official app
    expect(await within(mine).findByRole("img", { name: "Perturbation" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Trams" })).getByRole("link", { name: "Ligne A" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Proximo" })).getByRole("link", { name: "Ligne 16" })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("H2: one sheet over the map: the list at medium, large while searching, a line large in the same sheet, ‹ back to the list", async () => {
    localStorage.clear(); // each kind's remembered height
    const user = userEvent.setup();
    renderAt("/horaires");
    await screen.findByRole("region", { name: "Trams" });
    const sheet = screen.getByRole("region", { name: "Panneau d'informations" });
    expect(sheet).toHaveAttribute("data-snap", "1");
    expect(screen.getByTestId("map")).toBeInTheDocument();
    await user.click(within(screen.getByRole("region", { name: "Trams" })).getByRole("link", { name: "Ligne A" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Tram A" })).toBeInTheDocument();
    // The same sheet (no page jump), now large.
    expect(screen.getByRole("region", { name: "Panneau d'informations" })).toBe(sheet);
    expect(sheet).toHaveAttribute("data-snap", "2");
    await user.click(screen.getByRole("button", { name: "Retour" }));
    expect(await screen.findByRole("region", { name: "Trams" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Panneau d'informations" })).toHaveAttribute("data-snap", "1");
    // The search field takes the sheet large (room above the keyboard), like Carte's.
    await user.click(screen.getByRole("searchbox", { name: "Chercher une ligne" }));
    expect(screen.getByRole("region", { name: "Panneau d'informations" })).toHaveAttribute("data-snap", "2");
  });

  it("filters lines while typing", async () => {
    const user = userEvent.setup();
    renderAt("/horaires");
    await screen.findByRole("region", { name: "Trams" });
    await user.type(screen.getByRole("searchbox", { name: "Chercher une ligne" }), "16");
    const results = await screen.findByRole("region", { name: "Lignes" });
    expect(within(results).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/horaires/SEM%3A16"]);
    expect(screen.queryByRole("region", { name: "Trams" })).toBeNull();
  });
});

function renderPanel(props: Partial<Parameters<typeof TimetablePanel>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onDir = vi.fn();
  const onBack = vi.fn();
  const onStops = vi.fn();
  const onStop = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <main id="main">
          <TimetablePanel routeId="SEM:C3" stopCode={null} dir={0} onDir={onDir} onStops={onStops} onStop={onStop} onBack={onBack} {...props} />
        </main>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...view, onDir, onBack, onStops, onStop };
}

describe("Horaires: fiche horaire (inside the line's sheet)", () => {
  it("after the last departure: tomorrow, from its first departure, in the date, calendar and hour", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 27, 21, 36), toFake: ["Date"] }); // Friday 22:36 in Grenoble
    try {
      const page = (t: number) => ({ "0": { arrets: [{ stopId: "S1", name: "Chavant", trips: [t, "|", "|"], parentStation: { code: "SEM:GENCHAV" } }], trips: [{ tripId: "x" }] } });
      const today = Date.UTC(2026, 10, 27, 22, 36);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (!url.includes("ficheHoraires")) return apiFetch()(input);
          // Asked tonight, M sends this morning's past 05:57; asked Saturday, its 05:33.
          return Response.json(url.includes(`time=${today}`) ? page(21420) : page(19980));
        })
      );
      renderPanel({ routeId: "SEM:15" });
      await waitFor(() => expect(document.querySelector(".when-date")).toHaveTextContent("sam. 28 nov."));
      expect(document.querySelector(".when-hour-value")).toHaveTextContent("05:33");
      expect(within(screen.getByRole("table")).getAllByRole("row")[1]).toHaveTextContent("05:33");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a line opened from Horaires stays in Horaires: stops, the pill switches to the fiche and back, ‹ to the list", async () => {
    const user = userEvent.setup();
    renderAt("/horaires/SEM%3AC3"); // where the Horaires list links to (checked above)
    // The kind of line as the title (the logo already says C3); screen readers hear "Chrono C3".
    const title = await screen.findByRole("heading", { level: 2, name: "Chrono C3" });
    expect(title).toHaveTextContent(/^Chrono/);
    // Still in Horaires, but like on the map: the line drawn behind, the sheet opened full.
    expect(await screen.findByTestId("map")).toHaveAttribute("data-line", "SEM:C3");
    expect(screen.getByRole("region", { name: "Panneau d'informations" })).toHaveAttribute("data-snap", "2");
    await user.click(screen.getByRole("button", { name: "Fiche horaire" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/horaires/SEM%3AC3?fiche=1&sens=0");
    await user.click(screen.getByRole("button", { name: "Arrêts" }));
    expect(await screen.findByRole("list", { name: "Arrêts de la ligne" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retour" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/horaires$/);
  });

  it("shows stops × 3 departures from now, my stop highlighted; ‹ and ⇅ report back", async () => {
    const user = userEvent.setup();
    const { container, onDir, onBack, onStop } = renderPanel({ dir: 1, stopCode: "SEM:GENVH" });
    // Same header as the line's stops: name, number of stops, ☆ (no "Fiche horaire" pill).
    expect(await screen.findByRole("heading", { level: 2, name: "Chrono C3" })).toHaveFocus();
    expect(await screen.findByText("3 arrêts")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ligne favorite" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: "Fiche horaire" })).toBeNull();
    expect(screen.getByRole("button", { name: "Arrêts" })).toBeInTheDocument(); // back to the stops
    const swap = await screen.findByRole("button", { name: /^Direction Centre du graphisme\. Passer en direction Chavant$/ });
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1); // the first is the (hidden) header
    expect(rows.map((r) => within(r).getByRole("rowheader").textContent)).toEqual(["Chavant", "Victor Hugo", "Centre du graphisme"]);
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      expect.stringMatching(/^\d\d:\d\d$/),
      expect.stringMatching(/^\d\d:\d\d$/),
      expect.stringMatching(/^\d\d:\d\d$/),
    ]);
    expect(rows[1]).toHaveAttribute("data-here");
    // A row picks its stop: the whole row, or its button.
    await user.click(within(rows[0]).getAllByRole("cell")[0]);
    expect(onStop).toHaveBeenLastCalledWith(expect.stringMatching(/^SEM:/));
    await user.click(within(rows[2]).getByRole("button", { name: "Centre du graphisme" }));
    expect(onStop).toHaveBeenCalledTimes(2);
    // M's time= is the Paris wall clock written as UTC, 3 trips.
    const url = String(fetchMock.mock.calls.map((c) => c[0]).find((u) => String(u).includes("ficheHoraires")));
    expect(url).toMatch(/route=SEM%3AC3&time=\d+&nbTrips=3/);
    expect(await axe(container)).toHaveNoViolations();
    await user.click(swap);
    expect(onDir).toHaveBeenCalledWith(0);
    await user.click(screen.getByRole("button", { name: "Retour" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("marks a stop the trip doesn't serve with a dash", async () => {
    renderPanel();
    const table = await screen.findByRole("table");
    const chavant = within(table).getByRole("row", { name: /Chavant/ });
    expect(within(chavant).getAllByRole("cell")[1]).toHaveTextContent("–");
  });

  it("pages earlier and later inside the hour field; no 'Maintenant'", async () => {
    const user = userEvent.setup();
    // M's later / earlier pages (wall clock as UTC); early enough that the page never looks "past".
    const page = timetable(Date.now());
    page["0"].prevTime = Date.UTC(2020, 0, 1, 0, 15);
    page["0"].nextTime = Date.UTC(2099, 0, 1, 0, 30);
    vi.stubGlobal("fetch", vi.fn(apiFetch({ "/ficheHoraires/json": page })));
    renderPanel();
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: "Maintenant" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Horaires après" }));
    expect(screen.getByRole("button", { name: /Heure :\s?00:30/ })).toBeInTheDocument();
  });

  it("date: a month calendar in a sheet, past days greyed, tapping a day picks it and closes", async () => {
    const user = userEvent.setup();
    const { container } = renderPanel();
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: /^Date :/ }));
    const sheet = await screen.findByRole("dialog", { name: "Date" });
    expect(within(sheet).getByRole("button", { name: "Mois précédent" })).toBeDisabled(); // nothing before this month
    const today = within(sheet).getByRole("button", { current: "date" });
    expect(today).toHaveAttribute("aria-pressed", "true");
    expect(await axe(container.ownerDocument.body)).toHaveNoViolations();
    await user.click(within(sheet).getByRole("button", { name: "Mois suivant" }));
    await user.click(within(sheet).getByRole("button", { name: /\b15\b/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: /^Date :.*15/ })).toBeInTheDocument();
    const urls = fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("ficheHoraires"));
    // `time=` is Grenoble's clock written as UTC. Not only the last request: just after midnight
    // the fiche also loads the evening before (the 14th), and that one can come last.
    const days = urls.map((u) => new Date(Number(new URL(u).searchParams.get("time"))).getUTCDate());
    expect(days).toContain(15);
  });

  it("date: a day the line doesn't run (M's line calendar) is greyed and says so", async () => {
    // A 40-day period from today where the line skips one day, 3 days from now (real shape:
    // M lists every service day; times don't matter, only Grenoble's date).
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
    const skipped = day(3);
    const days = Array.from({ length: 40 }, (_, n) => day(n)).filter((d) => d !== skipped);
    fetchMock = vi.fn(
      apiFetch({ "/calendar": { startDate: `${day(0)}T12:00:00.000Z`, endDate: `${day(39)}T12:00:00.000Z`, calendar: days.map((d) => `${d}T12:00:00.000Z`) } })
    );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    const { container } = renderPanel();
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: /^Date :/ }));
    const sheet = await screen.findByRole("dialog", { name: "Date" });
    if (skipped.slice(0, 7) !== day(0).slice(0, 7)) await user.click(within(sheet).getByRole("button", { name: "Mois suivant" }));
    const off = await within(sheet).findByRole("button", { name: /, pas de service$/ });
    expect(off).toBeDisabled();
    expect(off).toHaveTextContent(String(Number(skipped.slice(8))));
    expect(within(sheet).getAllByRole("button", { name: /, pas de service$/ })).toHaveLength(1);
    expect(await axe(container.ownerDocument.body)).toHaveNoViolations();
  });

  it("hour: an hour : minute wheel (spin buttons for the keyboard), then Terminé", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 19, 11), toFake: ["Date"] }); // the wheel and the timetable start from the clock
    try {
      // M's page is built around the clock: built again here, or its times are the real hour's and
      // the fiche rightly moves on past them.
      vi.stubGlobal("fetch", vi.fn(apiFetch()));
      const user = userEvent.setup();
      renderPanel();
      await screen.findByRole("table");
      await user.click(screen.getByRole("button", { name: /^Heure :/ }));
      const sheet = await screen.findByRole("dialog", { name: "Heure" });
      const hours = within(sheet).getByRole("spinbutton", { name: "Heures" });
      const minutes = within(sheet).getByRole("spinbutton", { name: "Minutes" });
      hours.focus();
      await user.keyboard("{Home}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
      expect(hours).toHaveAttribute("aria-valuetext", "08");
      minutes.focus();
      await user.keyboard("{Home}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
      expect(minutes).toHaveAttribute("aria-valuetext", "30");
      await user.click(within(sheet).getByRole("button", { name: "Terminé" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.getByRole("button", { name: /Heure :\s?08:30/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Date :.*19 nov/ })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
