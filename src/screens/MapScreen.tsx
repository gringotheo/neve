import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode, RefObject } from "react";
import { createSearchParams, Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { usePageSetup } from "../hooks/usePageSetup";
import { useResolvedTheme } from "../hooks/useResolvedTheme";
import { useNetworkLines, useRoutes, useShapeRules, useStopRoutes, useStops, useStopsGeoJSON, useStopsRoutes } from "../hooks/useNetwork";
import { useDepartures } from "../hooks/useDepartures";
import { useLineStopCodes, usePrefetchOtherLineView } from "../hooks/useTimetable";
import { useMapPrefs } from "../store/mapPrefs";
import { useFavorites } from "../store/favorites";
import { usePosition } from "../store/position";
import { useHeldError } from "../hooks/useHeldError";
import { useFirstShow } from "../hooks/useFirstShow";
import { useServiceToday } from "../hooks/useRouteCalendar";
import { CABLE_CAR_ROUTE, isCableCar } from "../lib/cableCar";
import { useLocate } from "../hooks/useLocate";
import { useTrip } from "../store/trip";
import { useSheetFrame } from "../store/sheetFrame";
import { tripGeoJSON } from "../lib/trips";
import { distanceM, formatDistance, nearestStops, pickNearby } from "../lib/nearby";
import { reachable, walkMinutes } from "../lib/leave";
import { RowBadge, Wait } from "../components/Departures";
import { BottomSheet } from "../components/BottomSheet";
import { LayersSheet } from "../components/LayersSheet";
import { PoiSummary } from "./PoiSummary";
import { useParkingLive, useVisiblePois } from "../hooks/usePois";
import { useTraffic } from "../hooks/useTraffic";
import { AirRow } from "../components/AirQuality";
import { buildPoiGeoJSON } from "../lib/poi";
import { OfflinePill } from "../components/OfflinePill";
import { ChevronIcon, CloseIcon, LocateIcon, MinusIcon, PinIcon, PlusIcon, SearchIcon, SettingsIcon, StarIcon, WalkIcon } from "../components/Icons";
import { ModalSheet } from "../components/ModalSheet";
import { FavouritesEditor } from "../components/FavouritesEditor";
import { StopLineBadges } from "../components/StopLineBadges";
import { SearchResults } from "../components/SearchResults";
import { StopSummary } from "./StopSummary";
import { LineSummary } from "./LineSummary";
import { Badge, ScheduleScreen, TimetablePanel } from "./ScheduleScreens";
import { WarnIcon } from "../components/StopAlerts";
import { LineBadge } from "../components/LineBadge";
import { useDisruptionsFor } from "../hooks/useDisruptions";
import { badgeText } from "../lib/lineBadge";
import { compareRoutes, shapeFor } from "../lib/lineGroups";
import { rankForStop } from "../lib/disruptions";
import { lineHref, OPEN_FULL } from "../lib/lineLinks";
import { durationText } from "../lib/duration";

// The map library is large: load it after the app frame so the screen appears at once.
const TransitMap = lazy(() => import("../map/TransitMap"));

/**
 * What the map screen shows, from the URL so the back button works: a stop (?arret=CODE), or a
 * line (?ligne=ID, with the stop we came from and the row's destination: &arret=…&vers=…).
 */
function useStopSelection() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  // A line lives on the map (/?ligne=ID) or, opened from the Horaires tab, on its own page
  // (/horaires/ID): on a computer the map behind it still draws the line.
  const linePage = /^\/horaires\/([^/]+)$/.exec(pathname);
  const params = pathname === "/" || linePage ? new URLSearchParams(search) : null;
  const stopCode = params?.get("arret") ?? null;
  // A service pin's card: ?lieu=parking:38185-P-003.
  const poiKey = (!linePage && params?.get("lieu")) || null;
  const lineId = linePage ? decodeURIComponent(linePage[1]) : (params?.get("ligne") ?? null);
  const towards = params?.get("vers") ?? null;
  // A stop opened from a line's stops: only that line's departures.
  const onlyLine = (!lineId && params?.get("seule")) || null;
  const fiche = !!lineId && params?.get("fiche") === "1";
  const sensParam = params?.get("sens");
  const sens = sensParam != null && /^\d$/.test(sensParam) ? Number(sensParam) : null;
  // Opened by tapping the map (✕ closes) or from somewhere else (‹ goes back there).
  const state = useLocation().state as { fromMap?: boolean; full?: boolean } | null;
  const fromMap = !!state?.fromMap;
  const openFull = !!lineId && !!state?.full;

  const selectStop = useCallback(
    (code: string | null) => {
      // stop → stop replaces, map → stop adds a history entry
      if (code)
        navigate(
          { pathname: "/", search: `?${createSearchParams({ arret: code })}` },
          { replace: !!stopCode && !lineId, state: { fromMap: true } }
        );
      else if (stopCode || lineId || poiKey) navigate({ pathname: "/", search: "" }, { replace: true });
    },
    [navigate, stopCode, lineId, poiKey]
  );
  // Same history rule as a stop: map → card adds an entry, card → card replaces it.
  const selectPoi = useCallback(
    (key: string) =>
      navigate(
        { pathname: "/", search: `?${createSearchParams({ lieu: key })}` },
        { replace: !!poiKey || (!!stopCode && !lineId), state: { fromMap: true } }
      ),
    [navigate, poiKey, stopCode, lineId]
  );
  // Back from a line: to where we came from if that was in the app, else to its stop or the map.
  const leaveLine = useCallback(() => {
    if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1);
    else navigate({ pathname: "/", search: stopCode ? `?${createSearchParams({ arret: stopCode })}` : "" }, { replace: true });
  }, [navigate, stopCode]);
  // Change the line view in place (direction, fiche) without a new history step for the direction.
  // From the latest URL, not the one at render: a direction change lands 150 ms late (after its
  // card flip) and used to write back an old URL, dropping a "Fiche horaire" tapped meanwhile
  // (e2e flake).
  const latestSearch = useRef(search);
  useLayoutEffect(() => {
    latestSearch.current = search;
  }, [search]);
  const setLineParams = useCallback(
    (patch: Record<string, string | null>, push = false) => {
      const q = new URLSearchParams(latestSearch.current);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) q.delete(k);
        else q.set(k, v);
      }
      latestSearch.current = `?${q}`;
      navigate({ pathname, search: `?${q}` }, { replace: !push });
    },
    [navigate, pathname]
  );
  const goBack = useCallback(() => navigate(-1), [navigate]);
  const canGoBack = !!(window.history.state as { idx?: number } | null)?.idx;
  return { stopCode, lineId, poiKey, towards, onlyLine, fiche, sens, fromMap, openFull, canGoBack, selectStop, selectPoi, leaveLine, setLineParams, goBack };
}

