import { Fragment, useId } from "react";
import { useTranslation } from "react-i18next";
import { durationText, hoursMinutes } from "../lib/duration";
import { SkeletonTrips } from "./Skeleton";
import type { TFunction } from "i18next";
import { useTrip } from "../store/trip";
import { useTrips } from "../hooks/useTrips";
import { useDisruptions } from "../hooks/useDisruptions";
import { useShapeRules } from "../hooks/useNetwork";
import { AlertMark, LineBadge } from "./LineBadge";
import { BikeIcon, ChevronIcon, WalkIcon } from "./Icons";
import { WarnIcon } from "./StopAlerts";
import { badgeText } from "../lib/lineBadge";
import { shapeFor } from "../lib/lineGroups";
import { kindAndName, lineKind } from "../lib/lineLinks";
import { formatDistance } from "../lib/nearby";
import { clockAt, type TripLeg, type TripSummary } from "../lib/trips";
import type { Disruption } from "../lib/disruptions";

/**
 * The trips between From and To, leaving now: times and
 * duration, the legs as a row of walking minutes and line logos, ⚠ when a line on the trip has a
 * disruption (M's planner ignores them, so every trip stays listed).
 */
export function TripList({ onOpen }: { onOpen: (index: number) => void }) {
  const { t } = useTranslation();
  const from = useTrip((s) => s.from);
  const to = useTrip((s) => s.to);
  const { ready, same, trips, loading, error, retry } = useTrips(from, to);
  const disruptions = useDisruptions();
  const headingId = useId();
  // The same disruption on several trips: no line for it (the ⚠ on the logos
  // says it; it was said once above the cards, audit L1); a card keeps only its own.
  const warns = (trips ?? []).map((trip) => tripWarn(trip, disruptions, t));
  const shared = new Set(warns.filter((w, i) => w && warns.indexOf(w) !== i));

  if (!from || !to) return null;
  if (same) return <p className="muted route-note">{t("route.samePlace")}</p>;
  if (!ready) return null; // waiting for the position: its message shows above
  if (loading) return <SkeletonTrips label={t("route.searchingTrips")} />;
  if (error && !trips)
    return (
      // Calm grey, not the error colour: it's M's planner failing, not the user.
      <div className="stop-error">
        <p className="muted">{t("route.tripsError")}</p>
        <button type="button" className="text-button" onClick={retry}>
          {t("stop.retry")}
        </button>
      </div>
    );
  if (!trips) return null;
  if (trips.length === 0) return <p className="muted route-note">{t("route.noTrips")}</p>;

  return (
    <section className="trips" aria-labelledby={headingId}>
      <h2 id={headingId} className="sr-only">
        {t("route.trips")}
      </h2>
      <ol className="trip-list">
        {trips.map((trip, i) => (
          <li key={trip.key}>
            <TripCard
              trip={trip}
              disruptions={disruptions}
              warn={shared.has(warns[i]!) ? null : warns[i]}
              onOpen={() => onOpen(i)}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** "Chrono C1 : travaux…" for the trip's first disrupted line, or null. */
function tripWarn(trip: TripSummary, disruptions: Map<string, Disruption[]>, t: TFunction): string | null {
  const first = trip.legs.find((leg) => disrupted(leg, disruptions));
  return first?.kind === "ride" && first.route
    ? t("route.tripWarn", {
        line: kindAndName(
          t(`line.kind.${lineKind(first.route)}`),
          badgeText(first.route.shortName, first.route.id.split(":")[0], first.route.type, first.route.mode)
        ),
        title: disruptions.get(first.route.id)![0].title,
      })
    : null;
}

const disrupted = (leg: TripLeg, disruptions: Map<string, Disruption[]>) =>
  leg.kind === "ride" && !!leg.route && (disruptions.get(leg.route.id)?.length ?? 0) > 0;

function TripCard({
  trip,
  disruptions,
  warn,
  onOpen,
}: {
  trip: TripSummary;
  disruptions: Map<string, Disruption[]>;
  /** This card's own disruption line (null when none, or when several trips share it: the ⚠ on the logos says it). */
  warn: string | null;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  // Where and when to board: the cards no longer look alike but for the hour (audit L1).
  const ride = trip.legs.find((l) => l.kind === "ride");
  const board = ride?.kind === "ride" && ride.from.name ? t("route.boardAt", { stop: ride.from.name, time: clockAt(ride.start) }) : null;

  // What a screen reader hears; the row of logos below is the same thing, drawn.
  const steps = trip.legs
    .map((l) =>
      l.kind === "walk"
        ? t("route.stepWalk", { d: durationText(t, l.minutes) })
        : l.kind === "bike"
          ? t("route.stepBike", { d: durationText(t, l.minutes) })
          : l.route
          ? kindAndName(t(`line.kind.${lineKind(l.route)}`), badgeText(l.route.shortName, l.route.id.split(":")[0], l.route.type, l.route.mode))
          : l.shortName
    )
    .join(", ");

  return (
    <button type="button" className="trip-card" onClick={onOpen}>
      <span className="sr-only">
        {t("route.tripSummary", { start: clockAt(trip.start), end: clockAt(trip.end), d: durationText(t, trip.minutes), steps })}
      </span>
      <span className="trip-times" aria-hidden="true">
        <span className="trip-clock">
          {clockAt(trip.start)} – {clockAt(trip.end)}
        </span>
        <TripDuration minutes={trip.minutes} />
      </span>
      <TripLegs trip={trip} disruptions={disruptions} notes />
      {board && <span className="trip-board">{board}</span>}
      {warn && (
        <span className="trip-warn">
          <WarnIcon />
          {warn}
        </span>
      )}
    </button>
  );
}

/** The card's big length: "19 min", "1 h 7 min"; the units smaller. */
function TripDuration({ minutes }: { minutes: number }) {
  const { h, m } = hoursMinutes(minutes);
  return (
    <span className="trip-duration">
      {h > 0 && (
        <>
          {h}
          <span className="trip-unit"> h</span>
          {m > 0 && " "}
        </>
      )}
      {(m > 0 || h === 0) && (
        <>
          {m}
          <span className="trip-unit"> min</span>
        </>
      )}
    </span>
  );
}

/**
 * The trip's legs as a row: walking / cycling minutes and line logos, ⚠ on a disrupted line
 * (the list's cards and the trip sheet's strip). Screen readers get the sentence elsewhere.
 */
export function TripLegs({ trip, disruptions, notes = false }: { trip: TripSummary; disruptions: Map<string, Disruption[]>; notes?: boolean }) {
  const { t, i18n } = useTranslation();
  const rules = useShapeRules();
  return (
    <span className="trip-legs" aria-hidden="true">
      {trip.legs.map((leg, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span className="trip-sep">
              <ChevronIcon size={12} />
            </span>
          )}
          {leg.kind === "walk" || leg.kind === "bike" ? (
            <span className="trip-walk">
              {leg.kind === "walk" ? <WalkIcon size={18} /> : <BikeIcon size={18} />}
              {/* With its unit, hours from 60 min ("108" alone said nothing). */}
              {durationText(t, leg.minutes)}
            </span>
          ) : (
            <AlertMark on={disrupted(leg, disruptions)}>
              <LineBadge
                name={
                  leg.route
                    ? badgeText(leg.route.shortName, leg.route.id.split(":")[0], leg.route.type, leg.route.mode)
                    : leg.shortName
                }
                color={leg.color}
                textColor={leg.textColor}
                shape={leg.route ? shapeFor(leg.route, rules.data) : "circle"}
                size={26}
              />
            </AlertMark>
          )}
        </Fragment>
      ))}
      {notes && trip.bikeOnly && (
        <span className="trip-walk-note">{t("route.bikeOnly", { distance: formatDistance(trip.bikeMeters, i18n.language) })}</span>
      )}
      {notes && trip.walkOnly && (
        <span className="trip-walk-note">{t("route.walkOnly", { distance: formatDistance(trip.walkMeters, i18n.language) })}</span>
      )}
    </span>
  );
}
