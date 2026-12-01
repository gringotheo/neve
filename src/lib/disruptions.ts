import type { TripSummary } from "./trips";
import type { TransitEvent } from "../api/types";
import { fold } from "./search";

/** A transit disruption, ready for the UI. */
export interface Disruption {
  code: string;
  /** Route ids it affects, "SEM:C3". */
  routeIds: string[];
  /** "fermeture de voiries Rue Aimé Pupin, Grenoble" (without the "C3 : " prefix). */
  title: string;
  /** "jusqu'au 01/01/2027 03:00", when M gives it. */
  when?: string;
  /** The full message. */
  body: string;
}

/** "SEM_C3" → "SEM:C3" (network, then line; the line itself may hold "_"). */
export function routeIdOfEventLine(line: string): string {
  const i = line.indexOf("_");
  return i > 0 ? `${line.slice(0, i)}:${line.slice(i + 1)}` : line;
}

/** "16/11/2026 16:12" → "202611161612", comparable as text. */
function sortable(date: string): string | null {
  const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)/.exec(date);
  return m ? `${m[3]}${m[2]}${m[1]}${m[4]}${m[5]}` : null;
}

// M's dates are Grenoble time, whatever the device's time zone.
const parisNow = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function sortableNow(nowMs: number): string {
  const p = Object.fromEntries(parisNow.formatToParts(new Date(nowMs)).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}${p.hour}${p.minute}`;
}

/**
 * Keep the transit events that affect lines and are running now (spec §1i: only
 * current dates). Road traffic, bike and future events are dropped.
 */
export function currentDisruptions(events: TransitEvent[], nowMs: number): Disruption[] {
  const now = sortableNow(nowMs);
  const out: Disruption[] = [];
  for (const e of events) {
    if (!e.visibleTC || !e.listeLigne) continue;
    const from = sortable(e.dateDebut);
    const to = sortable(e.dateFin);
    if ((from && from > now) || (to && to < now)) continue;
    const routeIds = e.listeLigne.split(",").map((l) => routeIdOfEventLine(l.trim())).filter(Boolean);
    const parts = e.texte.split("|").map((p) => p.trim());
    const head = parts[0] || e.titre;
    const when = parts.length > 2 && /^(jusqu|à partir|du |le )/i.test(parts[1]) ? parts[1] : undefined;
    const body = parts.slice(when ? 2 : 1).join("\n").trim() || e.description?.trim() || head;
    out.push({
      code: e.code,
      routeIds,
      // "C3 : fermeture de voiries…": the badge already says C3.
      title: head.replace(/^[^:]{1,12} : /, ""),
      when,
      body,
    });
  }
  return out;
}

/** Disruptions per route id. */
export function byRoute(list: Disruption[]): Map<string, Disruption[]> {
  const map = new Map<string, Disruption[]>();
  for (const d of list) {
    for (const id of d.routeIds) map.set(id, [...(map.get(id) ?? []), d]);
  }
  return map;
}

const squash = (text: string) => ` ${fold(text).replace(/\s+/g, " ").trim()} `;

/** Does M's message name this stop? ("…déviée en direction de Victor Hugo…") Whole words only. */
export function mentionsStop(d: Disruption, stopName: string): boolean {
  const name = squash(stopName);
  return name.trim() !== "" && squash(`${d.title} ${d.body}`).includes(name);
}

/** The ones naming the stop first, then the rest in their order. */
export function rankForStop(list: Disruption[], stopName: string): { near: Disruption[]; other: Disruption[] } {
  const near = list.filter((d) => mentionsStop(d, stopName));
  return { near, other: list.filter((d) => !near.includes(d)) };
}

/**
 * The trip's disruptions, said once at the top, on the trip sheet and in follow mode alike
 * (one rule for both): every disrupted line's, so
 * none is lost; AlertList shows 2, the rest behind "+ N".
 */
export function tripAlerts(trip: TripSummary, disruptions: Map<string, Disruption[]>) {
  const routes = [
    ...new Map(
      trip.legs.flatMap((l) => (l.kind === "ride" && l.route && (disruptions.get(l.route.id)?.length ?? 0) > 0 ? [[l.route.id, l.route] as const] : []))
    ).values(),
  ];
  return { routes, alerts: routes.flatMap((r) => disruptions.get(r.id) ?? []) };
}