/** A line's two views in one place: its stops, or its fiche horaire; the pill switches in place. */
function LineView({
  sel,
  onLeave,
}: {
  sel: ReturnType<typeof useStopSelection> & { lineId: string };
  onLeave: () => void;
}) {
  const setSens = (n: number) => sel.setLineParams({ sens: String(n) });
  usePrefetchOtherLineView(sel.lineId, sel.fiche);
  return sel.fiche ? (
    <TimetablePanel
      routeId={sel.lineId}
      stopCode={sel.stopCode}
      dir={sel.sens ?? 0}
      onDir={setSens}
      onStops={() => sel.setLineParams({ fiche: null })}
      onStop={(code) => sel.setLineParams({ arret: code })}
      onBack={onLeave}
    />
  ) : (
    <LineSummary
      routeId={sel.lineId}
      stopCode={sel.stopCode}
      towards={sel.towards}
      dir={sel.sens}
      onDir={setSens}
      onFiche={(n) => sel.setLineParams({ fiche: "1", sens: String(n) })}
      onStop={(code, n) => sel.setLineParams({ arret: code, sens: String(n) })}
      onBack={onLeave}
    />
  );
}

/**
 * The Horaires tab: on a phone one sheet over the map, like Carte, for the
 * list of lines (`/horaires`) and a line picked in it (`/horaires/ID`): picking a line swaps the
 * sheet's content, no page jump. The list opens at medium the first time (then its remembered
 * height) and goes large while searching; a line opens large (you came for the times), its map
 * framed as on medium; ‹ goes back to the list at its height. The map is Carte's: a stop tapped
 * on it opens in Carte. Computer: the list is the panel page, a line the panel's line view.
 */
