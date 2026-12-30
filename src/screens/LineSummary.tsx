import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SkeletonRows } from "../components/Skeleton";
import { useRoutes, useShapeRules, useStops } from "../hooks/useNetwork";
import { useServiceToday } from "../hooks/useRouteCalendar";
import { useDepartures, useNowSeconds } from "../hooks/useDepartures";
import { useDirectionNames, useLineTimetable, useNextTrip } from "../hooks/useTimetable";
import { useFlip } from "../hooks/useFlip";
import { useLongTitle } from "../hooks/useLongTitle";
import { useDisruptionsFor } from "../hooks/useDisruptions";
import { useFavorites } from "../store/favorites";
import { BackIcon, ClockIcon, MoonIcon } from "../components/Icons";
import { StarButton } from "../components/StarButton";
import { LineBadge } from "../components/LineBadge";
import { AlertList } from "../components/StopAlerts";
import { DirectionSwitch } from "../components/DirectionSwitch";
import { Wait } from "../components/Departures";
import { badgeText } from "../lib/lineBadge";
import { revealInSheet } from "../lib/sheetReveal";
import { cableStations, isCableCar } from "../lib/cableCar";
import { lineKind, lineName } from "../lib/lineLinks";
import { shapeFor } from "../lib/lineGroups";
import { clockOf, daysBetween, nextTimesPerStop, timeAt, wallAt } from "../lib/timetable";
import type { DepartureTime } from "../lib/departures";
import type { TimetableDirection } from "../api/types";

interface Props {
  routeId: string;
  /** The stop we came from: highlighted, with its real-time next departures. */
  stopCode: string | null;
  /** Destination of the row we came from, to open on the right direction. */
  towards: string | null;
  /** Direction chosen by the user (URL &sens=), or null to pick it from `towards`. */
  dir: number | null;
  onDir: (dir: number) => void;
  /** Open the "Fiche horaire" for this direction, in the same sheet. */
  onFiche: (dir: number) => void;
  /** A stop tapped on the rail becomes the line's highlighted stop, on this direction. */
  onStop: (stopCode: string, dir: number) => void;
  onBack: () => void;
}

/** The direction whose stops after `stopCode` include `towards` (also finds short-turns). */
function directionIndex(dirs: TimetableDirection[], stopCode: string | null, towards: string | null): number {
  if (!towards) return 0;
  const i = dirs.findIndex((d) => {
    const from = stopCode ? d.arrets.findIndex((a) => a.parentStation.code === stopCode) : 0;
    return from >= 0 && d.arrets.slice(from + 1).some((a) => a.name === towards);
  });
  return Math.max(0, i);
}

/**
 * Line screen (§1i): badge, name, number of stops, "Horaires", ☆; direction
 * toggle; disruptions; a long rail with every stop and its next 2 times. Timetable times
 * everywhere (one request), real time only at the stop we came from (§1h option C).
 */
