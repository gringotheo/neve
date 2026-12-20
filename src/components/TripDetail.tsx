import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { durationText } from "../lib/duration";
import { useTrip } from "../store/trip";
import { useDisruptions } from "../hooks/useDisruptions";
import { useShapeRules } from "../hooks/useNetwork";
import { LineBadge } from "./LineBadge";
import { AlertList } from "./StopAlerts";
import { BackIcon, BikeIcon, ChevronIcon, OfflineIcon, PinIcon, StartIcon, TramIcon, WalkIcon } from "./Icons";
import { badgeText } from "../lib/lineBadge";
import { shapeFor } from "../lib/lineGroups";
import { kindAndName, lineKind } from "../lib/lineLinks";
import { formatDistance } from "../lib/nearby";
import { clockAt, type LegEnd, type TripLeg, type TripSummary } from "../lib/trips";
import { leaveWhen, type LeaveWhen } from "../lib/tripLive";
import { useLiveBoarding } from "../hooks/useTripLive";
import { tripAlerts } from "../lib/disruptions";
import { useConnection } from "../store/connection";
import { savedWhen } from "../lib/savedAt";

/** Another way to go, offered on the trip sheet's "Ou" line (replaces the bike toggle). */
export interface OtherWay {
  mode: "transit" | "bike" | "walk";
  minutes: number;
  onOpen: () => void;
}

/**
 * One trip.
 * One layout at every sheet height (growing the sheet only shows more): ‹, the
 * duration "20 min", grey "5,2 km · 11:53" (arrival), "Partez dans N min ●" and Démarrer beside
 * them (so the low sheet always has it); "Ou … à vélo, … à pied"; the trip's disruptions, said
 * once; then the steps with the stops passed unfolded. The
 * route is drawn on the map meanwhile.
 */
export function TripDetail({
  trip,
  fromLabel,
  toLabel,
  onBack,
  onStart,
  others = [],
}: {
  trip: TripSummary;
  fromLabel: string;
  toLabel: string;
  onBack: () => void;
  /** The follow mode. */
  onStart?: () => void;
  others?: OtherWay[];
}) {
  const { t, i18n } = useTranslation();
  const setDrawn = useTrip((s) => s.setDrawn);
  const disruptions = useDisruptions();
  const heading = useRef<HTMLHeadingElement>(null);
  const status = useTripStatus(trip);

  // Draw it on the map while it's open.
  useEffect(() => {
    setDrawn(trip);
    return () => setDrawn(null);
  }, [trip, setDrawn]);
  useEffect(() => heading.current?.focus(), [trip.key]);

  const { routes: disruptedRoutes, alerts: disruptedAlerts } = tripAlerts(trip, disruptions);

  const start = onStart && (
    <button type="button" className="primary-button trip-start" onClick={onStart}>
      <StartIcon size={18} />
      {t("route.start")}
    </button>
  );
  const offline = useConnection((st) => st.offline);
  const liveAt = useConnection((st) => st.liveAt);
  const savedMs = trip.savedAt ?? liveAt;
  const saved = offline && savedMs !== null ? savedWhen(savedMs, Date.now(), i18n.language) : null;
  const savedWhenText = saved && t("route.savedTimes", { time: saved.date ? `${saved.date} ${saved.time}` : saved.time });
  const distance = formatDistance(trip.meters, i18n.language);
  const arrive = clockAt(trip.end);

  return (
    <div className="trip-detail">
      <div className="trip-detail-head" data-sheet-sticky="">
        <button type="button" className="icon-button soft" aria-label={t("route.backToTrips")} onClick={onBack}>
          <BackIcon size={20} />
        </button>
        <div className="trip-detail-text">
          <h2 ref={heading} tabIndex={-1} className="trip-detail-title">
            {durationText(t, trip.minutes)}
          </h2>
          <p className="trip-detail-meta">
            <span aria-hidden="true">{t("route.tripMeta", { distance, time: arrive })}</span>
            <span className="sr-only">{t("route.tripMetaLabel", { distance, time: arrive })}</span>
          </p>
        </div>
        {start}
        {/* "Partez dans 1 h 16 min" on its own row under the header: beside
            Démarrer it wrapped at 360 px. */}
        {offline ? (
          // A trip asked before the network went: its times may be past, so no countdown.
          savedWhenText && (
            <p className="offline-note trip-detail-saved">
              <OfflineIcon size={16} />
              <span>{savedWhenText}</span>
            </p>
          )
        ) : status.leave !== null ? (
          <p className="trip-detail-status">
            {leaveText(t, status.leave, i18n.language)}
            {/* No visible marker, like the follow header: screen readers still hear it. */}
            {status.live && <span className="sr-only">, {t("departures.realtime")}</span>}
          </p>
        ) : null}
      </div>

      {others.length > 0 && <OtherWays others={others} />}

      {/* No row of logos (the steps just under show each line); the trip's
          disruptions, said once, then the steps. */}
      {disruptedAlerts.length > 0 && <AlertList alerts={disruptedAlerts} routes={disruptedRoutes} />}
      <TripSteps trip={trip} fromLabel={fromLabel} toLabel={toLabel} />
    </div>
  );
}