export function HorairesScreen() {
  const { t } = useTranslation();
  usePageSetup(t("schedule.title"));
  const navigate = useNavigate();
  const desktop = useIsDesktop();
  const sel = useStopSelection();
  const [searching, setSearching] = useState(false);
  const lineId = sel.lineId;
  const heading = <h1 className="sr-only">{t("schedule.title")}</h1>;
  const content = lineId ? (
    <>
      {heading}
      <LineView sel={{ ...sel, lineId }} onLeave={() => (sel.canGoBack ? navigate(-1) : navigate("/horaires"))} />
    </>
  ) : (
    <ScheduleScreen onSearchingChange={setSearching} />
  );
  if (desktop) return lineId ? <div className="panel-body">{content}</div> : content;
  return (
    <div className="map-screen">
      <BottomSheet
        label={t("sheet.label")}
        expandLabel={t("sheet.expand")}
        collapseLabel={t("sheet.collapse")}
        // Large while it searches or shows a line (you came for the times); otherwise the app's height.
        auto={lineId ? { snap: 2, key: "line" } : searching ? { snap: 2, key: "search" } : null}
      >
        {content}
      </BottomSheet>
    </div>
  );
}

/**
 * Home = proposal B "map first". The map lives in the app frame (`AppLayout`), kept alive
 * behind every tab. Phone: this screen is the bottom sheet over it (search + favourites, or the
 * selected stop). Computer: it is the panel content.
 */
export function MapScreen() {
  const { t } = useTranslation();
  usePageSetup(t("map.title"));
  const desktop = useIsDesktop();
  const sel = useStopSelection();
  const { stopCode, lineId, poiKey, onlyLine, fiche, fromMap, openFull, canGoBack, selectStop, leaveLine, goBack, setLineParams } = sel;

  const heading = (
    <h1 className="sr-only" tabIndex={-1}>
      {t("map.title")}
    </h1>
  );
  const [searching, setSearching] = useState(false);
  const content = lineId ? (
    <LineView sel={{ ...sel, lineId }} onLeave={leaveLine} />  ) : stopCode ? (
    <StopSummary
      code={stopCode}
      onlyLine={onlyLine}
      onAllLines={() => setLineParams({ seule: null })}
      onClose={() => selectStop(null)}
      onBack={!fromMap && canGoBack ? goBack : undefined}
    />
  ) : poiKey ? (
    <PoiSummary poiKey={poiKey} onClose={() => selectStop(null)} onBack={!fromMap && canGoBack ? goBack : undefined} />
  ) : (
    <HomeSheet onSearchingChange={setSearching} />
  );

  if (desktop) {
    return (
      <div className="panel-body">
        {heading}
        {content}
      </div>
    );
  }
  return (
    <div className="map-screen">
      {heading}
      <BottomSheet
        label={t("sheet.label")}
        expandLabel={t("sheet.expand")}
        collapseLabel={t("sheet.collapse")}
        // Search needs room above the keyboard; the fiche horaire is a long table.
        auto={
          fiche ? { snap: 2, key: "fiche" } : openFull ? { snap: 2, key: "line" } : searching && !stopCode && !lineId ? { snap: 2, key: "search" } : null
        }
      >
        {content}
      </BottomSheet>
    </div>
  );
}

