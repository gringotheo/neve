import type {
  AgencyProps,
  CamProps,
  BikeAgencyProps,
  BikeLockerProps,
  CarpoolProps,
  IrveProps,
  ParkingLive,
  ParkingProps,
  PointFeature,
} from "../api/types";
import { displayCase, townFromAddress } from "./displayCase";

/**
 * Map layers (all six, off by default). Each layer is one
 * `/points/json` type of M's API, shown as M sends it (names and addresses untouched, only
 * double spaces cleaned).
 */
export type PoiKind = "parking" | "ev" | "bikeLocker" | "bikeAgency" | "carpool" | "agency" | "citiz" | "voi" | "cam";

/** Where a layer's switch sits in "Sur la carte". */
export type PoiGroup = "services" | "route";

/**
 * Layer order in the "Layers" sheet. `apiType` = M's `points/json?types=` value; Citiz and Voi
 * come from M's GBFS feeds instead (`lib/sharedMobility.ts`). Citiz +
 * Voi join "Services"; webcams sit in "Route" with road traffic (which is lines, not pins).
 */
export const POI_LAYERS: { kind: PoiKind; group: PoiGroup; apiType?: string }[] = [
  { kind: "parking", group: "services", apiType: "parking" },
  { kind: "ev", group: "services", apiType: "irve" },
  { kind: "bikeLocker", group: "services", apiType: "MVC" },
  { kind: "bikeAgency", group: "services", apiType: "MVA" },
  { kind: "carpool", group: "services", apiType: "autostop" },
  { kind: "agency", group: "services", apiType: "agenceM" },
  { kind: "citiz", group: "services" },
  { kind: "voi", group: "services" },
  { kind: "cam", group: "route", apiType: "CAM" },
];

interface PoiBase {
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** Street address as M sends it (may already hold the town). */
  address?: string;
  city?: string;
}

export interface ParkingPoi extends PoiBase {
  kind: "parking";
  places: number;
  /** Places for P+R users (0 = a plain car park). */
  prPlaces: number;
  free: boolean;
  /** Multi-storey / underground rather than an open-air lot. */
  covered: boolean;
  heightCm: number | null;
  price1h: number | null;
  price24h: number | null;
}

export type PlugType = "type2" | "ccs" | "chademo" | "ef";

export interface EvPoi extends PoiBase {
  kind: "ev";
  plugs: number;
  maxKw: number | null;
  plugTypes: PlugType[];
  access: string;
  hours: string;
  operator: string;
}

export interface BikeLockerPoi extends PoiBase {
  kind: "bikeLocker";
  places: number;
  /** As sent: "Minibox", "MvéloBox", "Consigne collective". */
  lockerType: string;
}

export interface BikeAgencyPoi extends PoiBase {
  kind: "bikeAgency";
}

export interface CarpoolPoi extends PoiBase {
  kind: "carpool";
  places: number | null;
  service?: string;
}

export interface AgencyPoi extends PoiBase {
  kind: "agency";
  phone: string | null;
  /** Opening hours Monday → Sunday as sent ("8:00-18:30", "Fermée"), null when unknown. */
  hours: (string | null)[];
}

/** One car of a Citiz station. */
export interface CitizCar {
  id: string;
  /** "Toyota Yaris", as sent. */
  model: string;
  /** "combustion" | "electric" | "hybrid"… as sent. */
  propulsion: string;
  /** 0–1; null when M sends none or 0 (= unknown on 33 of 543 cars). */
  fuel: number | null;
  /** Free now, booked, or out of service (`is_disabled`: 2 of the 4 cars at Randon). */
  state: "free" | "booked" | "off";
}

/** A Citiz car-sharing station. Free cars are counted from the cars, which are fresh. */
export interface CitizPoi extends PoiBase {
  kind: "citiz";
  /** Places as M sends them (`capacity`), when sent. */
  capacity: number | null;
  cars: CitizCar[];
  /** Cheapest rate of the cars here: price per `minutes` + per km, from M's pricing plans. */
  price: { perStep: number; minutes: number; perKm: number | null } | null;
  /** When the cars' feed was made (ms). */
  at: number | null;
}

/** A Voi scooter or bike for hire right now (reserved and broken ones are left out). */
export interface VoiPoi extends PoiBase {
  kind: "voi";
  vehicle: "scooter" | "bike";
  rangeKm: number | null;
  /** Unlock fee and price per minute, from Voi's pricing plan. */
  unlock: number | null;
  perMinute: number | null;
  /** Voi's own link that opens its app. */
  appUrl: string | null;
}

