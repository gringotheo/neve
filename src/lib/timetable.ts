import type { TimetableDirection } from "../api/types";

/**
 * Time helpers for M's timetable. M thinks in Grenoble wall-clock time; its `/ficheHoraires`
 * `time` parameter is that wall-clock time written as if it were UTC (§1h API facts), and its
 * answers count seconds since the day's midnight. A "wall" moment = a date + minutes of day.
 */
export interface Wall {
  /** "2026-11-16" */
  date: string;
  /** Minutes since midnight, 0–1439. */
  minutes: number;
}

const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** The Grenoble wall clock at a real instant. */
export function wallAt(nowMs: number): Wall & { seconds: number } {
  const p = Object.fromEntries(parts.formatToParts(new Date(nowMs)).map((x) => [x.type, x.value]));
  const minutes = Number(p.hour) * 60 + Number(p.minute);
  return { date: `${p.year}-${p.month}-${p.day}`, minutes, seconds: minutes * 60 + Number(p.second) };
}

/** Today and the current minute, on Grenoble's wall clock. */
export function nowWall(): Wall {
  const w = wallAt(Date.now());
  return { date: w.date, minutes: w.minutes };
}

/** The value M wants in `time=`: the wall clock written as UTC. */
export function wallMs({ date, minutes }: Wall): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
}

/** Back from M's `prevTime` / `nextTime`. */
export function fromWallMs(ms: number): Wall {
  const d = new Date(ms);
  const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return { date, minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/**
 * True when M's page holds only times before the one asked (seconds since midnight): after the
 * day's last departure M sends the same day's first trips, already past (seen on bus 15 at 21:36,
 * 05:57 that morning, while Saturday's first is 06:03).
 */
export function pageBefore(arrets: { trips: (number | string)[] }[], askedSeconds: number): boolean {
  const times = arrets.flatMap((a) => a.trips.map(timeAt)).filter((x): x is number => x !== null);
  return times.length > 0 && Math.max(...times) < askedSeconds;
}

/** "2026-11-16" + n days. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 61500 → "17:05"; past midnight (88200) → "00:30". */
export function clockOf(secondsOfDay: number): string {
  const m = Math.floor(secondsOfDay / 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** A stop's time, or null when that trip does not serve it (short-turn) or M sends no number. */
export function timeAt(value: number | string | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * The next `n` scheduled times at every stop, from one big page asked well before now (a trip
 * that left the first stop 40 min ago may still be on its way). Seconds since midnight.
 */
export function nextTimesPerStop(dir: TimetableDirection, nowSecondsOfDay: number, n = 2): number[][] {
  return dir.arrets.map((stop) =>
    stop.trips
      .map(timeAt)
      .filter((t): t is number => t !== null && t >= nowSecondsOfDay)
      .sort((a, b) => a - b)
      .slice(0, n)
  );
}

/** "Direction L'Étoile": a direction is named after its last stop. */
export function terminusOf(dir: TimetableDirection): string {
  return dir.arrets[dir.arrets.length - 1]?.name ?? "";
}

/**
 * A direction's name, from where its trips really end. `terminusOf` (the
 * page's last stop) changed with the trips asked: tram C read "Plaine des Sports" on the stops
 * and "Université – Condillac" on the fiche. Counted per trip (its last stop with a time): the
 * most common end names it; a second end with at least `share` of the trips is a real branch and
 * is named too ("Les Arnauds / Chenevières", line 15); fewer = short turns, left out. A branch
 * also needs 3 trips: on a small page (the fiche's 3 trips, before the big page is in) one odd
 * trip is 33 % and would rename the direction.
 */
export function directionName(dir: TimetableDirection, share = 0.25): string {
  const ends = new Map<string, number>();
  const n = Math.max(0, ...dir.arrets.map((a) => a.trips.length));
  for (let i = 0; i < n; i++) {
    let last: string | null = null;
    for (const a of dir.arrets) if (timeAt(a.trips[i]) !== null) last = a.name;
    if (last) ends.set(last, (ends.get(last) ?? 0) + 1);
  }
  const total = [...ends.values()].reduce((x, y) => x + y, 0);
  if (!total) return terminusOf(dir);
  return [...ends]
    .sort((a, b) => b[1] - a[1])
    .filter(([, count], k) => k === 0 || (count >= 3 && count / total >= share))
    .slice(0, 2)
    .map(([name]) => name)
    .join(" / ");
}

/** Whole days from `from` to `to` ("2026-11-16" → "2026-11-17" = 1). */
export function daysBetween(from: string, to: string): number {
  const ms = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/**
 * One row per stop: M sends a stop once per platform it uses ("Chavant" twice on tram C, quays
 * SEM:2273 and SEM:2255 of the same stop GENCHV, a trip passing one or the other). Next to each other with the same `parentStation.code` = the same stop:
 * kept as one row, each trip's time from whichever platform it uses. Different stops are never
 * merged (twin stops of two networks have different codes).
 */
export function mergePlatforms(d: TimetableDirection): TimetableDirection {
  const arrets: TimetableDirection["arrets"] = [];
  for (const a of d.arrets) {
    const prev = arrets[arrets.length - 1];
    if (prev && prev.parentStation.code === a.parentStation.code) {
      const n = Math.max(prev.trips.length, a.trips.length);
      arrets[arrets.length - 1] = {
        ...prev,
        trips: Array.from({ length: n }, (_, i) => (typeof prev.trips[i] === "number" ? prev.trips[i] : (a.trips[i] ?? prev.trips[i]))),
      };
    } else arrets.push(a);
  }
  return arrets.length === d.arrets.length ? d : { ...d, arrets };
}