/** The map with its buttons and status line. */
export function MapStage() {
  const { t } = useTranslation();
  const theme = useResolvedTheme();
  const visible = useMapPrefs((s) => s.visible);
  const lines = useNetworkLines();
  const stops = useStopsGeoJSON();
  const { stopCode, lineId, poiKey, selectStop, selectPoi, setLineParams } = useStopSelection();
  const lineStops = useLineStopCodes(lineId);
  const inHoraires = useLocation().pathname.startsWith("/horaires/");
  // A line open: tapping one of its stops makes it the line's stop, in the same tab (from Horaires it used to jump to Carte). An empty tap leaves a line only on Carte.
  const onStop = useCallback(
    (code: string | null) => {
      if (lineId && code && lineStops?.includes(code)) setLineParams({ arret: code });
      else if (inHoraires && lineId && !code) return;
      else selectStop(code);
    },
    [lineId, lineStops, inHoraires, setLineParams, selectStop]
  );
  // Service layers: only the ones switched on are fetched and drawn.
  const poiOn = useMapPrefs((s) => s.pois);
  const poiList = useVisiblePois(poiOn);
  const parkingLive = useParkingLive(poiOn.parking);
  const pois = useMemo(
    () => buildPoiGeoJSON(poiList, parkingLive.data, Date.now()),
    [poiList, parkingLive.data]
  );
  // Road traffic lines; Voi refreshes when the user moves the map, at most every 2 min
  // (its feed is 955 kB).
  const traffic = useTraffic(useMapPrefs((s) => s.traffic));
  const queryClient = useQueryClient();
  const voiOn = poiOn.voi;
  const onMoveEnd = useCallback(() => {
    if (voiOn) void queryClient.refetchQueries({ queryKey: ["pois", "voi"], stale: true, type: "active" });
  }, [queryClient, voiOn]);
  // Several stops under one tap: "which one?" with each one's lines.
  const [choices, setChoices] = useState<string[] | null>(null);
  // A trip open in Itinéraire is drawn on this same map.
  const drawn = useTrip((s) => s.drawn);
  const trip = useMemo(() => (drawn ? tripGeoJSON(drawn) : null), [drawn]);

  const position = usePosition((s) => s.position);
  const positionRequest = usePosition((s) => s.request);
  // Follow mode: the dot as the trip draws it (on the line on board), and the map follows it.
  const following = usePosition((s) => s.following);
  const followDot = usePosition((s) => s.followDot);
  const { locate: askPosition, locating, message, setMessage } = useLocate();
  const locate = () => askPosition();
  const desktop = useIsDesktop();
  // where the phone's sheet settled, so the map frames its subject above it.
  const frameBottom = useSheetFrame((st) => st.bottom);
  const frameSize = useSheetFrame((st) => st.size);
  const frame = useMemo(() => (frameBottom !== null && frameSize ? { bottom: frameBottom, size: frameSize } : null), [frameBottom, frameSize]);
  // The + / − buttons: each tap is a new request the map acts on once.
  const [zoomRequest, setZoomRequest] = useState({ id: 0, delta: 0 });
  const zoomBy = (delta: number) => setZoomRequest((r) => ({ id: r.id + 1, delta }));

  // Error messages fade after a while; "locating…" stays until it resolves.
  useEffect(() => {
    if (!message || locating) return;
    const id = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(id);
  }, [message, locating, setMessage]);

  const status =
    message ?? (lines.isError ? t("map.linesError") : lines.isLoading ? t("map.loadingLines") : null);

  const gear = (
    <Link to="/reglages" className="map-settings" aria-label={t("map.settings")}>
      <SettingsIcon size={20} />
    </Link>
  );
  const buttons = (
    <div className="map-buttons">
      <LayersSheet />
      <button type="button" className="map-button" aria-label={t("map.locate")} aria-busy={locating} onClick={locate}>
        <LocateIcon size={20} />
      </button>
    </div>
  );

  return (
    <div className="map-stage">
      <Suspense fallback={<div className="map-canvas" />}>
        <TransitMap
          lines={lines.data}
          stops={stops.data}
          visible={visible}
          selectedStop={stopCode}
          selectedLine={lineId}
          lineStops={lineStops}
          onSelectStop={onStop}
          onSelectStops={setChoices}
          position={(following && followDot) || position}
          positionRequest={positionRequest}
          followMe={following}
          theme={theme}
          label={t("map.canvasLabel")}
          attribution={t("map.attribution")}
          unavailableText={t("map.unavailable")}
          trip={trip}
          pois={pois}
          selectedPoi={poiKey}
          onSelectPoi={selectPoi}
          traffic={traffic}
          onMoveEnd={onMoveEnd}
          zoomRequest={zoomRequest}
          frame={desktop ? null : frame}
        />
      </Suspense>

      {desktop ? (
        // Computer: Réglages above layers + locate at the top right, + / − at the bottom right
        //.
        <div className="map-side">
          {gear}
          {buttons}
        </div>
      ) : (
        <>
          {gear}
          {buttons}
        </>
      )}
      {/* Phone too (one hand, no pinch): just above the credits ⓘ. */}
      <div className="map-buttons map-zoom">
        <button type="button" className="map-button" aria-label={t("map.zoomIn")} onClick={() => zoomBy(1)}>
          <PlusIcon size={20} />
        </button>
        <button type="button" className="map-button" aria-label={t("map.zoomOut")} onClick={() => zoomBy(-1)}>
          <MinusIcon size={20} />
        </button>
      </div>

      <OfflinePill />
      <p className="map-status" role="status" hidden={!status}>
        {status}
      </p>

      <StopChoice
        codes={choices}
        onClose={() => setChoices(null)}
        onChoose={(code) => {
          setChoices(null);
          onStop(code);
        }}
      />
    </div>
  );
}

