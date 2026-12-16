import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { lineHref } from "../lib/lineLinks";
import { useTranslation } from "react-i18next";
import { AlertMark, LineBadge } from "./LineBadge";
import { useShapeRules } from "../hooks/useNetwork";
import { useDisruptions } from "../hooks/useDisruptions";
import { badgeText } from "../lib/lineBadge";
import { shapeFor } from "../lib/lineGroups";
import { timeLabel, type DepartureRow, type DepartureTime, type LineGroup } from "../lib/departures";
import { DUR } from "../lib/motion";
import { useFirstShow } from "../hooks/useFirstShow";

const noMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Time to wait for the next departure: "4′", "À l'approche", or "18:48" from an
 * hour on (only the next one, minutes as 4′).
 * The ′ is drawn by CSS, so copying the text or a screen reader gives "4 min".
 */
export function Wait({ time, now, dot = true }: { time: DepartureTime; now: number; dot?: boolean }) {
  const { t } = useTranslation();
  const l = timeLabel(time.at, now);
  const prev = useRef(l.kind === "min" ? l.minutes : -1);
  const [rolling, setRolling] = useState(false);

  useEffect(() => {
    if (l.kind !== "min") { prev.current = -1; return; }
    if (prev.current !== -1 && prev.current !== l.minutes && !noMotion()) {
      setRolling(true);
      const id = setTimeout(() => setRolling(false), DUR.normal);
      prev.current = l.minutes;
      return () => clearTimeout(id);
    }
    prev.current = l.minutes;
  }, [l]);

  return (
    <span className="wait" data-kind={l.kind} data-realtime={time.realtime || undefined}>
      {dot && time.realtime && <span className="live-dot" role="img" aria-label={t("departures.realtime")} />}
      {l.kind === "now" ? (
        t("departures.now")
      ) : l.kind === "min" ? (
        <span className="wait-min" data-rolling={rolling || undefined}>
          {l.minutes}
          <span className="sr-only"> {t("departures.min")}</span>
        </span>
      ) : (
        l.text
      )}
    </span>
  );
}

/** One line badge from a departure row's route, with ⚠ when the line is disrupted now. */
export function RowBadge({ row, size }: { row: Pick<DepartureRow, "route" | "routeId">; size: number }) {
  const rules = useShapeRules();
  const disrupted = useDisruptions().has(row.routeId);
  const r = row.route;
  const name = r ? badgeText(r.shortName, r.id.split(":")[0], r.type, r.mode) : row.routeId.split(":")[1] ?? row.routeId;
  return (
    <AlertMark on={disrupted}>
      <LineBadge
        name={name}
        color={r?.color || "888888"}
        textColor={r?.textColor || "FFFFFF"}
        shape={r ? shapeFor(r, rules.data) : "circle"}
        size={size}
      />
    </AlertMark>
  );
}

/** "Modérée" with three little people, as many filled as M's level (§1i: only when M gives it). */
export function Crowd({ level }: { level: 1 | 2 | 3 }) {
  const { t } = useTranslation();
  return (
    <span className="crowd" data-level={level}>
      <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true" focusable="false">
        {[0, 9, 18].map((x, i) => (
          <g key={x} className={i < level ? "on" : "off"}>
            <circle cx={x + 4} cy="3.2" r="2.4" />
            <path d={`M${x} 12a4 4 0 0 1 8 0z`} />
          </g>
        ))}
      </svg>
      <span className="sr-only">{t("departures.crowd")} : </span>
      {t(`departures.crowdLevel.${level}`)}
    </span>
  );
}

/**
 * Stop screen V6 plain (§1i): one row per line + direction, ordered by line. Badge, destination
 * with its town under it, next time (● = real time) with crowding under it, then the following
 * time behind a short divider. No labels, no captions.
 */
export function StopDepartures({
  groups,
  now,
  label,
  stopCode,
}: {
  groups: LineGroup[];
  now: number;
  label: string;
  stopCode: string;
}) {
  const { t } = useTranslation();
  const cascade = useFirstShow(`stop:${stopCode}`);
  return (
    <ul className="stop-rows" data-block="stop-rows" aria-label={label} data-cascade={cascade || undefined}>
      {groups.flatMap((g) =>
        g.directions.map((d) => {
          const [next, then] = d.times;
          return (
            <li key={d.key}>
              {/* The whole row opens the line, on this direction, with this stop highlighted. */}
              <Link className="stop-row" to={lineHref(d.routeId, stopCode, d.headsign)}>
              <RowBadge row={d} size={30} />
              <span className="stop-row-dest">
                <span className="stop-row-name">{d.headsign}</span>
                {d.town && <span className="stop-row-town">{d.town}</span>}
              </span>
              <span className="stop-row-next">
                <Wait time={next} now={now} />
                {next.crowd && <Crowd level={next.crowd} />}
              </span>
              <span className="stop-row-then">
                {then && (
                  <>
                    <span className="sr-only">{t("departures.then")} </span>
                    <Wait time={then} now={now} dot={false} />
                  </>
                )}
              </span>
              </Link>
            </li>
          );
        })
      )}
    </ul>
  );
}
