import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { usePageSetup } from "../hooks/usePageSetup";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { useBigStops, useStops, useStopsRoutes } from "../hooks/useNetwork";
import { StopLineBadges } from "../components/StopLineBadges";
import { usePlaces } from "../hooks/usePlaces";
import { useLocate } from "../hooks/useLocate";
import { useFavorites } from "../store/favorites";
import { useFlip } from "../hooks/useFlip";
import { useRecents } from "../store/recents";
import { usePosition } from "../store/position";
import { useTrip } from "../store/trip";
import { BottomSheet } from "../components/BottomSheet";
import { CalendarIcon, ChevronIcon, ClockIcon, CloseIcon, HouseIcon, LocateIcon, PinIcon, PlaceIcon, StarIcon, SwapIcon } from "../components/Icons";
import { DateSheet, TimeSheet } from "../components/DateTimeSheets";
import { clockOf, nowWall } from "../lib/timetable";
import { useNowSeconds } from "../hooks/useDepartures";
import { fold, queryWords, searchStops } from "../lib/search";
import { TripList } from "../components/TripList";
import { TripDetail, type OtherWay } from "../components/TripDetail";
import { FollowView } from "../components/FollowView";
import { unlockSound } from "../lib/getOffAlert";
import { useModeTrip, useTrips, type OtherMode } from "../hooks/useTrips";
import { pointLabel, townsByStopName, type TripPoint } from "../lib/places";
import type { Cluster } from "../api/types";

type Field = "from" | "to";
type Selected = number | OtherMode;
const PARAM: Record<OtherMode, string> = { bike: "velo", walk: "pied" };

const stopPoint = (s: Cluster): TripPoint => ({ kind: "stop", code: s.code, name: s.name, town: s.city, lat: s.lat, lon: s.lon });

/**
 * Itinéraire. Like Carte: the map stays behind,
 * this is the sheet over it (phone) or the panel (computer). Part 1: choosing From and To.
 */
export function RouteScreen() {
  const { t } = useTranslation();
  usePageSetup(t("route.title"));
  const desktop = useIsDesktop();
  const to = useTrip((s) => s.to);
  // Opening the tab with no destination yet: straight to "Vers où ?".
  const [editing, setEditing] = useState<Field | null>(() => (to ? null : "to"));
  // A trip opened from the list: ?trajet=N, so the back button returns to the list.
  const { search } = useLocation();
  const query = new URLSearchParams(search);
  const param = query.get("trajet");
  // "Démarrer": ?suivi=1 follows the trip frozen in the store; a reload forgets it.
  const following = useTrip((s) => s.following);
  const follow = query.get("suivi") === "1" && !!following;
  // Remembered for the tab bar: coming back to the tab reopens this (follow, a trip, the list).
  const setLastSearch = useTrip((s) => s.setLastSearch);
  useEffect(() => setLastSearch(search), [search, setLastSearch]);
  // A trip of the list (?trajet=0), or the best one by bike / on foot (?trajet=velo|pied, the "Ou" line).
  const selected: Selected | null =
    param !== null && /^\d$/.test(param) ? Number(param) : param === "velo" ? "bike" : param === "pied" ? "walk" : null;
  // Large from the first tap in a field until a trip opens, a finger lowers it or the tab changes
  // (up while picking, down after each pick, was a yo-yo with two fields).
  // The "Vers où ?" list on opening keeps the app's height (I1). Each tap in a field is a new
  // moment, so the keyboard always gets a large sheet, even after a finger lowered it.
  const [raised, setRaised] = useState(0);
  if (raised && selected !== null) setRaised(0);
  const tall = raised > 0;

  const panel = (
    <RoutePanel
      editing={editing}
      setEditing={setEditing}
      selected={selected}
      follow={follow}
      onFieldFocus={() => setRaised((n) => n + 1)}
    />
  );
  if (desktop) return <div className="panel-body">{panel}</div>;
  return (
    <div className="map-screen">
      <BottomSheet
        label={t("route.title")}
        expandLabel={t("sheet.expand")}
        collapseLabel={t("sheet.collapse")}
        // Typing From / To and an opened trip: large (a trip: only as tall as its steps); Démarrer: medium, the map follows you above it; the list: the app's one height.
        auto={
          follow ? { snap: 1, key: "follow" } : tall ? { snap: 2, key: `search-${raised}` } : selected !== null ? { snap: 2, key: "trip", fit: true } : null
        }
      >
        {panel}
      </BottomSheet>
    </div>
  );
}

