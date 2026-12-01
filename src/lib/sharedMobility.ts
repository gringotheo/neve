import type {
  CamVideo,
  CitizStation,
  CitizVehicle,
  CitizVehicleType,
  GbfsPlan,
  GbfsText,
  VoiVehicle,
} from "../api/types";
import { API_BASE } from "../config";
import { displayCase, townFromAddress } from "./displayCase";
import type { CamPoi, CitizCar, CitizPoi, VoiPoi } from "./poi";

/**
 * Citiz car-sharing and Voi scooters/bikes from M's GBFS feeds, and
 * the webcams' videos. M's data as sent (names untouched but double spaces), with what real
 * answers showed:
 * - Citiz `current_range_meters` is 300000 on 537 of 543 cars: a placeholder, never shown;
 * - fuel 0 % on 33 cars means unknown: hidden;
 * - station counters (`station_status`) are often from 2024: free cars are counted from the cars.
 */

const clean = (s: string | null | undefined) => displayCase((s ?? "").replace(/\s+/g, " ").trim());
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** French text of a GBFS text list (else the first one). */
export function gbfsText(t: GbfsText | string | undefined): string {
  if (typeof t === "string") return t;
  return (t?.find((x) => x.language === "fr") ?? t?.[0])?.text ?? "";
}

/** "2026-11-19T17:14:59+01:00" (Citiz) or 1795104958 s (Voi) → ms. */
export function gbfsTime(v: string | number | undefined): number | null {
  if (finite(v)) return v * 1000;
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : t;
}

/** First rate band of a plan: what you pay at the start (later bands differ only for long rides). */
function firstRate(rates: GbfsPlan["per_min_pricing"]) {
  const r = rates?.[0];
  return r && finite(r.rate) ? r : null;
}

export function parseCitiz(
  stations: CitizStation[],
  vehicles: CitizVehicle[],
  types: CitizVehicleType[],
  plans: GbfsPlan[],
  updated: string | number | undefined
): CitizPoi[] {
  const typeById = new Map(types.map((t) => [t.vehicle_type_id, t]));
  const planById = new Map(plans.map((p) => [p.plan_id, p]));
  const carsAt = new Map<string, CitizVehicle[]>();
  for (const v of vehicles) {
    if (!v.station_id) continue;
    const list = carsAt.get(v.station_id) ?? [];
    list.push(v);
    carsAt.set(v.station_id, list);
  }
  const at = gbfsTime(updated);

  return stations.flatMap((s) => {
    const name = clean(gbfsText(s.name));
    if (!name || !finite(s.lat) || !finite(s.lon)) return [];
    const here = carsAt.get(s.station_id) ?? [];
    const cars: CitizCar[] = here.map((v) => {
      const type = typeById.get(v.vehicle_type_id);
      const fuel = v.current_fuel_percent;
      return {
        id: v.vehicle_id,
        model: clean(gbfsText(type?.name)),
        propulsion: type?.propulsion_type ?? "",
        fuel: finite(fuel) && fuel > 0 ? Math.min(1, fuel) : null,
        state: v.is_disabled ? "off" : v.is_reserved ? "booked" : "free",
      };
    });
    // Free cars first, then booked, then out of service; by model inside, so the list reads the
    // same at every refresh.
    const rank = { free: 0, booked: 1, off: 2 } as const;
    cars.sort((a, b) => rank[a.state] - rank[b.state] || a.model.localeCompare(b.model, "fr"));

    let price: CitizPoi["price"] = null;
    for (const v of here) {
      const plan = planById.get(typeById.get(v.vehicle_type_id)?.default_pricing_plan_id ?? "");
      const time = firstRate(plan?.per_min_pricing);
      if (!time || time.interval <= 0) continue;
      const km = firstRate(plan?.per_km_pricing);
      const cheaper = !price || time.rate / time.interval < price.perStep / price.minutes;
      if (cheaper) price = { perStep: time.rate, minutes: time.interval, perKm: km ? km.rate : null };
    }

    const address = clean(s.address) || undefined;
    return [
      {
        kind: "citiz",
        id: s.station_id,
        name,
        address,
        city: clean(townFromAddress(s.address)) || undefined,
        lat: s.lat,
        lon: s.lon,
        capacity: finite(s.capacity) ? s.capacity : null,
        cars,
        price,
        at,
      },
    ];
  });
}

export function parseVoi(vehicles: VoiVehicle[], plans: GbfsPlan[]): VoiPoi[] {
  const planById = new Map(plans.map((p) => [p.plan_id, p]));
  return vehicles.flatMap((v) => {
    if (v.is_reserved || v.is_disabled || !finite(v.lat) || !finite(v.lon) || !v.bike_id) return [];
    const plan = planById.get(v.pricing_plan_id ?? "");
    const minute = firstRate(plan?.per_min_pricing);
    return [
      {
        kind: "voi",
        id: v.bike_id,
        // The card's title comes from the vehicle ("Trottinette Voi"), in the user's language.
        name: "",
        lat: v.lat,
        lon: v.lon,
        vehicle: v.vehicle_type_id.includes("bike") ? "bike" : "scooter",
        rangeKm: finite(v.current_range_meters) ? Math.round(v.current_range_meters / 1000) : null,
        unlock: plan && finite(plan.price) ? plan.price : null,
        perMinute: minute && minute.interval > 0 ? minute.rate / minute.interval : null,
        appUrl: v.rental_uris?.ios ?? v.rental_uris?.android ?? null,
      },
    ];
  });
}

/** Gives each webcam its video of the moment (`/cam` lists only the ones that have one). */
export function withCamVideos(cams: CamPoi[], videos: CamVideo[]): CamPoi[] {
  const byName = new Map(videos.map((v) => [v.name, v]));
  return cams.map((c) => {
    const v = byName.get(c.id);
    return v && v.url && finite(v.time) ? { ...c, video: { url: new URL(v.url, API_BASE).toString(), at: v.time * 1000 } } : { ...c, video: null };
  });
}
