import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { SkeletonRows } from "../components/Skeleton";
import { usePageSetup } from "../hooks/usePageSetup";
import { useRoutes, useShapeRules } from "../hooks/useNetwork";
import { useReloadWhenBack } from "../hooks/useRetryWhenBack";
import { useDisruptions } from "../hooks/useDisruptions";
import { useDirectionNames, useTimetable } from "../hooks/useTimetable";
import { useFavorites } from "../store/favorites";
import { AlertMark, LineBadge } from "../components/LineBadge";
import { BackIcon, CalendarIcon, ChevronIcon, ClockIcon, CloseIcon, SearchIcon } from "../components/Icons";
import { DirectionSwitch } from "../components/DirectionSwitch";
import { LineHead } from "./LineSummary";
import { useFlip } from "../hooks/useFlip";
import { useSwipe } from "../hooks/useSwipe";
import { DateSheet, TimeSheet } from "../components/DateTimeSheets";
import { useNoService } from "../hooks/useRouteCalendar";
import { badgeText } from "../lib/lineBadge";
import { compareRoutes, shapeFor } from "../lib/lineGroups";
import { searchLines } from "../lib/search";
import { addDays, clockOf, fromWallMs, nowWall, timeAt, wallMs, type Wall } from "../lib/timetable";
import { fetchDayEnd, fetchDayStart, fetchLater, isNetworkTrouble } from "../api/client";
import type { Route } from "../api/types";

/** The badge of a line, in its official shape, with ⚠ when disrupted (also home's "Mes lignes"). */
export function Badge({ route, size }: { route: Route; size: number }) {
  const rules = useShapeRules();
  const disrupted = useDisruptions().has(route.id);
  return (
    <AlertMark on={disrupted}>
      <LineBadge
        name={badgeText(route.shortName, route.id.split(":")[0], route.type, route.mode)}
        color={route.color || "888888"}
        textColor={route.textColor || "FFFFFF"}
        shape={shapeFor(route, rules.data)}
        size={size}
      />
    </AlertMark>
  );
}

// Like the official app: a line opens its stops and next times first; "Fiche horaire" from there.
// Opened from here it stays in the Horaires tab, as a page.
const linePath = (id: string) => `/horaires/${encodeURIComponent(id)}`;

/** A line as a full row: badge, "La Poya ↔ L'Étoile", chevron (Mes lignes, search results). */
function LineRow({ route }: { route: Route }) {
  return (
    <Link className="line-row" to={linePath(route.id)}>
      <Badge route={route} size={34} />
      <span className="line-row-name">{route.longName.replace(/ \/ /g, " ↔ ")}</span>
      <ChevronIcon size={16} />
    </Link>
  );
}

// Sections of the picker: M réso lines by kind. Others are found by search.
const SECTIONS = [
  { key: "trams", types: ["TRAM"] },
  { key: "chrono", types: ["CHRONO", "CHRONO_PERI"] },
  { key: "proximo", types: ["PROXIMO"] },
  { key: "flexo", types: ["FLEXO"] },
] as const;

const ROUTE_KEYS = [["routes"]] as const;

/** Horaires tab, step 1: pick a line (search, my lines, every tram / Chrono / Proximo / Flexo). */
/**
 * The Horaires tab's list of lines: search, Mes lignes, then every line by kind. A page on a
 * computer; on a phone the sheet over the map (`HorairesScreen`).
 * `onSearchingChange`: the search field is in use (focused or typed), so the sheet goes large.
 */