export function LineSummary({ routeId, stopCode, towards, dir, onDir, onFiche, onStop, onBack }: Props) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  const routes = useRoutes();
  const route = routes.data?.find((r) => r.id === routeId);
  const now = useNowSeconds();
  const nowMs = now * 1000;
  const table = useLineTimetable(routeId, nowMs);
  const dirs = table.data ?? [];
  const current = Math.min(dir ?? directionIndex(dirs, stopCode, towards), Math.max(0, dirs.length - 1));
  // M's cable car timetable names no stop: that page shows its two stations instead, from the
  // first render (no empty direction row or button while the timetable loads).
  const cable = isCableCar(routeId) && !dirs.some((x) => x.arrets.length > 0);
  const allStops = useStops().data;
  const stations = cable ? cableStations(allStops) : [];
  const d = cable ? undefined : dirs[current];
  const names = useDirectionNames(routeId, nowMs, dirs);
  const alerts = useDisruptionsFor([routeId]);
  const { ref: rail, flip } = useFlip<HTMLOListElement>();
  // The direction tapped while its card flip runs (it lands 150 ms later): "Fiche horaire" tapped
  // meanwhile opens that direction, not the old one (flaky e2e). Kept until the screen
  // shows it, not just until the URL is written: a tap before React re-renders still sees the old
  // `current` (13 of 40 runs under load).
  const pendingDir = useRef<number | null>(null);
  useEffect(() => {
    if (pendingDir.current === current) pendingDir.current = null;
  }, [current]);

  useEffect(() => {
    heading.current?.focus();
  }, [routeId]);

  const wall = wallAt(nowMs);
  // Seconds are counted from midnight of the day M was asked about (yesterday just after midnight).
  const shift = daysBetween(table.baseDate, wall.date) * 86_400;
  const midnight = now - wall.seconds - shift;
  const nowInBase = wall.seconds + shift;
  const times = useMemo(() => (d ? nextTimesPerStop(d, nowInBase, 2) : []), [d, nowInBase]);
  // Nothing left anywhere in this direction: say so at the top, with when it starts again.
  const ended = !!d && times.every((x) => x.length === 0);
  const next = useNextTrip(routeId, ended, nowMs);
  const nextDir = next.data?.[current];
  const fromIdx = Math.max(0, nextDir?.arrets.findIndex((a) => a.parentStation.code === stopCode) ?? 0);
  const restart = nextDir ? timeAt(nextDir.arrets[fromIdx]?.trips[0]) : null;
  const night = wall.minutes >= 20 * 60 || wall.minutes < 4 * 60;

  // Real time at the selected stop: its rows on this line going somewhere further down the rail.
  const live = useDepartures(cable ? null : stopCode, 2);
  const liveTimes = useMemo((): DepartureTime[] | null => {
    if (!d || !stopCode || !live.rows) return null;
    const from = d.arrets.findIndex((a) => a.parentStation.code === stopCode);
    if (from < 0) return null;
    const ahead = new Set(d.arrets.slice(from + 1).map((a) => a.name));
    return live.rows
      .filter((r) => r.routeId === routeId && ahead.has(r.headsign))
      .flatMap((r) => r.times)
      .sort((a, b) => a.at - b.at)
      .slice(0, 2);
  }, [d, stopCode, live.rows, routeId]);

  // The full rail, opened on your stop: the header stays pinned and
  // your stop comes right under it when it isn't in view; the stops before it are a scroll up.
  // At once on opening, smoothly after (a stop tapped on the map); a stop already in view stays.
  const opened = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!d || !stopCode) return;
    const row = rail.current?.querySelector("[data-sheet-anchor]") ?? null;
    revealInSheet(row, { smooth: opened.current === routeId, onlyIfHidden: true });
    opened.current = routeId;
  }, [d, routeId, stopCode, current, rail]);

  return (
    <div className="line-summary">
      {/* The header and the line's disruptions stay pinned while the rail scrolls to your stop
          (a scroll must never hide an alert). */}
      <div className="line-top" data-sheet-sticky="">
        <LineHead routeId={routeId} stops={cable ? stations.length || undefined : d?.arrets.length} headingRef={heading} onBack={onBack}>
          {!cable && (
            <button type="button" className="soft-pill" onClick={() => onFiche(pendingDir.current ?? current)}>
              {t("line.timetable")}
            </button>
          )}
        </LineHead>
        {route && <AlertList alerts={alerts} routes={[route]} />}
      </div>

      {cable ? (
        <CableStations routeId={routeId} colour={route?.color} stopCode={stopCode} onStop={(code) => onStop(code, 0)} />
      ) : (
        <DirectionSwitch
          names={names}
          value={current}
          onChange={(i) => {
            pendingDir.current = i;
            flip(() => onDir(i));
          }}
        />
      )}

      {!cable && table.isLoading && <SkeletonRows kind="rail" count={8} label={t("line.loading")} />}
      {!cable && table.isError && !table.data && (
        <div className="stop-error">
          <p className="error-text" role="alert">{t("line.error")}</p>
          <button type="button" className="text-button" onClick={() => void table.refetch()}>
            {t("stop.retry")}
          </button>
        </div>
      )}

      {d && ended && (
        <div className="line-ended" role="status">
          {night ? <MoonIcon size={20} /> : <ClockIcon size={20} />}
          <span>
            <strong>{t(night ? "line.endedNight" : "line.endedNow")}</strong>
            {restart !== null && (
              <span className="muted">
                {/* "demain" when M's first trips are the next day's (`fetchTimetable`). */}
                {t(night ? (nextDir?.date ? "line.resumesTomorrow" : "line.resumes") : nextDir?.date ? "line.nextAtTomorrow" : "line.nextAt", {
                  time: clockOf(restart),
                })}
              </span>
            )}
          </span>
        </div>
      )}

      {d && (
        <ol
          ref={rail}
          className="rail"
          aria-label={t("line.stopsList")}
          style={{ ["--line-colour" as string]: `#${route?.color || "888888"}` }}
        >
          {d.arrets.map((a, i) => {
            const here = a.parentStation.code === stopCode;
            const planned = times[i].map((s) => ({ at: midnight + s, realtime: false }));
            // Live first; if M gives only one, the next planned time after it fills the second slot.
            const shown: DepartureTime[] =
              here && liveTimes?.length
                ? [...liveTimes, ...planned.filter((p) => p.at > liveTimes[liveTimes.length - 1].at + 60)].slice(0, 2)
                : planned;
            return (
              <li key={`${a.stopId}-${i}`} className="rail-stop" data-here={here || undefined} data-sheet-anchor={here || undefined}>
                {/* Tapping a stop stays on the line: it becomes the highlighted stop, with its live
                    times (it used to leave the line for the stop). */}
                <button
                  type="button"
                  className="rail-link"
                  aria-current={here ? "location" : undefined}
                  onClick={() => onStop(a.parentStation.code, current)}
                >
                  <span className="rail-dot" aria-hidden="true" />
                  <span className="rail-name">{a.name}</span>
                  {/* A single time left (the last departure) spans both time columns, flush right:
                      an empty second column looked wrong. */}
                  <span className="rail-next" data-single={(shown[0] && !shown[1]) || undefined}>
                    {shown[0] && <Wait time={shown[0]} now={now} />}
                  </span>
                  {/* Divider only between two times; nothing at all left: one "–", flush right
                      where the second time would be. */}
                  {!(shown[0] && !shown[1]) && (
                    <span className="rail-then" data-divider={shown[1] ? "" : undefined}>
                      {shown[1] ? (
                        <>
                          <span className="sr-only">{t("departures.then")} </span>
                          <Wait time={shown[1]} now={now} dot={false} />
                        </>
                      ) : (
                        <span className="rail-none">–</span>
                      )}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** The cable car's page: whether it runs today, then its stations on the line's rail, no times. */
function CableStations({
  routeId,
  colour,
  stopCode,
  onStop,
}: {
  routeId: string;
  colour?: string;
  stopCode: string | null;
  onStop: (stopCode: string) => void;
}) {
  const { t } = useTranslation();
  const stops = useStops();
  const { today, retry } = useServiceToday(routeId);
  const stations = cableStations(stops.data);
  const stopsFailed = stops.isError && !stops.data;
  const daysFailed = today === "failed";
  return (
    <>
      {/* Stays mounted for screen readers; out of the page's flow when there is no card. */}
      <div role="status" className={daysFailed ? "sr-only" : undefined}>
        {!daysFailed && (
          <div className="line-ended">
            <ClockIcon size={20} />
            <span className="cable-answer">
              {/* The longest answer, unseen, holds the card's height: nothing moves when one lands. */}
              <strong className="cable-answer-size" aria-hidden="true">
                {t("cable.runs")}
              </strong>
              {today === "loading" ? (
                <>
                  <strong className="skeleton" aria-hidden="true" />
                  <span className="sr-only">{t("line.loading")}</span>
                </>
              ) : (
                <strong>{t(today === "unknown" ? "line.endedNow" : `cable.${today}`)}</strong>
              )}
            </span>
          </div>
        )}
      </div>
      {stops.isLoading && <SkeletonRows kind="rail" count={2} label={t("line.loading")} />}
      {(stopsFailed || daysFailed) && (
        <div className="stop-error">
          <p className="error-text" role="alert">{t("line.error")}</p>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              if (stopsFailed) void stops.refetch();
              if (daysFailed) retry();
            }}
          >
            {t("stop.retry")}
          </button>
        </div>
      )}
      {stations.length > 0 && (
        <ol className="rail" aria-label={t("line.stopsList")} style={{ ["--line-colour" as string]: `#${colour || "888888"}` }}>
          {stations.map((s) => {
            const here = s.code === stopCode;
            return (
              <li key={s.code} className="rail-stop" data-here={here || undefined}>
                <button type="button" className="rail-link" aria-current={here ? "location" : undefined} onClick={() => onStop(s.code)}>
                  <span className="rail-dot" aria-hidden="true" />
                  <span className="rail-name">{s.name}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

/**
 * The header of a line's sheet, the same on its stops and its fiche horaire:
 * ‹, badge, "Tram A", number of stops, extra actions, ☆ favourite line.
 */
export function LineHead({
  routeId,
  stops,
  headingRef,
  onBack,
  children,
}: {
  routeId: string;
  stops?: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const routes = useRoutes();
  const rules = useShapeRules();
  const route = routes.data?.find((r) => r.id === routeId);
  const favourite = useFavorites((s) => s.lines.includes(routeId));
  const toggleFavourite = useFavorites((s) => s.toggleLine);
  const kind = route ? t(`line.kind.${lineKind(route)}`) : undefined;
  useLongTitle(headingRef, kind);
  return (
    // Pinned at the top of a phone sheet while its content scrolls (`data-sheet-sticky`).
    <div className="line-head" data-sheet-sticky="">
      <button type="button" className="icon-button soft" aria-label={t("line.back")} onClick={onBack}>
        <BackIcon size={20} />
      </button>
      {route && (
        <LineBadge
          name={badgeText(route.shortName, route.id.split(":")[0], route.type, route.mode)}
          color={route.color || "888888"}
          textColor={route.textColor || "FFFFFF"}
          shape={shapeFor(route, rules.data)}
          size={40}
        />
      )}
      <div className="line-title">
        {/* The kind is shown (the logo says "C3"); screen readers hear "Chrono C3". */}
        <h2 ref={headingRef} tabIndex={-1} aria-label={route ? `${kind} ${lineName(route)}` : undefined}>
          {kind ?? "…"}
        </h2>
        {stops !== undefined && <p className="muted">{t("line.stops", { count: stops })}</p>}
      </div>
      {children}
      <StarButton label={t("line.favourite")} on={favourite} onToggle={() => toggleFavourite(routeId)} />
    </div>
  );
}
