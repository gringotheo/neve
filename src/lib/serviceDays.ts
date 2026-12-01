import type { RouteCalendar } from "../api/types";

/**
 * The days a line runs, from M's `routes/{id}/calendar`: every service day
 * of a period, as UTC instants of Grenoble's midnight ("2026-11-16T23:00:00.000Z" = 17 Nov). Tram
 * A lists all 45 days; a line that skips days lists fewer. Outside the period M says nothing:
 * those days are never treated as without service.
 */
const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });

/** "2026-11-16T23:00:00.000Z" → "2026-11-17" (Grenoble's date); null if unreadable. */
export function gbDate(iso: string): string | null {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : parisDay.format(t);
}

/** A check "does M say this line doesn't run that day?" (date "YYYY-MM-DD"). */
export function noServiceCheck(cal: RouteCalendar | undefined): (date: string) => boolean {
  const from = cal && gbDate(cal.startDate);
  const to = cal && gbDate(cal.endDate);
  if (!cal || !from || !to || !Array.isArray(cal.calendar) || cal.calendar.length === 0) return () => false;
  const days = new Set(cal.calendar.map(gbDate).filter((d): d is string => d !== null));
  return (date) => date >= from && date <= to && !days.has(date);
}