/** "Which stop?" after a tap on stops a few metres apart: each one with its town and lines. */
function StopChoice({
  codes,
  onClose,
  onChoose,
}: {
  codes: string[] | null;
  onClose: () => void;
  onChoose: (code: string) => void;
}) {
  const { t } = useTranslation();
  const stops = useStops();
  const list = useMemo(
    () => (codes ?? []).flatMap((c) => stops.data?.find((s) => s.code === c) ?? []),
    [codes, stops.data]
  );
  const routes = useStopsRoutes(useMemo(() => list.map((s) => s.code), [list]));
  return (
    <ModalSheet open={!!codes} onClose={onClose} title={t("map.whichStop")} closeLabel={t("layers.close")}>
      <ul className="result-list">
        {list.map((s) => (
          <li key={s.code}>
            <button type="button" className="result" onClick={() => onChoose(s.code)}>
              <span className="result-icon">
                <PinIcon size={18} />
              </span>
              <span className="result-text">
                <span className="result-name">{s.name}</span>
                <span className="result-city">
                  <span className="sr-only">, </span>
                  {s.city}
                </span>
                <StopLineBadges routes={routes.get(s.code)} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </ModalSheet>
  );
}

function HomeSheet({ onSearchingChange }: { onSearchingChange?: (searching: boolean) => void }) {
  const { t } = useTranslation();
  const headingId = useId();
  const search = useRef<HTMLInputElement>(null);
  const favourites = useFavorites((s) => s.stops);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  // Favourites edit mode, opened by "Modifier".
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const addTile = useRef<HTMLButtonElement>(null);
  // Home and edit mode are two trees: "Modifier" ⇄ "Terminé" keeps the focus by hand.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    editButton.current?.focus();
  }, [editing]);
  const startEditing = useCallback(() => {
    refocus.current = true;
    setEditing(true);
  }, []);
  const stopEditing = useCallback((keepFocus = true) => {
    refocus.current = keepFocus;
    setEditing(false);
  }, []);
  // The last favourite removed: edit mode ends, and the focus goes to "Ajouter".
  const editedEmpty = useCallback(() => {
    stopEditing(false);
    requestAnimationFrame(() => addTile.current?.focus());
  }, [stopEditing]);
  // Typing stays smooth on slow phones: the results follow a moment later.
  const deferredQuery = useDeferredValue(query);
  const typed = query.trim() !== "";
  const searching = !editing && (focused || typed);

  useEffect(() => onSearchingChange?.(searching), [searching, onSearchingChange]);
  useEffect(() => () => onSearchingChange?.(false), [onSearchingChange]);

  const cancel = () => {
    setQuery("");
    search.current?.blur();
    setFocused(false);
  };

  if (editing)
    return (
      <div className="home-sheet">
        <section
          className="favourites"
          aria-labelledby={headingId}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              stopEditing();
            }
          }}
        >
          <FavouritesHead headingId={headingId} editing buttonRef={editButton} onToggle={() => stopEditing()} />
          <FavouritesEditor onEmpty={editedEmpty} />
        </section>
      </div>
    );

  return (
    <div className="home-sheet">
      <div className="search-row" data-sheet-sticky="">
        <div className="search-field">
          <SearchIcon size={16} />
          <input
            ref={search}
            type="search"
            aria-label={t("search.label")}
            placeholder={t("search.placeholder")}
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") cancel();
              // The keyboard's search key hides the keyboard and keeps the text, like iOS's ✓
              // (it did nothing here).
              if (e.key === "Enter") {
                e.preventDefault();
                search.current?.blur();
              }
            }}
          />
          {typed && (
            <button
              type="button"
              className="search-clear"
              aria-label={t("search.clear")}
              onClick={() => {
                setQuery("");
                search.current?.focus();
              }}
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      </div>

      {typed ? (
        <SearchResults query={deferredQuery} />
      ) : (
        // One layout at every sheet height: growing the sheet only shows more.
        // Without favourites the low sheet shows "Ajouter" under the search, never an empty band.
        <>
        {/* Disruptions and air first. */}
        {favourites.map((code) => (
          <FavouriteAlert key={code} code={code} />
        ))}
        <AirRow />
        <section className="favourites" aria-labelledby={headingId}>
          <FavouritesHead
            headingId={headingId}
            editing={false}
            buttonRef={editButton}
            onToggle={favourites.length ? startEditing : undefined}
          />
          <Tiles id="home-favourites">
            {favourites.map((code) => (
              <li key={code}>
                <FavouriteTile code={code} />
              </li>
            ))}
            <li>
              {/* "Ajouter" leads to the search field: find a stop, then tap its ☆. */}
              <button ref={addTile} type="button" className="tile tile-add" onClick={() => search.current?.focus()}>
                <PlusIcon size={20} />
                {t("home.add")}
              </button>
            </li>
          </Tiles>
        </section>
        <NearbyStops />
        <FavouriteLines />
        </>
      )}
    </div>
  );
}

