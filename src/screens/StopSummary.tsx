import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SkeletonRows } from "../components/Skeleton";
import { useShapeRules, useStopRoutes, useStops } from "../hooks/useNetwork";
import { useDepartures } from "../hooks/useDepartures";
import { useHeldError } from "../hooks/useHeldError";
import { useLongTitle } from "../hooks/useLongTitle";
import { useFavorites } from "../store/favorites";
import { StarButton } from "../components/StarButton";
import { BackIcon, BusIcon, CableCarIcon, CloseIcon, NavigateIcon, OfflineIcon, TrainIcon, TramIcon } from "../components/Icons";
import { useNavigate } from "react-router-dom";
import { useTrip } from "../store/trip";
import { StopDepartures } from "../components/Departures";
import { AlertMark, LineBadge } from "../components/LineBadge";
import { AlertList } from "../components/StopAlerts";
import { useStopAlerts } from "../hooks/useStopAlerts";
import { useDisruptions } from "../hooks/useDisruptions";
import { groupByLine } from "../lib/departures";
import { badgeText } from "../lib/lineBadge";
import { compareRoutes, shapeFor } from "../lib/lineGroups";
import { CABLE_CAR_ROUTE, isCableCar } from "../lib/cableCar";
import { useServiceToday } from "../hooks/useRouteCalendar";
import type { Route } from "../api/types";

interface Props {
  code: string;
  /** Opened from this line's stops: only its departures, with a way to see all. */
  onlyLine?: string | null;
  onAllLines?: () => void;
  onClose: () => void;
  /** Set when the stop was opened from somewhere (line, search, favourite): ‹ instead of ✕. */
  onBack?: () => void;
}

type Mode = "tram" | "bus" | "train" | "cable";
const MODES: { mode: Mode; Icon: typeof TramIcon }[] = [
  { mode: "tram", Icon: TramIcon },
  { mode: "bus", Icon: BusIcon },
  { mode: "train", Icon: TrainIcon },
  { mode: "cable", Icon: CableCarIcon },
];
const modeOf = (r: Route): Mode =>
  r.mode === "TRAM" ? "tram" : r.mode === "RAIL" ? "train" : r.mode === "CABLE_CAR" ? "cable" : "bus";

/** The stop's lines, grouped by mode with its icon, a thin divider between groups (§1i). */
function StopLines({ code }: { code: string }) {
  const { t } = useTranslation();
  const routes = useStopRoutes(code);
  const rules = useShapeRules();
  const disruptions = useDisruptions();
  const groups = useMemo(() => {
    // The endpoint can list a line twice: keep one of each.
    const sorted = [...new Map((routes.data ?? []).map((r) => [r.id, r])).values()].sort(compareRoutes);
    return MODES.map(({ mode, Icon }) => ({ mode, Icon, routes: sorted.filter((r) => modeOf(r) === mode) })).filter(
      (g) => g.routes.length > 0
    );
  }, [routes.data]);
  if (!groups.length) return null;
  return (
    <ul className="stop-lines" aria-label={t("stop.lines")}>
      {groups.map(({ mode, Icon, routes: rs }) => (
        <li key={mode} className="stop-lines-group">
          <span className="stop-lines-mode" role="img" aria-label={t(`stop.mode.${mode}`)}>
            <Icon size={18} />
          </span>
          {rs.map((r) => (
            <AlertMark key={r.id} on={disruptions.has(r.id)}>
              <LineBadge
                name={badgeText(r.shortName, r.id.split(":")[0], r.type, r.mode)}
                color={r.color || "888888"}
                textColor={r.textColor || "FFFFFF"}
                shape={shapeFor(r, rules.data)}
                size={24}
              />
            </AlertMark>
          ))}
        </li>
      ))}
    </ul>
  );
}

/**
 * Sheet content for a selected stop, V6 plain (§1i): name, town, ☆, the stop's lines by
 * mode, then one row per line + direction with the next and following departures.
 */