/**
 * "Partez dans N min": the trip's start minus now, following the boarding stop's live
 * departure when M has one. Ticks with the clock.
 */
function useTripStatus(trip: TripSummary): { leave: LeaveWhen | null; live: boolean } {
  const { live, now } = useLiveBoarding(trip);
  return { leave: leaveWhen(trip, now, live), live: live !== null };
}

/** "Partez dans 1 h 16 min", or from 12 h away "Partez demain à 09:14" / "Partez le 2 déc. à 09:14". */
function leaveText(t: TFunction, leave: LeaveWhen, lang: string): string {
  if (leave.kind === "in") return leave.minutes === 0 ? t("home.leaveNow") : t("home.leaveIn", { d: durationText(t, leave.minutes) });
  const time = clockAt(leave.atMs);
  if (leave.days <= 0) return t("home.leaveAt", { time });
  if (leave.days === 1) return t("home.leaveTomorrow", { time });
  const date = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(leave.atMs);
  return t("home.leaveOn", { date, time });
}

/** "Ou 🚲 21 min à vélo  🚶 57 min à pied": each opens that way's trip. */
function OtherWays({ others }: { others: OtherWay[] }) {
  const { t } = useTranslation();
  return (
    <p className="trip-others">
      <span className="trip-others-or">{t("route.or")}</span>
      {others.map((o) => (
        <button key={o.mode} type="button" className="trip-other" onClick={o.onOpen}>
          {o.mode === "bike" ? <BikeIcon size={18} /> : o.mode === "walk" ? <WalkIcon size={18} /> : <TramIcon size={18} />}
          {t(o.mode === "bike" ? "route.stepBike" : o.mode === "walk" ? "route.stepWalk" : "route.byTransit", { d: durationText(t, o.minutes) })}
        </button>
      ))}
    </p>
  );
}

/** Where the follow mode is, for the steps: the current step's key, and on board, the stops passed. */
export interface StepProgress {
  /** "walk-0", "ride-1", "end"… (`lib/follow.ts` `currentStep`). */
  current: string;
  /** On board: stops passed (the next one is tagged "prochain"); null while waiting for it. */
  passed: number | null;
}

/**
 * The trip step by step (large, the computer's panel, and the follow mode: done steps grey and
 * struck, the current one highlighted, the stops passed on board).
 */
