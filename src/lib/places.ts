import type { PlaceFeature } from "../api/types";

/**
 * A start or end of a trip: the user's position (resolved only when a search starts), a stop,
 * a named place or a street address. Positions are [lat, lon] in degrees.
 */
export type TripPoint =
  | { kind: "me" }
  | { kind: "stop"; code: string; name: string; town: string; lat: number; lon: number }
  | { kind: "place" | "address"; id: string; name: string; town: string; lat: number; lon: number };

/** "12 rue Félix Poulat" → { number: "12", rest: "rue Félix Poulat" }. M's search answers 204 with the number. */
export function splitHouseNumber(query: string): { number: string | null; rest: string } {
  const m = /^\s*(\d{1,4})\s*(bis|ter)?\s*,?\s+(.+)$/i.exec(query);
  if (!m) return { number: null, rest: query.trim() };
  return { number: m[1] + (m[2] ? ` ${m[2].toLowerCase()}` : ""), rest: m[3].trim() };
}

const areaRank = (f: PlaceFeature) => (f.properties.epci === "LaMetro" ? 0 : f.properties.epci ? 1 : 2);

/**
 * M's results as trip points, best first. M sorts badly (Voiron before Grenoble):
 * the Grenoble area comes first, then M's own `importance`. With a house number,
 * a street that knows it gives that exact door; one that doesn't stays, at the street's point.
 * Same name + town once.
 */
type NamedPoint = Extract<TripPoint, { kind: "place" | "address" }>;

export function rankPlaces(features: PlaceFeature[], number: string | null, limit = 6): NamedPoint[] {
  const seen = new Set<string>();
  return [...features]
    .sort((a, b) => areaRank(a) - areaRank(b) || (b.properties.importance ?? 0) - (a.properties.importance ?? 0))
    .flatMap((f): NamedPoint[] => {
      const p = f.properties;
      const key = `${p.LIBELLE}|${p.COMMUNE}`.toLowerCase();
      if (seen.has(key)) return [];
      seen.add(key);
      const [lon, lat] = f.geometry.coordinates;
      if (p.type === "rue") {
        const door = number ? p.numero?.[number.split(" ")[0]] : undefined;
        return [
          {
            kind: "address",
            id: `${p.id}${door ? `#${number}` : ""}`,
            name: door ? `${number} ${p.LIBELLE}` : p.LIBELLE,
            town: p.COMMUNE,
            lat: door?.lat ?? lat,
            lon: door?.lon ?? lon,
          },
        ];
      }
      return [{ kind: "place", id: String(p.id), name: p.LIBELLE, town: p.COMMUNE, lat, lon }];
    })
    .slice(0, limit);
}

/** Stop name → the towns that have a stop by that name (visible stops only). */
export function townsByStopName(stops: { name: string; city: string; visible?: boolean }[]): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const s of stops) {
    if (s.visible === false) continue;
    const set = m.get(s.name) ?? new Set<string>();
    set.add(s.city);
    m.set(s.name, set);
  }
  return m;
}

/**
 * The words for a chosen point (the town only when the name alone could mean
 * several places). A stop: its name, plus the town when another town has a stop of that name
 *. A street: always its town (street names repeat). A place: its name.
 * The user's position is named by the screen (`me`).
 */
export function pointLabel(p: TripPoint, me: string, towns: Map<string, Set<string>>): string {
  if (p.kind === "me") return me;
  if (p.kind === "address") return p.town ? `${p.name}, ${p.town}` : p.name;
  if (p.kind === "stop" && (towns.get(p.name)?.size ?? 0) > 1 && p.town) return `${p.name}, ${p.town}`;
  return p.name;
}
