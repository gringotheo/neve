import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { ModalSheet } from "./ModalSheet";
import { BackIcon, CheckIcon, ChevronIcon } from "./Icons";
import { SegmentedControl } from "./SegmentedControl";
import { addDays } from "../lib/timetable";

const locale = (lang: string) => (lang === "en" ? "en-GB" : "fr-FR");
const fmt = (lang: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale(lang), { timeZone: "UTC", ...opts });
/** "2026-11-16" → a Date at noon UTC (no time-zone surprises when formatting the day). */
const dayDate = (date: string) => new Date(`${date}T12:00:00Z`);
const monthOf = (date: string) => date.slice(0, 7); // "2026-11"

function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Days of a month as "YYYY-MM-DD", with blanks before the 1st so Monday is the first column. */
function monthGrid(month: string): (string | null)[] {
  const first = `${month}-01`;
  const lead = (dayDate(first).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; monthOf(d) === month; d = addDays(d, 1)) cells.push(d);
  return cells;
}

interface DateProps {
  open: boolean;
  value: string;
  /** Grenoble's today: earlier days are greyed out (M has no past timetables to show). */
  today: string;
  onClose: () => void;
  onPick: (date: string) => void;
  /** Days the line doesn't run, from M's line calendar (Horaires): greyed like past days. */
  noService?: (date: string) => boolean;
}

/**
 * Month calendar in a small sheet (preview approved without shortcuts):
 * today marked with a dot, past days greyed, ‹ › change month, tapping a day picks it and closes.
 */
export function DateSheet({ open, value, today, onClose, onPick, noService }: DateProps) {
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState(monthOf(value));
  useEffect(() => {
    if (open) setMonth(monthOf(value));
  }, [open, value]);
  const lang = i18n.language;
  const weekdays = Array.from({ length: 7 }, (_, i) => fmt(lang, { weekday: "narrow" }).format(dayDate(addDays("2026-11-16", i)))); // a Monday
  const long = fmt(lang, { weekday: "long", day: "numeric", month: "long" });

  return (
    <ModalSheet open={open} onClose={onClose} title={t("schedule.date")} closeLabel={t("layers.close")}>
      <div className="calendar">
        <div className="calendar-month">
          <button
            type="button"
            className="calendar-nav"
            aria-label={t("schedule.prevMonth")}
            disabled={month <= monthOf(today)}
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <BackIcon size={20} />
          </button>
          <p className="calendar-title" aria-live="polite">
            {fmt(lang, { month: "long", year: "numeric" }).format(dayDate(`${month}-15`))}
          </p>
          <button type="button" className="calendar-nav" aria-label={t("schedule.nextMonth")} onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronIcon size={20} />
          </button>
        </div>
        <div className="calendar-grid">
          {weekdays.map((w, i) => (
            <span key={i} className="calendar-wd" aria-hidden="true">
              {w}
            </span>
          ))}
          {monthGrid(month).map((d, i) => {
            const off = !!d && !!noService?.(d) && d >= today;
            return d ? (
              <button
                key={d}
                type="button"
                className="calendar-day"
                aria-label={off ? t("schedule.noService", { day: long.format(dayDate(d)) }) : long.format(dayDate(d))}
                aria-pressed={d === value}
                aria-current={d === today ? "date" : undefined}
                data-no-service={off || undefined}
                disabled={d < today || off}
                onClick={() => {
                  onPick(d);
                  onClose();
                }}
              >
                {Number(d.slice(8))}
              </button>
            ) : (
              <span key={`blank-${i}`} />
            );
          })}
        </div>
      </div>
    </ModalSheet>
  );
}

const ROW = 40; // px, one wheel row

