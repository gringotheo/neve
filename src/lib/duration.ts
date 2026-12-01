import type { TFunction } from "i18next";

/** Minutes split into hours + minutes from 60 on: 67 → { h: 1, m: 7 }, 45 → { h: 0, m: 45 }. */
export function hoursMinutes(minutes: number): { h: number; m: number } {
  const n = Math.max(0, Math.round(minutes));
  return { h: Math.floor(n / 60), m: n % 60 };
}

/**
 * A trip's or a step's length: "45 min", "1 h 7 min", "2 h" ("67 min" and
 * "108 min à pied" were hard to read).
 */
export function durationText(t: TFunction, minutes: number): string {
  const { h, m } = hoursMinutes(minutes);
  if (!h) return t("route.minutes", { n: m });
  return m ? t("route.hoursMinutes", { h, m }) : t("route.hours", { h });
}