/** A From / To search field. */
const isField = (el: EventTarget | null) => el instanceof HTMLInputElement && el.type === "search";

function RoutePanel({
  editing,
  setEditing,
  selected,
  follow,
  onFieldFocus,
}: {
  editing: Field | null;
  setEditing: (f: Field | null) => void;
  selected: Selected | null;
  follow: boolean;
  /** A From / To field got the focus (the keyboard is up). */
  onFieldFocus?: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { from, to, setFrom, setTo, swap } = useTrip();
  const addRecent = useRecents((s) => s.add);
  const stops = useStops();
  const towns = useMemo(() => townsByStopName(stops.data ?? []), [stops.data]);
  const label = (p: TripPoint | null) => (p ? pointLabel(p, t("route.me"), towns) : "");
  const { trips } = useTrips(from, to);
  // Asked with the transit search (the "Ou" line), so the trip sheet has them at once.
  const both = !!from && !!to;
  const byBike = useModeTrip(from, to, "bike", both);
  const onFoot = useModeTrip(from, to, "walk", both);
  const open =
    selected === null || editing ? undefined : selected === "bike" ? byBike : selected === "walk" ? onFoot : trips?.[selected];
  const openTrip = (s: Selected) => navigate({ search: `?trajet=${typeof s === "number" ? s : PARAM[s]}` }, { replace: selected !== null });
  // The other ways to go, for the trip sheet's "Ou" line: never the way shown.
  const others: OtherWay[] = [];
  const best = trips?.find((x) => !x.walkOnly);
  if (selected !== null && typeof selected !== "number" && best) others.push({ mode: "transit", minutes: best.minutes, onOpen: () => openTrip(0) });
  if (selected !== "bike" && byBike) others.push({ mode: "bike", minutes: byBike.minutes, onOpen: () => openTrip("bike") });
  if (selected !== "walk" && onFoot && !open?.walkOnly) others.push({ mode: "walk", minutes: onFoot.minutes, onOpen: () => openTrip("walk") });
  const position = usePosition((s) => s.position);
  const { locate, locating, message, setMessage } = useLocate();
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const inputs = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };
  // ⇅ turns the two fields over like a card, top to bottom since they are stacked.
  const { ref: fieldsCard, flip } = useFlip<HTMLDivElement>(900, "X");
  // The ⇅ button moves like Horaires' direction pill: it turns over with
  // the fields and its arrows turn half a turn further on each tap (never back).
  const { ref: swapButton, flip: flipSwap } = useFlip<HTMLButtonElement>(700, "X");
  const [swapTurns, setSwapTurns] = useState(0);
  // ✕ on a chosen place: empty that end and search again, with the favourites and recents
  // (a destination set by "Y aller" could not be removed).
  const clearPoint = (field: Field) => {
    (field === "from" ? setFrom : setTo)(null);
    setQuery("");
    setEditing(field);
    inputs[field].current?.focus();
  };

  const start = (field: Field) => {
    setEditing(field);
    setQuery("");
  };
  // Ending a search goes back to the screen's resting state: with no destination yet, that is
  // the "Vers où ?" list with the favourites, never an empty sheet (tapping
  // the Itinéraire tab again blurred the field and the favourites vanished).
  const stop = () => {
    setEditing(to ? null : "to");
    setQuery("");
  };

  const choose = (p: TripPoint) => {
    const field = editing ?? "to";
    // Blur first: its onBlur may end the search; the lines below have the last word.
    inputs[field].current?.blur();
    (field === "from" ? setFrom : setTo)(p);
    if (field === "to") addRecent(p);
    setEditing(field === "to" || to ? null : "to");
    setQuery("");
  };

  // "Ma position" is asked for only when a search starts: both ends chosen,
  // however they were chosen (typing, ⇅, "Y aller" on a stop). Once per pair; refused → the
  // field showing "Ma position" opens to type a place instead.
  const meAt: Field | null = from?.kind === "me" ? "from" : to?.kind === "me" ? "to" : null;
  const needsMe = !!from && !!to && !!meAt && !position;
  const asked = useRef<string | null>(null);
  const pair = JSON.stringify([from, to]);
  useEffect(() => {
    if (!needsMe || !meAt || asked.current === pair) return;
    asked.current = pair;
    locate({ recenter: false, onDone: (pos) => !pos && start(meAt) });
  }, [needsMe, meAt, pair, locate]); // eslint-disable-line react-hooks/exhaustive-deps -- `start` only sets state

  // "Position refusée" is about "Ma position": gone once neither end uses it.
  useEffect(() => {
    if (!meAt) setMessage(null);
  }, [meAt, setMessage]);

  const following = useTrip((s) => s.following);
  const setFollowing = useTrip((s) => s.setFollowing);
  // Arrêter: back to the trip (the history step Démarrer added, or the same URL without ?suivi).
  const back = () => {
    const q = new URLSearchParams(search);
    q.delete("suivi");
    if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1);
    else navigate({ search: `?${q}` }, { replace: true });
  };
  if (follow && following) {
    return (
      <div className="route-panel">
        <h1 className="sr-only">{t("route.title")}</h1>
        <FollowView
          trip={following}
          fromLabel={label(from)}
          toLabel={label(to)}
          onStop={() => {
            setFollowing(null);
            back();
          }}
          onReplan={() => {
            // 5A: from where you are now to the same place, leaving now.
            setFollowing(null);
            setFrom({ kind: "me" });
            useTrip.getState().setWhen({ kind: "now" });
            navigate("/itineraire");
          }}
        />
      </div>
    );
  }

  if (open) {
    return (
      <div className="route-panel">
        <h1 className="sr-only" tabIndex={-1}>
          {t("route.title")}
        </h1>
        <TripDetail
          trip={open}
          fromLabel={label(from)}
          toLabel={label(to)}
          others={others}
          onStart={() => {
            // The tap unlocks the "get off now" sound (Safari) and asks for the position.
            unlockSound();
            setFollowing(open);
            navigate({ search: `${search}&suivi=1` });
          }}
          onBack={() =>
            (window.history.state as { idx?: number } | null)?.idx
              ? navigate(-1)
              : navigate("/itineraire", { replace: true })
          }
        />
      </div>
    );
  }

  return (
    <div
      ref={panel}
      className="route-panel"
      onFocus={(e) => {
        // Moving from one field to the other is the same moment: no new one.
        if (isField(e.target) && !isField(e.relatedTarget)) onFieldFocus?.();
      }}
      onBlur={(e) => {
        if (!editing) return;
        const to = e.relatedTarget as Node | null;
        if (to && panel.current?.contains(to)) return; // moving to a result or the other field
        // The keyboard closed (its search key, or iOS's ✓ above it): nothing gets the focus.
        // Both keys do the same. Focus going elsewhere ends the search.
        // Closing the keyboard keeps the search open even when empty, so the
        // favourites and recents stay there for the field being edited ("D'où ?" too).
        if (!to) return;
        stop();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && editing) {
          inputs[editing].current?.blur();
          stop();
        }
        // The keyboard's search key: hide the keyboard, keep the search (see onBlur).
        if (e.key === "Enter" && editing && e.target === inputs[editing].current) {
          e.preventDefault();
          inputs[editing].current?.blur();
        }
      }}
    >
      {/* One layout at every sheet height: growing the sheet only shows more.
          No visible title, like Carte and Horaires: the tab bar says it. */}
      <h1 className="sr-only" tabIndex={-1}>
        {t("route.title")}
      </h1>

      <div className="route-ends" data-sheet-sticky="">
        <span className="route-ends-rail" aria-hidden="true">
          <span className="route-ends-from" />
          <span className="route-ends-dots" />
          <PinIcon size={15} />
        </span>
        <div className="route-fields" ref={fieldsCard}>
          {(["from", "to"] as const).map((field) => (
            <PointField
              key={field}
              field={field}
              point={field === "from" ? from : to}
              label={label(field === "from" ? from : to)}
              editing={editing === field}
              query={query}
              inputRef={inputs[field]}
              onStart={() => start(field)}
              onQuery={setQuery}
              onClear={() => clearPoint(field)}
            />
          ))}
        </div>
        <button
          type="button"
          ref={swapButton}
          className="icon-button soft route-swap"
          aria-label={t("route.swap")}
          disabled={!from && !to}
          onClick={() => {
            setSwapTurns((n) => n + 1);
            flipSwap(() => {});
            flip(() => {
              swap();
              // The end left empty is the one to fill: edit it, so "Ma position" moved to the
              // other end stays there (it was replaced by the next pick).
              const { from: f, to: t } = useTrip.getState();
              setEditing(!f ? "from" : !t ? "to" : null);
              setQuery("");
            });
          }}
        >
          <span className="route-swap-icon" style={{ transform: `rotate(${swapTurns * 180}deg)` }} aria-hidden="true">
            <SwapIcon size={20} />
          </span>
        </button>
      </div>

      <TripOptions />

      <p className="route-status" role="status" hidden={!message}>
        {message}
      </p>

      {!editing && (
        <TripList
          onOpen={(i) => navigate({ search: `?trajet=${i}` })}
        />
      )}

      {editing && (
        <PointResults
          query={query}
          other={editing === "from" ? to : from}
          current={editing === "from" ? from : to}
          onChoose={choose}
        />
      )}
      {locating && <span className="sr-only">{t("map.locating")}</span>}
    </div>
  );
}