export function ScheduleScreen({ onSearchingChange }: { onSearchingChange?: (searching: boolean) => void } = {}) {
  const { t } = useTranslation();
  usePageSetup(t("schedule.title"));
  const routes = useRoutes();
  // No line list for lack of network: it loads again by itself once the network is back.
  useReloadWhenBack(ROUTE_KEYS, routes.isError && isNetworkTrouble(routes.error));
  const favourites = useFavorites((s) => s.lines);
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const ids = { mine: useId(), results: useId() };

  const all = useMemo(() => [...(routes.data ?? [])].sort(compareRoutes), [routes.data]);
  const mine = all.filter((r) => favourites.includes(r.id));
  const hits = useMemo(() => (deferred.trim() ? searchLines(all, deferred, 12).map((h) => h.route) : []), [all, deferred]);
  const typed = query.trim() !== "";
  const [focused, setFocused] = useState(false);
  const searching = focused || typed;
  useEffect(() => onSearchingChange?.(searching), [searching, onSearchingChange]);
  useEffect(() => () => onSearchingChange?.(false), [onSearchingChange]);

  return (
    <div className="screen schedule">
      {/* No visible title in the map tabs' sheets (like Carte): the tab bar says
          where you are; screen readers still land on it. */}
      <h1 className="sr-only" tabIndex={-1}>
        {t("schedule.title")}
      </h1>

      {/* Pinned at the top of the phone sheet while the lines scroll. */}
      <div className="schedule-search-row" data-sheet-sticky="">
        <div className="search-field schedule-search">
          <SearchIcon size={16} />
          <input
            type="search"
            aria-label={t("schedule.search")}
            placeholder={t("schedule.search")}
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
          {typed && (
            <button type="button" className="search-clear" aria-label={t("search.clear")} onClick={() => setQuery("")}>
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      </div>

      {routes.isError && !routes.data && (
        <div className="stop-error">
          <p className="error-text" role="alert">{t("map.linesError")}</p>
          <button type="button" className="text-button" onClick={() => void routes.refetch()}>
            {t("stop.retry")}
          </button>
        </div>
      )}

      {typed ? (
        <section aria-labelledby={ids.results}>
          <h2 id={ids.results} className="section-title">
            {t("search.lines")}
          </h2>
          {hits.length ? (
            <ul className="line-rows">
              {hits.map((r) => (
                <li key={r.id}>
                  <LineRow route={r} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" role="status">
              {t("schedule.noLines", { q: query.trim() })}
            </p>
          )}
        </section>
      ) : (
        <>
          {mine.length > 0 && (
            <section aria-labelledby={ids.mine}>
              <h2 id={ids.mine} className="section-title">
                {t("schedule.mine")}
              </h2>
              <ul className="line-rows">
                {mine.map((r) => (
                  <li key={r.id}>
                    <LineRow route={r} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {SECTIONS.map(({ key, types }) => {
            const lines = all.filter((r) => (types as readonly string[]).includes(r.type));
            if (!lines.length) return null;
            return (
              <section key={key} aria-label={t(`schedule.${key}`)}>
                <h2 className="section-title" aria-hidden="true">
                  {t(`schedule.${key}`)}
                </h2>
                <ul className="badge-grid">
                  {lines.map((r) => (
                    <li key={r.id}>
                      <Link className="badge-link" to={linePath(r.id)}>
                        <Badge route={r} size={44} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}

const dayFormat = (lang: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { timeZone: "UTC", ...opts });
const dateOf = (date: string) => new Date(`${date}T12:00:00Z`);
const hhmm = (minutes: number) => clockOf(minutes * 60);


interface PanelProps {
  routeId: string;
  stopCode: string | null;
  /** Direction index, shared with the line screen (in the URL as &sens=). */
  dir: number;
  onDir: (dir: number) => void;
  /** Back to the line's stops (the pill that was "Fiche horaire" says "Arrêts" here). */
  onStops: () => void;
  /** A stop tapped in the table becomes the line's stop, here and on its stops view. */
  onStop: (stopCode: string) => void;
  onBack: () => void;
}

/**
 * "Fiche horaire", inside the line's sheet: stops × 3 departures from a chosen
 * day and time, your stop highlighted. Opened from the line screen, like the official app.
 */
export function TimetablePanel({ routeId, stopCode, dir, onDir, onStops, onStop, onBack }: PanelProps) {
  const { t, i18n } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  const { ref: card, flip } = useFlip<HTMLDivElement>();
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const [at, setAt] = useState<Wall>(nowWall);
  const [picker, setPicker] = useState<"date" | "hour" | null>(null);
  const table = useTimetable(routeId, at, 3);
  // Days the line doesn't run, greyed in the date picker (M's line calendar).
  const noService = useNoService(routeId);
  const dirs = table.data ?? [];
  const d = dirs[Math.min(dir, Math.max(0, dirs.length - 1))];
  const [openedAt] = useState(Date.now);
  const names = useDirectionNames(routeId, openedAt, dirs);

  // After the last departure M's page is the next day's (`fetchTimetable`): the fiche moves to that
  // day, from its first departure, so the date, the calendar and the hour say what the table shows
  // (it said today 22:29 above tomorrow's 05:33).
  useEffect(() => {
    if (!d?.date || d.date === at.date) return;
    const first = Math.min(...d.arrets.flatMap((a) => a.trips.map(timeAt)).filter((x): x is number => x !== null));
    if (Number.isFinite(first)) setAt({ date: d.date, minutes: Math.floor(first / 60) });
  }, [d, at.date]);

  const lang = i18n.language;
  const dateLabel = dayFormat(lang, { weekday: "short", day: "numeric", month: "short" }).format(dateOf(d?.date ?? at.date));
  const empty = d && d.arrets.every((a) => a.trips.every((x) => timeAt(x) === null));
  // Earlier: M's page before this one; on a day's first page M points back to itself, so the day
  // before's last departures instead.
  const goEarlier = () => {
    if (!d) return;
    if (d.prevTime && d.prevTime < wallMs(at)) {
      setAt(fromWallMs(d.prevTime));
      return;
    }
    void fetchDayEnd(routeId, addDays(at.date, -1), dirs.indexOf(d), 3)
      .then((w) => w && setAt(w))
      .catch(() => undefined);
  };
  // Later: M's next page; on a day's last page M points back to itself, so the next day's first
  // departures. M's next page can be empty on a past day (`fetchLater`): then the next day too.
  const goLater = () => {
    if (!d) return;
    if (d.nextTime && d.nextTime > wallMs(at)) {
      void fetchLater(routeId, d.nextTime, d.date ?? at.date, dirs.indexOf(d), 3)
        .then((w) => w && setAt(w))
        .catch(() => undefined);
      return;
    }
    void fetchDayStart(routeId, addDays(d.date ?? at.date, 1), dirs.indexOf(d), 3)
      .then((w) => w && setAt(w))
      .catch(() => undefined);
  };
  // Swipe the table sideways = ‹ ›: left later, right earlier.
  const swipe = useSwipe(card, {
    canEarlier: !!d,
    canLater: !!d,
    onEarlier: goEarlier,
    onLater: goLater,
  });

  return (
    <div className="timetable">
      {/* Same header as the line's stops; its pill switches back to them. */}
      <LineHead routeId={routeId} stops={d?.arrets.length} headingRef={heading} onBack={onBack}>
        <button type="button" className="soft-pill" onClick={onStops}>
          {t("line.stopsTab")}
        </button>
      </LineHead>

      <DirectionSwitch names={names} value={dirs.indexOf(d)} onChange={(i) => flip(() => onDir(i))} />

      {/* Date and hour: each opens its own small sheet in the app's style,
          calendar or wheel. ‹ › page earlier / later inside the hour field. */}
      <div className="when">
        <button type="button" className="when-date" aria-haspopup="dialog" onClick={() => setPicker("date")}>
          <CalendarIcon size={16} />
          <span className="sr-only">{t("schedule.date")} : </span>
          <span className="when-text">{dateLabel}</span>
          <ChevronIcon size={16} />
        </button>
        <div className="when-hour">
          <button
            type="button"
            aria-label={t("schedule.earlier")}
            disabled={!d}
            onClick={goEarlier}
          >
            <BackIcon size={20} />
          </button>
          <button type="button" className="when-hour-value" aria-haspopup="dialog" onClick={() => setPicker("hour")}>
            <ClockIcon size={16} />
            <span className="sr-only">{t("schedule.hour")} : </span>
            {hhmm(at.minutes)}
          </button>
          <button
            type="button"
            aria-label={t("schedule.later")}
            disabled={!d}
            onClick={goLater}
          >
            <ChevronIcon size={20} />
          </button>
        </div>
      </div>
      <DateSheet
        open={picker === "date"}
        value={at.date}
        today={nowWall().date}
        noService={noService}
        onClose={() => setPicker(null)}
        onPick={(date) => setAt({ ...at, date })}
      />
      <TimeSheet
        open={picker === "hour"}
        value={at.minutes}
        onClose={() => setPicker(null)}
        onPick={(minutes) => setAt({ ...at, minutes })}
      />

      {table.isLoading && <SkeletonRows kind="table" count={8} label={t("line.loading")} />}
      {table.isError && !table.data && (
        <div className="stop-error">
          <p className="error-text" role="alert">{t("line.error")}</p>
          <button type="button" className="text-button" onClick={() => void table.refetch()}>
            {t("stop.retry")}
          </button>
        </div>
      )}
      {empty && <p className="muted">{t("schedule.noTrips")}</p>}

      {d && !empty && (
        <div ref={card} className="table-card" aria-busy={table.isFetching} {...swipe}>
          <table className="times-table">
            <caption className="sr-only">
              {t("schedule.tableLabel")} · {dateLabel} {hhmm(at.minutes)}
            </caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">{t("schedule.stop")}</th>
                {[1, 2, 3].map((n) => (
                  <th key={n} scope="col">
                    {t("schedule.departure", { n })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.arrets.map((a, i) => (
                // The whole row takes a tap; its button is what keyboards and screen readers use.
                <tr
                  key={`${a.stopId}-${i}`}
                  data-here={a.parentStation.code === stopCode || undefined}
                  onClick={() => onStop(a.parentStation.code)}
                >
                  <th scope="row">
                    <button
                      type="button"
                      className="times-stop"
                      aria-current={a.parentStation.code === stopCode ? "location" : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        onStop(a.parentStation.code);
                      }}
                    >
                      {a.name}
                    </button>
                  </th>
                  {[0, 1, 2].map((k) => {
                    const s = timeAt(a.trips[k]);
                    return <td key={k}>{s === null ? "–" : clockOf(s)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

    </div>
  );
}
