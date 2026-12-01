import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveBoarding, useLiveGetOff } from "../hooks/useTripLive";
import { useFollowPosition } from "../hooks/useFollowPosition";
import { useDisruptions } from "../hooks/useDisruptions";
import { useShapeRules } from "../hooks/useNetwork";
import { usePosition } from "../store/position";
import { useTrip } from "../store/trip";
import { LineBadge } from "./LineBadge";
import { BikeIcon, PinIcon, StopIcon, WalkIcon } from "./Icons";
import { TripSteps } from "./TripDetail";
import { AlertList } from "./StopAlerts";
import { badgeText } from "../lib/lineBadge";
import { shapeFor } from "../lib/lineGroups";
import { kindAndName, lineKind } from "../lib/lineLinks";
import { formatDistance } from "../lib/nearby";
import { currentStep, dotOnLine, followMoment, liveShift, OFF_PLAN_MS, offPlan, RIDING_MPS, shiftTrip, type Moment } from "../lib/follow";
import { headsignOnly } from "../lib/tripLive";
import { tripAlerts } from "../lib/disruptions";
import { getOffAlert } from "../lib/getOffAlert";
import { clockAt, type TripLeg, type TripSummary } from "../lib/trips";

type Ride = Extract<TripLeg, { kind: "ride" }>;

/**
 * The follow mode after "Démarrer"
 * : 4 moments (walk to the stop, at the stop, on board, last walk). One layout at every
 * sheet height: the current instruction, big, and Arrêter; the arrival hour; the
 * whole rail (done grey and struck, the current one highlighted).
 * The screen behaves normally (no wake lock, E2). When your stop is next: vibration + sound (V1).
 */