/**
 * "Favoris" + "Modifier" (from 1 favourite, 3B) or "Terminé" in edit mode: one button, so the
 * focus stays on it when the mode changes.
 */
function FavouritesHead({
  headingId,
  editing,
  buttonRef,
  onToggle,
}: {
  headingId: string;
  editing: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onToggle?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="favourites-head">
      <h2 id={headingId} className="favourites-title">
        {t("home.favourites")}
      </h2>
      {onToggle && (
        <button
          ref={buttonRef}
          type="button"
          className="favourites-edit"
          data-done={editing || undefined}
          aria-label={editing ? undefined : t("home.editLabel")}
          onClick={onToggle}
        >
          {editing ? t("home.done") : t("home.edit")}
        </button>
      )}
    </div>
  );
}

/**
 * Home "Mes lignes": the ★ lines as logos under the favourite stops, in
 * the Horaires order, ⚠ when disrupted; a tap opens the line on the map (stops + next times).
 * No times here: a line has none without a stop. Hidden while there are no ★ lines.
 */
function FavouriteLines() {
  const { t } = useTranslation();
  const headingId = useId();
  const ids = useFavorites((s) => s.lines);
  const routes = useRoutes();
  const mine = useMemo(() => (routes.data ?? []).filter((r) => ids.includes(r.id)).sort(compareRoutes), [routes.data, ids]);
  if (!mine.length) return null;
  return (
    <section className="favourites" aria-labelledby={headingId}>
      <h2 id={headingId} className="favourites-title">
        {t("schedule.mine")}
      </h2>
      <ul className="badge-grid">
        {mine.map((r) => (
          <li key={r.id}>
            <Link className="badge-link" to={lineHref(r.id, null)} state={OPEN_FULL}>
              <Badge route={r} size={44} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Nearest stops looked at, so 3 remain after leaving out data-less ones. */
const NEARBY_CANDIDATES = 6;

/** Home cards; they cascade in only the first time each list shows (motion rule 3). */
function Tiles({ id, children }: { id: string; children: ReactNode }) {
  const cascade = useFirstShow(id);
  return (
    <ul className="tiles" data-cascade={cascade || undefined}>
      {children}
    </ul>
  );
}

/**
 * After a tap on "Me localiser" (spec §1h): the 3 nearest stops within 1 km, as the same cards
 * as the favourites, with the distance where a favourite has its ★. Computed on the device.
 * **Empty stops stay listed**: hiding them would also hide "your tram isn't
 * running" on a day of disruptions (demonstration, trams A–E cut in the centre). Only stops M
 * has no data for at all (SNCF "RE" coaches) are left out (`isDataLessStop`).
 */
function NearbyStops() {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const position = usePosition((s) => s.position);
  const stops = useStops();
  const candidates = useMemo(
    () => (position && stops.data ? nearestStops(stops.data, position, NEARBY_CANDIDATES) : null),
    [position, stops.data]
  );
  const routesByCode = useStopsRoutes(useMemo(() => (candidates ?? []).map((c) => c.stop.code), [candidates]));
  if (!candidates) return null;
  const near = pickNearby(candidates, routesByCode);
  const waiting = candidates.length > 0 && near.length === 0;
  if (waiting && candidates.some((c) => !routesByCode.get(c.stop.code))) return null;
  return (
    <section className="favourites" aria-labelledby={headingId}>
      <h2 id={headingId} className="favourites-title">
        {t("home.nearby")}
      </h2>
      {near.length === 0 ? (
        <p className="tile-empty nearby-none">{t("home.nearbyNone")}</p>
      ) : (
        <Tiles id="home-nearby">
          {near.map(({ stop, meters }) => (
            <li key={stop.code}>
              <StopTile
                code={stop.code}
                aside={
                  <span className="tile-distance">
                    {t("home.distance", { distance: formatDistance(meters, i18n.language) })}
                  </span>
                }
              />
            </li>
          ))}
        </Tiles>
      )}
    </section>
  );
}

/**
 * A favourite's card. Once the position is known, the ★ becomes the walk to the
 * stop and each departure says when to leave; departures you can't catch on foot are left out
 *. Computed on the device.
 */
function FavouriteTile({ code }: { code: string }) {
  const { t } = useTranslation();
  const position = usePosition((s) => s.position);
  const stops = useStops();
  const stop = stops.data?.find((s) => s.code === code);
  const walk = position && stop ? walkMinutes(distanceM(position, stop)) : null;
  return (
    <StopTile
      code={code}
      walk={walk}
      aside={
        walk !== null ? (
          <span className="tile-distance tile-walk">
            <WalkIcon size={16} />
            {t("home.walk", { min: walk })}
          </span>
        ) : (
          <span className="tile-star">
            <StarIcon size={20} filled />
          </span>
        )
      }
    />
  );
}

/** A stop card: full-width, name, town, ★ or distance, its next 2 departures, live. */
function StopTile({
  code,
  aside,
  walk = null,
}: {
  code: string;
  aside: ReactNode;
  walk?: number | null;
}) {
  const { t } = useTranslation();
  const stops = useStops();
  // With a walk: a few times per line, to find the first one still catchable.
  const { rows, now, isError } = useDepartures(code, walk === null ? 1 : 4);
  // Held: a poll with no data resets the query's error, and the card would swap text and skeleton.
  const failure = useHeldError(isError, !!rows, code);
  // M sends no times for the cable car, only the days it runs.
  const { today } = useServiceToday(isCableCar(code) ? CABLE_CAR_ROUTE : null);
  const stop = stops.data?.find((s) => s.code === code);
  const caught = walk !== null && rows ? reachable(rows, now, walk) : null;
  const next = (
    caught ? caught.map((c) => ({ ...c.row, times: [c.time], leave: c.leave })) : rows?.slice(0, 2).map((r) => ({ ...r, leave: null }))
  )?.slice(0, 2);
  const remove = useFavorites((s) => s.toggleStop);
  // No departures: the text waits for M's days, on the loading rows.
  const waiting = today === "loading" && rows?.length === 0;
  // M no longer lists this code (it renamed or removed the stop): say so, with a way to remove
  // it, instead of "…" + "Pas de départ prévu" forever.
  if (stops.data && !stop)
    return (
      <div className="tile tile-gone">
        <span className="tile-head">
          <span className="tile-title">
            <span className="tile-name">{t("home.goneTitle")}</span>
          </span>
          {aside}
        </span>
        <span className="tile-empty">{t("home.goneText")}</span>
        <button type="button" className="text-button tile-gone-remove" onClick={() => remove(code)}>
          {t("home.goneRemove")}
        </button>
      </div>
    );
  return (
    <Link to={{ pathname: "/", search: `?${createSearchParams({ arret: code })}` }} className="tile">
      <span className="tile-head">
        {/* Town under the name, like the destination's on the stop screen. */}
        <span className="tile-title">
          {stop ? <span className="tile-name">{stop.name}</span> : <span className="skeleton skeleton-big" style={{ width: "9em" }} aria-hidden="true" />}
          {stop?.city && <span className="tile-town">{stop.city}</span>}
        </span>
        {aside}
      </span>
      {next && next.length === 0 && !waiting && (
        <span className="tile-empty">
          {t(caught && rows && rows.length > 0 ? "home.noneInTime" : today === "runs" || today === "closed" ? `cable.${today}` : "home.noDepartures")}
        </span>
      )}
      {failure.show && <span className="tile-empty">{t("stop.error")}</span>}
      {/* Times not in yet: two grey rows where they will be. */}
      {(!next || waiting) && !failure.show &&
        [0, 1].map((i) => (
          <span key={i} className="skeleton-tile-row" aria-hidden="true">
            <span className="skeleton skeleton-lead" />
            <span className="skeleton" style={{ width: i ? "40%" : "55%" }} />
          </span>
        ))}
      {next?.map((row) => (
        <span key={row.key} className="tile-row">
          <RowBadge row={row} size={26} />
          <span className="tile-dest">{row.headsign}</span>
          {row.leave === null ? (
            <Wait time={row.times[0]} now={now} />
          ) : (
            <span className="tile-when">
              <Wait time={row.times[0]} now={now} />
              <span className="tile-leave">{row.leave === 0 ? t("home.leaveNow") : t("home.leaveIn", { d: durationText(t, row.leave) })}</span>
            </span>
          )}
        </span>
      ))}
    </Link>
  );
}

/**
 * Home banner when a disruption on a favourite stop's lines **names that stop** (canvas
 * "C3 déviée près de Victor Hugo"). Line-wide works far away only get the ⚠ on the
 * badges: Victor Hugo's lines had 11 at once, a banner for all would never go away.
 * One banner per stop; it opens the stop, where each one is listed.
 */
function FavouriteAlert({ code }: { code: string }) {
  const { t } = useTranslation();
  const stops = useStops();
  const routes = useStopRoutes(code);
  const rules = useShapeRules();
  const sorted = useMemo(
    () => [...new Map((routes.data ?? []).map((r) => [r.id, r])).values()].sort(compareRoutes),
    [routes.data]
  );
  const all = useDisruptionsFor(sorted.map((r) => r.id));
  const name = stops.data?.find((s) => s.code === code)?.name ?? "";
  const alerts = useMemo(() => rankForStop(all, name).near, [all, name]);
  const cascade = useFirstShow(`home-alert:${code}`);
  if (!alerts.length) return null;
  const hit = sorted.filter((r) => alerts.some((a) => a.routeIds.includes(r.id)));
  return (
    <Link to={{ pathname: "/", search: `?${createSearchParams({ arret: code })}` }} className="home-alert" data-cascade={cascade || undefined}>
      <WarnIcon />
      <span className="home-alert-text">
        <span className="home-alert-title">
          {alerts.length === 1 ? alerts[0].title : t("alerts.count", { count: alerts.length })}
        </span>
        <span className="home-alert-sub">
          {name}
          {hit.slice(0, 6).map((r) => (
            <LineBadge
              key={r.id}
              name={badgeText(r.shortName, r.id.split(":")[0], r.type, r.mode)}
              color={r.color || "888888"}
              textColor={r.textColor || "FFFFFF"}
              shape={shapeFor(r, rules.data)}
              size={18}
            />
          ))}
        </span>
      </span>
      <ChevronIcon size={16} />
    </Link>
  );
}