/** One wheel column: scroll / flick, or arrow keys (a spin button for screen readers). */
function WheelColumn({
  label,
  values,
  index,
  onIndex,
}: {
  label: string;
  values: string[];
  index: number;
  onIndex: (i: number) => void;
}) {
  const col = useRef<HTMLDivElement>(null);
  // Put the wheel on the current value when it opens (before paint: no visible jump).
  useLayoutEffect(() => {
    if (col.current) col.current.scrollTop = index * ROW;
    // only on mount: afterwards the scroll position is the source of truth
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const go = (i: number) => {
    const n = Math.max(0, Math.min(values.length - 1, i));
    onIndex(n);
    // Jump, don't glide: a smooth scroll would report in-between rows while keys are pressed.
    if (col.current) col.current.scrollTop = n * ROW;
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 3, PageUp: -3 }[e.key];
    if (step) {
      e.preventDefault();
      go(index + step);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      go(e.key === "Home" ? 0 : values.length - 1);
    }
  };
  return (
    <div
      ref={col}
      className="wheel-col"
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={values.length - 1}
      aria-valuenow={index}
      aria-valuetext={values[index]}
      onKeyDown={onKey}
      onScroll={(e) => {
        const i = Math.round(e.currentTarget.scrollTop / ROW);
        if (i !== index && i >= 0 && i < values.length) onIndex(i);
      }}
    >
      <div className="wheel-pad" aria-hidden="true" />
      {values.map((v, i) => (
        <div key={v} className="wheel-item" data-on={i === index || undefined} aria-hidden="true" onClick={() => go(i)}>
          {v}
        </div>
      ))}
      <div className="wheel-pad" aria-hidden="true" />
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

export type TripKind = "depart" | "arrive";

interface TimeProps {
  open: boolean;
  /** Minutes since midnight. */
  value: number;
  onClose: () => void;
  onPick: (minutes: number) => void;
  /**
   * Itinéraire: Départ / Arrivée tabs over the wheel and a "Maintenant"
   * line; "Terminé" gives the kind with the minutes. Horaires leaves it out and keeps the plain wheel.
   */
  trip?: {
    kind: TripKind;
    isNow: boolean;
    onPick: (minutes: number, kind: TripKind) => void;
    onNow: () => void;
  };
}

/** Hour : minute wheel (5-minute steps) in a small sheet, then "Terminé". */
export function TimeSheet({ open, value, onClose, onPick, trip }: TimeProps) {
  const { t } = useTranslation();
  // A fresh wheel each time it opens, starting on the shown time.
  const [session, setSession] = useState(0);
  useEffect(() => {
    if (open) setSession((n) => n + 1);
  }, [open]);
  return (
    <ModalSheet open={open} onClose={onClose} title={t("schedule.hour")} closeLabel={t("layers.close")}>
      <WheelBody key={session} value={value} onPick={onPick} onClose={onClose} trip={trip} />
    </ModalSheet>
  );
}

function WheelBody({ value, onClose, onPick, trip }: Omit<TimeProps, "open">) {
  const { t } = useTranslation();
  const [h, setH] = useState(Math.floor(value / 60));
  const [m, setM] = useState(Math.round((value % 60) / 5) % 12);
  const [kind, setKind] = useState<TripKind>(trip?.kind ?? "depart");
  return (
    <div className="wheel-sheet">
      {trip && (
        // One compact row: Départ / Arrivée, then "Maintenant" as a pill (the tabs were far too big and the "Maintenant" line looked odd).
        <div className="wheel-kind">
          <SegmentedControl
            label={t("route.whenTitle")}
            options={[
              { value: "depart", label: t("route.depart") },
              { value: "arrive", label: t("route.arrive") },
            ]}
            value={kind}
            onChange={setKind}
          />
          <button
            type="button"
            className="wheel-now"
            aria-pressed={trip.isNow}
            onClick={() => {
              trip.onNow();
              onClose();
            }}
          >
            {trip.isNow && <CheckIcon size={16} />}
            <span>{t("route.now")}</span>
          </button>
        </div>
      )}
      <div className="wheel">
        <div className="wheel-band" aria-hidden="true" />
        <WheelColumn label={t("schedule.hours")} values={HOURS} index={h} onIndex={setH} />
        <span className="wheel-colon" aria-hidden="true">
          :
        </span>
        <WheelColumn label={t("schedule.minutes")} values={MINUTES} index={m} onIndex={setM} />
      </div>
      <button
        type="button"
        className="primary-button"
        onClick={() => {
          if (trip) trip.onPick(h * 60 + m * 5, kind);
          else onPick(h * 60 + m * 5);
          onClose();
        }}
      >
        {t("schedule.ok")}
      </button>
    </div>
  );
}