export function FollowView({
  trip,
  fromLabel,
  toLabel,
  onStop,
  onReplan,
}: {
  trip: TripSummary;
  fromLabel: string;
  toLabel: string;
  onStop: () => void;
  /** "Nouvel itinéraire d'ici": a new search from where you are to the same place. */
  onReplan: () => void;
}) {
  const { t, i18n } = useTranslation();
  const setDrawn = useTrip((s) => s.setDrawn);
  const disruptions = useDisruptions();
  const alerts = useMemo(() => tripAlerts(trip, disruptions), [trip, disruptions]);
  useFollowPosition(true);
  const position = usePosition((s) => s.position);
  const setFollow = usePosition((s) => s.setFollow);
  const { live, now } = useLiveBoarding(trip);
  const liveMs = live === null ? null : live * 1000;
  // On board = on the line, past the stop, faster than walking; then kept at stations.
  const speed = usePosition((s) => s.speed);
  const [latched, setLatched] = useState<{ key: string; leg: number } | null>(null);
  const motion = { fast: speed !== null && speed >= RIDING_MPS, latched: latched?.key === trip.key ? latched.leg : -1 };
  const moment = followMoment(trip, now * 1000, position, liveMs, motion);
  if (moment.kind === "ride" && motion.latched !== moment.leg) setLatched({ key: trip.key, leg: moment.leg });
  const heading = useRef<HTMLHeadingElement>(null);

  // 5A: further than 150 m from every part of the trip for a minute: say so, and
  // offer a new search from here. The rider decides.
  const off = moment.kind !== "arrived" && offPlan(trip, position);
  const [offSince, setOffSince] = useState<number | null>(null);
  if (off && offSince === null) setOffSince(now * 1000);
  if (!off && offSince !== null) setOffSince(null);
  const showOff = off && offSince !== null && now * 1000 - offSince >= OFF_PLAN_MS;

  // The hours shown follow the live times (3 + 2A): before boarding the boarding
  // stop's, on board the get-off stop's; after a ride, its delay is kept for what follows.
  const getOff = useLiveGetOff(trip, moment, now * 1000);
  const [carried, setCarried] = useState<{ key: string; ms: number } | null>(null);
  const carriedMs = carried?.key === trip.key ? carried.ms : null;
  const shift = liveShift(trip, moment, now * 1000, liveMs, getOff, moment.kind === "ride" ? null : carriedMs);
  if (moment.kind === "ride" && (carried?.key !== trip.key || carried.ms !== shift.ms)) setCarried({ key: trip.key, ms: shift.ms });
  const shown = useMemo(() => shiftTrip(trip, shift.from, shift.ms), [trip, shift.from, shift.ms]);

  // The map follows the dot, drawn on the line while on board (4 + 5).
  const dot = dotOnLine(trip, moment, position);
  useEffect(() => {
    setFollow(true, dot);
  }, [setFollow, dot?.lat, dot?.lon]); // eslint-disable-line react-hooks/exhaustive-deps -- the dot's place, not its object
  useEffect(() => () => setFollow(false), [setFollow]);

  useEffect(() => {
    setDrawn(trip);
    return () => setDrawn(null);
  }, [trip, setDrawn]);
  useEffect(() => heading.current?.focus(), []);

  // Once per ride, when its last stop is next.
  const alerted = useRef<number | null>(null);
  useEffect(() => {
    if (moment.kind === "ride" && moment.left === 1 && alerted.current !== moment.leg) {
      alerted.current = moment.leg;
      getOffAlert();
    }
  }, [moment]);

  const step = currentStep(trip, moment);
  const follow = useMemo(
    () => ({ current: step, passed: moment.kind === "ride" ? moment.passed : null }),
    [step, moment]
  );
  const { icon, title, sub, live: subLive, liveTitle } = instruction(moment);

  return (
    <div className="follow">
      {showOff && (
        <div className="stop-stale follow-off" role="status">
          <span>{t("follow.offPlan")}</span>
          <button type="button" className="text-button" onClick={onReplan}>
            {t("follow.replan")}
          </button>
        </div>
      )}
      <div className="follow-head" data-sheet-sticky="">
        {icon}
        <div className="follow-text">
          <h2 ref={heading} tabIndex={-1} className="follow-title" aria-live="polite">
            {title}
            {/* No visible marker here: screen readers still hear it. */}
            {liveTitle && <span className="sr-only">, {t("departures.realtime")}</span>}
          </h2>
          {sub && (
            <p className="follow-sub" data-accent={moment.kind === "wait" || moment.kind === "ride" || undefined}>
              {subLive && <span className="live-dot" role="img" aria-label={t("departures.realtime")} />}
              {sub}
            </p>
          )}
        </div>
        <button type="button" className="follow-stop" onClick={onStop}>
          <StopIcon size={16} />
          <span className="follow-stop-text">{t("follow.stop")}</span>
        </button>
      </div>
      {/* The trip's disruptions once, at the top, as on the trip sheet. */}
      {alerts.alerts.length > 0 && <AlertList alerts={alerts.alerts} routes={alerts.routes} />}
      <p className="follow-arrival">
        <span className="muted">{t("follow.arrival")}</span>
        {/* The same hour as the rail's last row: one value per fact, live once M says. */}
        <b>{clockAt(shown.end)}</b>
      </p>
      <TripSteps trip={shown} fromLabel={fromLabel} toLabel={toLabel} follow={follow} />
    </div>
  );

  function instruction(m: Moment): {
    icon: ReactNode;
    title: string;
    sub: string | null;
    live: boolean;
    liveTitle?: boolean;
  } {
    if (m.kind === "arrived")
      return { icon: <span className="follow-icon"><PinIcon size={24} /></span>, title: t("follow.arrived"), sub: toLabel, live: false };
    const leg = trip.legs[m.leg];
    if (m.kind === "walk") {
      const next = trip.legs[m.leg + 1];
      const bike = leg.kind === "bike";
      const place = next?.kind === "ride" ? next.from.name : null;
      const distance = formatDistance(m.metersLeft, i18n.language);
      const lineIn = next?.kind === "ride" ? Math.max(0, Math.round((next.start / 1000 + (live !== null && isFirstRide(trip, next) ? live - next.start / 1000 : 0) - now) / 60)) : null;
      return {
        icon: <span className="follow-icon">{bike ? <BikeIcon size={24} /> : <WalkIcon size={24} />}</span>,
        title: place ? t(bike ? "follow.bikeTo" : "follow.walkTo", { place }) : t(bike ? "follow.bikeToEnd" : "follow.walkToEnd"),
        sub:
          next?.kind === "ride" && lineIn !== null
            ? t("follow.walkThenLine", { distance, line: shortName(next), min: lineIn })
            : t("follow.walkLeft", { distance, min: m.minutesLeft }),
        live: next?.kind === "ride" && live !== null && isFirstRide(trip, next),
      };
    }
    const ride = leg as Ride;
    const badge = <RideBadge ride={ride} />;
    if (m.kind === "wait") {
      const at = ride.start / 1000 + (live !== null && isFirstRide(trip, ride) ? live - ride.start / 1000 : 0);
      const min = Math.round((at - now) / 60);
      const line = lineLabel(ride);
      // 4A: only the useful words; the stop is the steps' first row.
      return {
        icon: badge,
        title: min <= 0 ? t("follow.lineNow", { line }) : t("follow.lineIn", { line, min }),
        sub: t("follow.towards", { headsign: headsignOnly(ride.headsign) }),
        live: false,
        liveTitle: live !== null && isFirstRide(trip, ride),
      };
    }
    return {
      icon: badge,
      title: t("follow.getOff", { stop: ride.to.name ?? toLabel }),
      sub: t("follow.stopsLeft", { count: m.left, time: clockAt(shown.legs[m.leg].end) }),
      live: false,
    };
  }

  function lineLabel(ride: Ride): string {
    const name = shortName(ride);
    return ride.route ? kindAndName(t(`line.kind.${lineKind(ride.route)}`), name) : name;
  }
}

const shortName = (ride: Ride) =>
  ride.route ? badgeText(ride.route.shortName, ride.route.id.split(":")[0], ride.route.type, ride.route.mode) : ride.shortName;

const isFirstRide = (trip: TripSummary, ride: Ride) => trip.legs.find((l) => l.kind === "ride") === ride;

function RideBadge({ ride }: { ride: Ride }) {
  const rules = useShapeRules();
  return (
    <LineBadge
      name={shortName(ride)}
      color={ride.color}
      textColor={ride.textColor}
      shape={ride.route ? shapeFor(ride.route, rules.data) : "circle"}
      size={44}
    />
  );
}