export function TripSteps({
  trip,
  fromLabel,
  toLabel,
  follow,
}: {
  trip: TripSummary;
  fromLabel: string;
  toLabel: string;
  follow?: StepProgress;
}) {
  const { t, i18n } = useTranslation();
  // Stop names as M's planner sends them (show M's data as sent).
  const nameOf = (end: LegEnd) => end.name;

  const steps = useMemo(() => {
    const out: { key: string; node: ReactNode }[] = [];
    const first = trip.legs[0];
    const last = trip.legs[trip.legs.length - 1];
    // Starting on board (no walk first): no separate start row, the ride row names the stop
    //. Otherwise the start row, with the accent dot.
    if (first?.kind !== "ride")
      out.push({
        key: "start",
        node: <Step time={clockAt(trip.start)} dot={<span className="step-dot" />} title={fromLabel} rail={railOf(first)} />,
      });
    trip.legs.forEach((leg, i) => {
      const next = trip.legs[i + 1];
      if (leg.kind === "walk") {
        const where = next?.kind === "ride" ? nameOf(next.from) : null;
        out.push({
          key: `walk-${i}`,
          node: (
            <Step
              dot={
                <span className="step-walk">
                  <WalkIcon size={20} />
                </span>
              }
              title={t("route.walkFor", { d: durationText(t, leg.minutes) })}
              detail={
                where
                  ? t("route.walkTo", { distance: formatDistance(leg.meters, i18n.language), stop: where })
                  : formatDistance(leg.meters, i18n.language)
              }
              rail="walk"
              middle
            />
          ),
        });
        return;
      }
      if (leg.kind === "bike") {
        out.push({
          key: `bike-${i}`,
          node: (
            <Step
              dot={
                <span className="step-walk">
                  <BikeIcon size={20} />
                </span>
              }
              title={t("route.bikeFor", { d: durationText(t, leg.minutes) })}
              detail={formatDistance(leg.meters, i18n.language)}
              rail="bike"
              middle
            />
          ),
        });
        return;
      }
      const onIt = follow?.current === `ride-${i}`;
      out.push({
        key: `ride-${i}`,
        node: (
          <RideStep
            leg={leg}
            stop={nameOf(leg.from) ?? (i === 0 ? fromLabel : "")}
            progress={onIt ? { passed: follow.passed } : undefined}
          />
        ),
      });
      out.push({
        key: `off-${i}`,
        node: (
          <Step
            time={clockAt(leg.end)}
            dot={<span className="step-dot" style={{ ["--step-color" as string]: `#${leg.color}` }} />}
            title={t("route.getOff", { stop: nameOf(leg.to) ?? toLabel })}
            // Straight onto another line: the wait at the stop, not a ride (it took the next line's colour).
            rail={next?.kind === "ride" ? "wait" : railOf(next)}
          />
        ),
      });
    });
    if (!last || last.kind !== "ride") {
      out.push({
        key: "end",
        node: (
          <Step
            time={clockAt(trip.end)}
            dot={
              <span className="step-pin">
                <PinIcon size={22} />
              </span>
            }
            title={toLabel}
          />
        ),
      });
    }
    return out;
  }, [trip, fromLabel, toLabel, t, i18n.language, follow]);

  const at = follow ? steps.findIndex((s) => s.key === follow.current) : -1;
  return (
    <ol className="trip-steps" data-follow={follow ? "" : undefined}>
      {steps.map((s, i) => (
        <li key={s.key} data-state={at < 0 ? undefined : i < at ? "done" : i === at ? "current" : undefined}>
          {s.node}
        </li>
      ))}
    </ol>
  );
}

/** The rail under a step, toward the next one: dotted for a walk, the line's colour for a ride. */
function railOf(next: TripLeg | undefined): string | undefined {
  if (!next) return undefined;
  return next.kind === "ride" ? `#${next.color}` : next.kind;
}

/**
 * A ride: ○ then the line's logo and the stop to board at (the logo already says which line,
 * "Tram B" stays for screen readers), its direction, then "3 arrêts · 6 min" that unfolds the stops passed as dots
 * on the rail (like M's app, "Depuis …" dropped: the step above
 * already names that stop).
 */
