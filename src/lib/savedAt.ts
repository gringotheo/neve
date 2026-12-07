import { clockAt } from "./trips";
import { wallAt } from "./timetable";

/**
 * How old saved data is, for "Données de 14:32": the hour alone today, else the day too
 * ("5 déc." and "14:32" given apart, for the sentence around them).
 */
export function savedWhen(ms: number, nowMs: number, lang: string): { time: string; date: string | null } {
  const time = clockAt(ms);
  if (wallAt(ms).date === wallAt(nowMs).date) return { time, date: null };
  const date = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(ms);
  return { time, date };
}