/** A road webcam: its latest short video, when it has one right now (3 of 6). */
export interface CamPoi extends PoiBase {
  kind: "cam";
  video: { url: string; at: number } | null;
}

export type Poi = ParkingPoi | EvPoi | BikeLockerPoi | BikeAgencyPoi | CarpoolPoi | AgencyPoi | CitizPoi | VoiPoi | CamPoi;

/**
 * One space, trimmed (same cleanup as stop names), and a text M sends all in capitals shown in
 * normal case (`displayCase`). Words are never changed.
 */
const clean = (s: string | null | undefined): string | undefined => {
  const out = displayCase((s ?? "").replace(/\s+/g, " ").trim());
  return out || undefined;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function position(f: PointFeature<unknown>): { lon: number; lat: number } | null {
  const [lon, lat] = f.geometry?.coordinates ?? [];
  return typeof lon === "number" && typeof lat === "number" && Number.isFinite(lon) && Number.isFinite(lat)
    ? { lon, lat }
    : null;
}

/** Features without a usable position or name are skipped (never placed somewhere invented). */
function parseEach<P>(features: PointFeature<P>[], make: (p: P) => Omit<Poi, "lon" | "lat"> | null): Poi[] {
  return features.flatMap((f) => {
    const pos = position(f);
    const poi = pos && f.properties ? make(f.properties) : null;
    return poi && poi.name ? [{ ...poi, ...pos } as Poi] : [];
  });
}

const PLUG_FIELDS: [PlugType, keyof IrveProps["pdc"][number]][] = [
  ["type2", "prise_type_2"],
  ["ccs", "prise_type_combo_ccs"],
  ["chademo", "prise_type_chademo"],
  ["ef", "prise_type_ef"],
];

/** Turns the raw features of one layer into map points. */
export function parsePois(kind: PoiKind, features: PointFeature<unknown>[]): Poi[] {
  switch (kind) {
    case "parking":
      return parseEach(features as PointFeature<ParkingProps>[], (p) => ({
        kind,
        id: p.id,
        name: clean(p.nom) ?? "",
        address: clean(p.adresse),
        city: clean(p.commune),
        places: num(p.nb_places) ?? 0,
        prPlaces: num(p.nb_pr) ?? 0,
        free: p.gratuit === true,
        covered: p.type_ouvrage === "ouvrage",
        heightCm: num(p.hauteur_max),
        price1h: num(p.tarif_1h),
        price24h: num(p.tarif_24h),
      }));
    case "ev":
      return parseEach(features as PointFeature<IrveProps>[], (p) => {
        const plugs = Array.isArray(p.pdc) ? p.pdc : [];
        const kws = plugs.map((x) => num(x.puissance_nominale)).filter((x): x is number => x !== null);
        return {
          kind,
          id: p.id,
          name: clean(p.nom_station) ?? "",
          address: clean(p.adresse_station),
          // No town field for EV stations: the one ending M's address.
          city: clean(townFromAddress(p.adresse_station)),
          plugs: num(p.nbre_pdc) ?? plugs.length,
          maxKw: kws.length ? Math.max(...kws) : null,
          plugTypes: PLUG_FIELDS.filter(([, field]) => plugs.some((x) => x[field] === "true")).map(([t]) => t),
          access: clean(p.condition_acces) ?? "",
          hours: clean(p.horaires) ?? "",
          operator: clean(p.nom_enseigne) ?? clean(p.nom_operateur) ?? "",
        };
      });
    case "bikeLocker":
      return parseEach(features as PointFeature<BikeLockerProps>[], (p) => ({
        kind,
        id: String(p.id),
        name: clean(p.LIBELLE) ?? "",
        address: clean(p.ADRESSE),
        city: clean(p.COMMUNE),
        places: num(p.TOTAL) ?? 0,
        lockerType: clean(p.type_consigne_sit) ?? "",
      }));
    case "bikeAgency":
      return parseEach(features as PointFeature<BikeAgencyProps>[], (p) => ({
        kind,
        id: p.id,
        name: clean(p.LIBELLE) ?? "",
        address: clean(p.ADRESSE),
        city: clean(p.commune),
      }));
    case "carpool":
      return parseEach(features as PointFeature<CarpoolProps>[], (p) => ({
        kind,
        id: p.id,
        name: clean(p.nom_lieu) ?? "",
        address: clean(p.ad_lieu),
        city: clean(p.com_lieu),
        places: num(p.nbre_pl),
        service: clean(p.service),
      }));
    case "agency":
      return parseEach(features as PointFeature<AgencyProps>[], (p) => ({
        kind,
        id: p.id,
        name: clean(p.NOM) ?? "",
        address: clean(p.RUE),
        city: clean(p.COMMUNE),
        phone: clean(p.TELEPHONE) ?? null,
        hours: [
          p.HORAIRES_LUNDI,
          p.HORAIRES_MARDI,
          p.HORAIRES_MERCREDI,
          p.HORAIRES_JEUDI,
          p.HORAIRES_VENDREDI,
          p.HORAIRES_SAMEDI,
          p.HORAIRES_DIMANCHE,
        ].map((h) => clean(h) ?? null),
      }));
    case "cam":
      return parseEach(features as PointFeature<CamProps>[], (p) => ({
        kind,
        id: p.CODE,
        name: clean(p.LIBELLE) ?? "",
        city: clean(p.commune),
        video: null,
      }));
    // From M's GBFS feeds, not `points/json` (lib/sharedMobility.ts).
    case "citiz":
    case "voi":
      return [];
  }
}

/**
 * Live free places older than this are not shown as live: M's feed was already ~30 min behind
 * when checked, so the card says the time it was measured; past an hour it's
 * treated as no live data.
 */
export const PARKING_LIVE_MAX_AGE_MS = 60 * 60 * 1000;

/** Free places right now for one car park, or null when M sends none (46 of 72) or too old. */
export function parkingFree(live: ParkingLive | undefined, nowMs: number): { free: number; at: number } | null {
  const free = num(live?.nb_places_libres);
  const at = num(live?.time);
  if (free === null || at === null || nowMs - at > PARKING_LIVE_MAX_AGE_MS) return null;
  return { free, at };
}

/** The picture of a pin: its kind's, except a Voi bike (a Voi pin is a scooter by default). */
export type PinIcon = PoiKind | "voiBike";

/** Every pin picture the map needs. */
export const PIN_ICONS: PinIcon[] = [...POI_LAYERS.map((l) => l.kind), "voiBike"];

export const pinIcon = (p: Poi): PinIcon => (p.kind === "voi" && p.vehicle === "bike" ? "voiBike" : p.kind);

/** Properties of one pin on the map. */
export interface PoiPinProps {
  /** "parking:38185-P-003": the `?lieu=` value that opens its card. */
  key: string;
  kind: PoiKind;
  icon: PinIcon;
  /** The live number of its pill: free places of a car park, free Citiz cars, else "". */
  label: string;
  /** Lower draws first and wins collisions: car parks, then agencies, then the rest. */
  sort: number;
}

const SORT: Record<PoiKind, number> = { parking: 0, cam: 1, agency: 2, bikeAgency: 3, citiz: 4, bikeLocker: 5, ev: 6, carpool: 7, voi: 8 };

/** Free Citiz cars of a station right now. */
export const citizFree = (p: CitizPoi) => p.cars.filter((c) => c.state === "free").length;

export const poiKey = (p: Pick<Poi, "kind" | "id">) => `${p.kind}:${p.id}`;

/** "parking:38185-P-003" → its kind and id; null for anything else. */
export function parsePoiKey(key: string | null): { kind: PoiKind; id: string } | null {
  const i = key?.indexOf(":") ?? -1;
  if (!key || i < 1) return null;
  const kind = key.slice(0, i) as PoiKind;
  return POI_LAYERS.some((l) => l.kind === kind) && i < key.length - 1 ? { kind, id: key.slice(i + 1) } : null;
}

/** The pins of the layers that are on. A car park with live free places, and a Citiz station, show their number. */
export function buildPoiGeoJSON(
  pois: Poi[],
  live: Record<string, ParkingLive> | undefined,
  nowMs: number
): GeoJSON.FeatureCollection<GeoJSON.Point, PoiPinProps> {
  return {
    type: "FeatureCollection",
    features: pois.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: {
        key: poiKey(p),
        kind: p.kind,
        icon: pinIcon(p),
        label:
          p.kind === "parking"
            ? String(parkingFree(live?.[p.id], nowMs)?.free ?? "")
            : p.kind === "citiz"
              ? String(citizFree(p))
              : "",
        sort: SORT[p.kind],
      },
    })),
  };
}