function PointField({
  field,
  point,
  editing,
  query,
  inputRef,
  onStart,
  onQuery,
  onClear,
  label,
}: {
  field: Field;
  point: TripPoint | null;
  label: string;
  editing: boolean;
  query: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onStart: () => void;
  onQuery: (q: string) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const me = point?.kind === "me" && !editing;
  const shown = editing ? query : label;
  return (
    <div className="search-field route-field" data-me={me || undefined} data-editing={editing || undefined}>
      <label htmlFor={id} className="sr-only">
        {t(field === "from" ? "route.from" : "route.to")}
      </label>
      {me && <LocateIcon size={16} />}
      <input
        ref={inputRef}
        id={id}
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        placeholder={t(field === "from" ? "route.fromEmpty" : "route.toEmpty")}
        value={shown}
        onFocus={() => {
          if (!editing) onStart();
        }}
        onChange={(e) => onQuery(e.target.value)}
      />
      {/* Typed text: ✕ erases it. A chosen place (not "Ma position", the default): ✕ removes it. */}
      {((editing && query) || (!editing && point && point.kind !== "me")) && (
        <button
          type="button"
          className="search-clear"
          aria-label={t(editing ? "route.clear" : field === "from" ? "route.clearFrom" : "route.clearTo")}
          onClick={() => {
            if (editing) {
              onQuery("");
              inputRef.current?.focus();
            } else onClear();
          }}
        >
          <CloseIcon size={16} />
        </button>
      )}
    </div>
  );
}

function PointResults({
  query,
  other,
  current,
  onChoose,
}: {
  query: string;
  other: TripPoint | null;
  current: TripPoint | null;
  onChoose: (p: TripPoint) => void;
}) {
  const { t } = useTranslation();
  const stops = useStops();
  const favouriteCodes = useFavorites((s) => s.stops);
  const recentPlaces = useRecents((s) => s.places);
  const deferred = useDeferredValue(query);
  const typed = deferred.trim() !== "";
  const places = usePlaces(typed ? deferred : "");
  const favId = useId();
  const recentId = useId();
  const bigId = useId();
  const stopsId = useId();
  const placesId = useId();

  const favourites = useMemo(() => {
    const byCode = new Map((stops.data ?? []).map((s) => [s.code, s]));
    return favouriteCodes.flatMap((c) => (byCode.has(c) ? [byCode.get(c)!] : []));
  }, [stops.data, favouriteCodes]);

  // Typed: only what matches; a favourite that matches comes first, with its ★.
  const stopHits = useMemo(() => {
    if (!typed || !stops.data) return [];
    const fav = new Set(favouriteCodes);
    // Favourites first; then stops where every typed word is a whole word of the name or town
    // ("voiron" → Voiron, not "Catane (dir. Voironnais)"); then the Grenoble area before a far
    // match ("biblio" → Université – Bibliothèques, not "Bibliothèque, Mizoën").
    const q = queryWords(deferred);
    const whole = (c: Cluster) => {
      const words = new Set(fold(`${c.name} ${c.city}`).split(" "));
      return q.every((w) => words.has(w)) ? 0 : 1;
    };
    const area = (c: Cluster) => (c.epci === "LaMetro" ? 0 : 1);
    return searchStops(stops.data, deferred, 12)
      .map((h) => h.stop)
      .sort((a, b) => Number(fav.has(b.code)) - Number(fav.has(a.code)) || whole(a) - whole(b) || area(a) - area(b))
      .slice(0, 5);
  }, [typed, stops.data, deferred, favouriteCodes]);

  const offerMe = current?.kind !== "me" && other?.kind !== "me";
  // Last destinations, minus those already listed as favourites (audit L2).
  const recents = recentPlaces.filter((p) => !(p.kind === "stop" && favouriteCodes.includes(p.code)));
  // Nothing of yours yet: the stops with the most lines instead of an empty list (replaces the grey "will show here" line).
  const nothingYet = favourites.length === 0 && recents.length === 0;
  const big = useBigStops(nothingYet && !typed);
  const bigStops = useMemo(() => {
    const byCode = new Map((stops.data ?? []).map((s) => [s.code, s]));
    return (big.data ?? []).flatMap((c) => (byCode.has(c) ? [byCode.get(c)!] : []));
  }, [big.data, stops.data]);

  if (!typed) {
    return (
      <div className="route-results" onMouseDown={keepFocus}>
        {offerMe && (
          <ul className="result-list">
            <li>
              <button type="button" className="result" onClick={() => onChoose({ kind: "me" })}>
                <span className="result-icon route-me">
                  <LocateIcon size={18} />
                </span>
                <span className="result-text">
                  <span className="result-name">{t("route.me")}</span>
                </span>
              </button>
            </li>
          </ul>
        )}
        {favourites.length > 0 && (
          <section aria-labelledby={favId}>
            <h2 id={favId} className="section-title">
              {t("route.favourites")}
            </h2>
            <PointList points={favourites.map(stopPoint)} starred={new Set(favouriteCodes)} onChoose={onChoose} />
          </section>
        )}
        {recents.length > 0 && (
          <section aria-labelledby={recentId}>
            <h2 id={recentId} className="section-title">
              {t("route.recents")}
            </h2>
            <PointList points={recents} starred={new Set()} onChoose={onChoose} recent />
          </section>
        )}
        {nothingYet && bigStops.length > 0 && (
          <section aria-labelledby={bigId}>
            <h2 id={bigId} className="section-title">
              {t("route.mainStops")}
            </h2>
            <PointList points={bigStops.map(stopPoint)} starred={new Set()} onChoose={onChoose} />
          </section>
        )}
      </div>
    );
  }

  const total = stopHits.length + places.places.length;
  const busy = stops.isLoading || places.loading;
  return (
    <div className="route-results" onMouseDown={keepFocus}>
      <p className="sr-only" role="status">
        {busy ? t("route.searching") : total ? t("route.count", { n: total }) : t("route.none", { q: deferred.trim() })}
      </p>
      {!busy && total === 0 && (
        <p className="search-empty" aria-hidden="true">
          {t("route.none", { q: deferred.trim() })}
        </p>
      )}
      {stopHits.length > 0 && (
        <section aria-labelledby={stopsId}>
          <h2 id={stopsId} className="section-title">
            {t("route.stops")}
          </h2>
          <PointList points={stopHits.map(stopPoint)} starred={new Set(favouriteCodes)} onChoose={onChoose} />
        </section>
      )}
      {places.places.length > 0 && (
        <section aria-labelledby={placesId}>
          <h2 id={placesId} className="section-title">
            {t("route.places")}
          </h2>
          <PointList points={places.places} starred={new Set()} onChoose={onChoose} />
        </section>
      )}
      {places.error && <p className="muted route-note">{t("route.placesError")}</p>}
    </div>
  );
}

/**
 * Pressing a result must not take the focus from the field first: Safari doesn't focus buttons,
 * so the field's blur would close the list before the tap lands.
 */
const keepFocus = (e: MouseEvent) => e.preventDefault();

function PointList({
  points,
  starred,
  onChoose,
  recent = false,
}: {
  points: TripPoint[];
  starred: Set<string>;
  onChoose: (p: TripPoint) => void;
  /** Recent destinations: a clock instead of the kind's icon. */
  recent?: boolean;
}) {
  const codes = useMemo(() => points.flatMap((p) => (p.kind === "stop" ? [p.code] : [])), [points]);
  const stopRoutes = useStopsRoutes(codes);
  return (
    <ul className="result-list">
      {points.map((p) => {
        if (p.kind === "me") return null;
        const key = p.kind === "stop" ? p.code : p.id;
        const icon = recent ? (
          <ClockIcon size={18} />
        ) : p.kind === "stop" ? (
            starred.has(p.code) ? <StarIcon size={18} filled /> : <PinIcon size={18} />
          ) : p.kind === "place" ? (
            <PlaceIcon size={18} />
          ) : (
            <HouseIcon size={18} />
          );
        return (
          <li key={key}>
            <button type="button" className="result" onClick={() => onChoose(p)}>
              <span className="result-icon">{icon}</span>
              <span className="result-text">
                <span className="result-name">{p.name}</span>
                {p.town && (
                  <span className="result-city">
                    <span className="sr-only">, </span>
                    {p.town}
                  </span>
                )}
                {p.kind === "stop" && <StopLineBadges routes={stopRoutes.get(p.code)} />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const dayLabel = (lang: string, date: string) =>
  new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`)
  );

/**
 * When and how: the timetable's date and hour buttons and nothing else
 * big. Départ / Arrivée and "Maintenant" live in the hour picker; the field reads "Départ 16:23"
 * (live while it's now) or "Arrivée 08:00". Bike and walk: the trip sheet's "Ou" line.
 */
function TripOptions() {
  const { t, i18n } = useTranslation();
  const { when, setWhen } = useTrip();
  const [picker, setPicker] = useState<"date" | "hour" | null>(null);
  useNowSeconds(30_000); // keeps "Départ 16:23" on the clock while it's now
  const today = nowWall();
  const at = when.kind === "now" ? { date: today.date, minutes: today.minutes } : when;
  const kind = when.kind === "arrive" ? "arrive" : "depart";
  const time = clockOf(at.minutes * 60);
  return (
    <div className="route-options">
      <div className="when route-when">
        <button type="button" className="when-date" aria-haspopup="dialog" onClick={() => setPicker("date")}>
          <CalendarIcon size={16} />
          <span className="sr-only">{t("route.date")} : </span>
          <span className="when-text">{dayLabel(i18n.language, at.date)}</span>
          <ChevronIcon size={16} />
        </button>
        <button type="button" className="when-date route-hour" aria-haspopup="dialog" onClick={() => setPicker("hour")}>
          <ClockIcon size={16} />
          <span className="sr-only">{t("route.hour")} : </span>
          <span className="when-text">{t(kind === "arrive" ? "route.hourArrive" : "route.hourDepart", { time })}</span>
          <ChevronIcon size={16} />
        </button>
      </div>
      <DateSheet
        open={picker === "date"}
        value={at.date}
        today={today.date}
        onClose={() => setPicker(null)}
        onPick={(date) => setWhen({ kind, date, minutes: at.minutes })}
      />
      <TimeSheet
        open={picker === "hour"}
        value={at.minutes}
        onClose={() => setPicker(null)}
        onPick={() => undefined}
        trip={{
          kind,
          isNow: when.kind === "now",
          onPick: (minutes, k) => setWhen({ kind: k, date: at.date, minutes }),
          onNow: () => setWhen({ kind: "now" }),
        }}
      />
    </div>
  );
}