export function StopSummary({ code, onlyLine, onAllLines, onClose, onBack }: Props) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  const stops = useStops();
  const { rows, now, isLoading, isError, answeredNone, refetch, staleMinutes } = useDepartures(code, 2);
  const failure = useHeldError(isError, !!rows, code);
  const starredLines = useFavorites((s) => s.lines);
  const starred = useMemo(() => new Set(starredLines), [starredLines]);
  const allGroups = useMemo(() => (rows ? groupByLine(rows, starred) : undefined), [rows, starred]);
  // The line it was opened from, if it runs here; otherwise every line (nothing hidden by mistake).
  const filtered = !!onlyLine && !!allGroups?.some((g) => g.routeId === onlyLine);
  const shownGroups = filtered ? allGroups?.filter((g) => g.routeId === onlyLine) : allGroups;
  const alerts = useStopAlerts(code, filtered ? onlyLine : null);
  // M sends no times for the cable car, only the days it runs.
  const { today } = useServiceToday(isCableCar(code) ? CABLE_CAR_ROUTE : null);
  // No departures: the text waits, on the loading rows, for the stop list (and the cable car's days).
  const waiting = rows?.length === 0 && (today === "loading" || stops.isLoading);
  const favourite = useFavorites((s) => s.stops.includes(code));
  const toggleFavourite = useFavorites((s) => s.toggleStop);

  const stop = useMemo(() => stops.data?.find((s) => s.code === code), [stops.data, code]);
  // A code M removed or renamed: not in its list and, asked live, no departures. Both are needed,
  // as the saved list can be a day older than a new stop.
  const gone = !!stops.data && !stop && answeredNone;
  const title = stop?.name ?? (gone ? t("home.goneTitle") : undefined);
  // A gone stop only has a ☆ to remove a favourite; it stays while open, to undo the tap.
  const [starKept, setStarKept] = useState<string | null>(null);
  const keep = (gone && favourite) || starKept === code ? code : null;
  if (keep !== starKept) setStarKept(keep);
  const navigate = useNavigate();
  const setTripTo = useTrip((s) => s.setTo);
  useLongTitle(heading, title);

  // Tell screen-reader users which stop just opened.
  useEffect(() => {
    heading.current?.focus();
  }, [code]);

  return (
    <div className="stop-summary">
      <div className="stop-head" data-sheet-sticky="">
        {/* ‹ on the left like every back arrow; ✕ on the right only when opened from the map. */}
        {onBack && (
          <button type="button" className="icon-button soft" aria-label={t("line.back")} onClick={onBack}>
            <BackIcon size={20} />
          </button>
        )}
        <div className="stop-title">
          <h2 ref={heading} tabIndex={-1}>
            {title ?? "…"}
          </h2>
          {stop?.city && <p className="muted">{stop.city}</p>}
        </div>
        {/* "Y aller" as a navigation arrow, like the service cards. */}
        {stop && (
          <button
            type="button"
            className="icon-button soft go-button"
            aria-label={t("stop.goHere")}
            onClick={() => {
              // Shortcut to Itinéraire with this stop as the destination.
              setTripTo({ kind: "stop", code: stop.code, name: stop.name, town: stop.city, lat: stop.lat, lon: stop.lon });
              navigate("/itineraire");
            }}
          >
            <NavigateIcon size={20} />
          </button>
        )}
        {(!gone || keep) && <StarButton label={t("stop.favourite")} on={favourite} onToggle={() => toggleFavourite(code)} />}
        {!onBack && (
          <button type="button" className="icon-button soft" aria-label={t("stop.close")} onClick={onClose}>
            <CloseIcon size={20} />
          </button>
        )}
      </div>

      {/* One layout at every sheet height: growing the sheet only shows more.
          The lines strip under the name, then the disruptions, then the departures. */}
      <StopLines code={code} />
      {alerts.ranked.length > 0 && <AlertList alerts={alerts.ranked} routes={alerts.sorted} />}
      {(isLoading || waiting) && !failure.show && <SkeletonRows kind="departures" count={4} label={t("stop.loading")} />}
      {failure.show && (
        <div className="stop-error">
          <p className="error-text" role="alert">{t("stop.error")}</p>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              failure.retry();
              void refetch();
            }}
          >
            {t("stop.retry")}
          </button>
        </div>
      )}
      {/* No fresh data for 2 min (tunnel, no signal): the times are old, say since when (M2). */}
      {staleMinutes !== null && (
        <div className="stop-stale" role="status">
          <span className="offline-note">
            <OfflineIcon size={16} />
            <span>{t("stop.stale", { count: staleMinutes })}</span>
          </span>
          <button type="button" className="text-button" onClick={() => void refetch()}>
            {t("stop.retry")}
          </button>
        </div>
      )}
      {rows && rows.length === 0 && !waiting && (
        <p className="muted">
          {t(gone ? "stop.gone" : today === "runs" || today === "closed" ? `cable.${today}` : "stop.noDepartures")}
        </p>
      )}
      {shownGroups && shownGroups.length > 0 && <StopDepartures groups={shownGroups} now={now} label={t("stop.departures")} stopCode={code} />}
      {filtered && onAllLines && (
        <button type="button" className="text-button stop-all-lines" onClick={onAllLines}>
          {t("stop.allLines")}
        </button>
      )}
    </div>
  );
}