function RideStep({
  leg,
  stop,
  progress,
}: {
  leg: Extract<TripLeg, { kind: "ride" }>;
  stop: string;
  /** Follow mode, on this ride (or waiting for it): the stops always shown, those passed greyed. */
  progress?: { passed: number | null };
}) {
  const { t } = useTranslation();
  const rules = useShapeRules();
  // Large = everything: the stops passed are unfolded; the toggle still folds them.
  const [open, setOpen] = useState(true);
  const viaId = useId();
  const nextIndex = progress && progress.passed !== null && progress.passed < leg.via.length ? progress.passed : null;
  const route = leg.route;
  const name = route ? badgeText(route.shortName, route.id.split(":")[0], route.type, route.mode) : leg.shortName;
  const kind = route ? t(`line.kind.${lineKind(route)}`) : t("line.kind.ligne");
  return (
    <Step
      time={clockAt(leg.start)}
      dot={<span className="step-dot" style={{ ["--step-color" as string]: `#${leg.color}` }} />}
      title={
        <span className="step-line">
          <LineBadge name={name} color={leg.color} textColor={leg.textColor} shape={route ? shapeFor(route, rules.data) : "circle"} size={26} />
          <span>
            <span className="sr-only">{kindAndName(kind, name)}, </span>
            {stop}
          </span>
        </span>
      }
      detail={
        <>
          {leg.headsign && <span>{t("route.towards", { headsign: leg.headsign })}</span>}
          {leg.via.length > 0 ? (
            <button
              type="button"
              className="step-via-toggle"
              aria-expanded={open}
              aria-controls={viaId}
              onClick={() => setOpen((o) => !o)}
            >
              {t("route.stopCount", { count: leg.stops })} · {durationText(t, leg.minutes)}
              <ChevronIcon size={16} />
            </button>
          ) : (
            <span>
              {t("route.stopCount", { count: leg.stops })} · {durationText(t, leg.minutes)}
            </span>
          )}
        </>
      }
      extra={
        <>
          {/* Follow mode: the ride you're on folds too; folded, its
              "prochain" stop stays, so the progress is never lost. */}
          {(open || nextIndex !== null) && (
            <ol id={viaId} className="step-via" aria-label={t("route.viaStops")} style={{ ["--step-color" as string]: `#${leg.color}` }}>
              {leg.via.map((name, i) => {
                const passed = progress?.passed ?? -1;
                const next = i === nextIndex;
                if (!open && !next) return null;
                return (
                  <li key={i} data-passed={i < passed || undefined} data-next={next || undefined}>
                    {name}
                    {next && <span className="step-next">{t("follow.next")}</span>}
                  </li>
                );
              })}
            </ol>
          )}
        </>
      }
      rail={`#${leg.color}`}
    />
  );
}

function Step({
  time,
  dot,
  title,
  detail,
  extra,
  rail,
  middle = false,
}: {
  time?: string;
  dot: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  extra?: ReactNode;
  /**
   * "walk" (dotted), "bike" (accent), "wait" (thin grey: changing line at the same stop) or a
   * colour: the rail from this step's dot to the next one's.
   */
  rail?: string;
  /** Walking: its icon sits in the middle of the row, on the dotted rail. */
  middle?: boolean;
}) {
  return (
    <div className="step" data-middle={middle || undefined}>
      <span className="step-mark" aria-hidden="true">
        {rail && (
          <span
            className="step-rail"
            data-walk={rail === "walk" || undefined}
            style={rail === "walk" || rail === "bike" || rail === "wait" ? undefined : { ["--step-color" as string]: rail }}
            data-bike={rail === "bike" || undefined}
            data-wait={rail === "wait" || undefined}
          />
        )}
        {dot}
      </span>
      <span className="step-text">
        <span className="step-title">{title}</span>
        {detail && <span className="step-detail">{detail}</span>}
        {extra}
      </span>
      {time && <span className="step-time">{time}</span>}
    </div>
  );
}
