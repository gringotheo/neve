import type { AgencyProps, AirwebTicket, BikeAgencyProps, BikeLockerProps, CarpoolProps, Cluster, IrveProps, Itinerary, ParkingLive, ParkingProps, PatternStopTimes, PlaceFeature, PointFeature, Route, TimetableDirection, TransitEvent } from "../api/types";
import { daysBetween, wallAt } from "../lib/timetable";
import type { RouteTypeBlock } from "../lib/lineGroups";
import type { PolyFeature } from "../lib/networkGeo";
import type {
  AirAnswer,
  CamProps,
  CamVideo,
  CitizStation,
  CitizVehicle,
  CitizVehicleType,
  GbfsPlan,
  RouteCalendar,
  TrafficLevels,
  TrafficShape,
  VoiVehicle,
} from "../api/types";

// Small, real-shaped samples of the M API (values copied from live responses).

const route = (id: string, shortName: string, type: string, color: string, textColor = "FFFFFF"): Route => ({
  id,
  gtfsId: id,
  shortName,
  longName: `${shortName} long name`,
  color,
  textColor,
  mode: type === "TRAM" ? "TRAM" : "BUS",
  type,
});

export const ROUTES: Route[] = [
  route("SEM:A", "A", "TRAM", "3376B8"),
  route("SEM:C3", "C3", "CHRONO", "F5D24D", "000000"),
  route("SEM:16", "16", "PROXIMO", "33A457"),
  route("C38:T40", "T40", "C38_AUTRE", "009bdc"),
  route("SEM:101", "101", "SCOL", "777777"),
  route("SNC:C1", "C1", "SNC", "004da3"),
  route("SEM:NAVE", "NAVE", "NAVETTE", "533786"),
];

/** Same nesting as GET /api/front/config/routestypes_2. */
export const ROUTE_TYPES: RouteTypeBlock[] = [
  {
    type: ["SEM", "SE2", "GSV", "TPV", "NAT"],
    name: "M réso",
    linesbloc: [
      { type: "TRAM", name: "Lignes de Tram", logo_shape: "circle" },
      { type: "NAVETTE", name: "Bus Relais Tram", logo_shape: "circle" },
      { type: "CHRONO", name: "Lignes Chrono", logo_shape: "circle" },
      { type: "PROXIMO", name: "Lignes Proximo", logo_shape: "rounded" },
    ],
  },
  {
    type: ["C38", "TRA"],
    name: "Cars Région",
    linesbloc: [{ type: "C38_AUTRE", name: "Lignes Régulières", logo_shape: "rectangle" }],
  },
  { type: "SNC", name: "SNCF" },
];

export const CLUSTERS: Cluster[] = [
  { id: "SEM:VH", code: "SEM:GENVH", city: "Grenoble", name: "Victor Hugo", lat: 45.1891, lon: 5.7252, visible: true },
  { id: "SEM:CHAV", code: "SEM:GENCHAV", city: "Grenoble", name: "Chavant", lat: 45.1868, lon: 5.7322, visible: true },
  { id: "SEM:HID", code: "SEM:GENHID", city: "Grenoble", name: "Arrêt caché", lat: 45.18, lon: 5.72, visible: false },
];

export const LINE_SHAPES: PolyFeature[] = [
  { properties: { CODE: "SEM_A", shape: ["}pzrGqzra@d@o@"] } },
  { properties: { CODE: "SEM_16", shape: ["}pzrGqzra@d@o@", "}pzrGqzra@d@o@"] } },
  { properties: { CODE: "SE3_A", shape: ["}pzrGqzra@d@o@"] } }, // unknown route: skipped
  { properties: { CODE: "SEM_C3", shape: [] } }, // no geometry: skipped
];

type Passage = { in: number; realtime?: boolean; cancelled?: boolean; crowd?: 1 | 2 | 3 };

/**
 * GET /clusters/{code}/stoptimes, shaped like the live answer for Victor Hugo
 *, with passage times relative to `nowSec` (kept away from minute
 * boundaries so a test running a second late still reads the same minutes).
 */
export function stopTimes(nowSec: number): PatternStopTimes[] {
  const serviceDay = Math.floor(nowSec / 86400) * 86400 - 3600; // midnight, Grenoble time
  const pattern = (id: string, desc: string, lastStopName: string, dir: number, passages: Passage[]): PatternStopTimes => ({
    pattern: { id, desc, dir, shortDesc: desc.toUpperCase(), lastStop: "SEM:0000", lastStopName },
    times: passages.map((p, i) => {
      const t = Math.round(nowSec - serviceDay + p.in);
      return {
        stopId: "SEM:0907",
        stopName: "Grenoble, Victor Hugo",
        scheduledArrival: t,
        scheduledDeparture: t,
        realtimeArrival: t,
        realtimeDeparture: t,
        arrivalDelay: 0,
        departureDelay: 0,
        timepoint: true,
        realtime: p.realtime ?? true,
        realtimeState: p.realtime === false ? "SCHEDULED" : "UPDATED",
        serviceDay,
        tripId: `SEM:${id.length}${i}`,
        pickupType: "0",
        ...(p.cancelled !== undefined ? { cancelled: p.cancelled } : {}),
        // Live shape: occupancy is missing on many trips (C11 at Victor Hugo).
        ...(p.crowd ? { occupancyId: p.crowd, occupancy: ["Faible", "Modérée", "Forte"][p.crowd - 1] } : {}),
      };
    }),
  });
  return [
    pattern("SEM:C3:0:-307009802", "Centre du graphisme", "Échirolles, Centre du graphisme", 1, [
      { in: -120 },
      { in: 200 },
      { in: 560, cancelled: true },
      { in: 1100, cancelled: false },
    ]),
    pattern("SEM:A:1:972246520", "L'Étoile", "Le Pont-de-Claix, L'Étoile", 2, [{ in: 20, crowd: 2 }, { in: 330, crowd: 1 }, { in: 750 }, { in: 1230 }]),
    pattern("SEM:A:0:1907073374", "La Poya", "Fontaine, La Poya", 1, [{ in: 90 }, { in: 570 }]),
    pattern("SEM:A:0:-55555", "La Poya", "Fontaine, La Poya", 1, [{ in: 330 }]),
    pattern("SEM:16:0:123", "Les Alloves", "Saint-Martin-d'Hères, Les Alloves", 1, [{ in: 4380, realtime: false }]),
    pattern("SEM:D:0:1713488076", "Gares", "Grenoble, Gares", 1, [{ in: -300 }]),
  ];
}

/**
 * GET /dyn/evt/json, shaped like the live answer: an object keyed by code. One
 * current C3 disruption, one future (not shown yet), one road event (not for transit riders).
 */
export const EVENTS: Record<string, TransitEvent> = {
  SEM_1_C3: {
    code: "SEM_1_C3",
    type: "restriction_ltc",
    dateDebut: "12/06/2026 04:00",
    dateFin: "01/01/2099 03:00",
    texte:
      "C3 : fermeture de voiries Rue Aimé Pupin, Grenoble|jusqu'au 01/01/2099 03:00|La ligne C3 est déviée en direction de Victor Hugo entre les arrêts Edmond Esmonin et Vigny.",
    titre: "fermeture de voiries Rue Aimé Pupin, Grenoble",
    visibleTC: true,
    listeLigne: "SEM_C3",
  },
  SEM_2_A: {
    code: "SEM_2_A",
    type: "restriction_ltc",
    dateDebut: "17/11/2098 09:00",
    dateFin: "31/12/2099 23:59",
    texte: "A : manifestation Grenoble|à partir du 17/11/2098 09:00|La ligne A ne circule pas.",
    titre: "manifestation Grenoble",
    visibleTC: true,
    listeLigne: "SEM_A",
  },
  DIR_1: {
    code: "DIR_1",
    type: "bouchon",
    dateDebut: "16/11/2026 16:12",
    dateFin: "31/12/2050 23:59",
    texte: "Circulation perturbée : sur N87|",
    titre: "Circulation perturbée : sur N87",
    visibleTC: false,
  },
};

/**
 * GET /ficheHoraires/json for line C3, shaped like the live answer: both directions,
 * every stop with its scheduled times (seconds since midnight, "|" = not served), relative to now.
 */
export function timetable(nowMs: number): Record<string, TimetableDirection> {
  // Like M: seconds from midnight of the day asked about. The line screen asks from 2 h ago,
  // which is yesterday just after midnight (then today's times are > 86400).
  const s = wallAt(nowMs).seconds + daysBetween(wallAt(nowMs - 2 * 3_600_000).date, wallAt(nowMs).date) * 86_400;
  const stop = (stopId: string, name: string, city: string, code: string, trips: (number | string)[]) => ({
    stopId,
    name,
    city,
    trips: trips.map((x) => (typeof x === "number" ? s + x : x)),
    parentStation: { code, name, city },
  });
  return {
    "0": {
      arrets: [
        // Kept away from whole minutes, so a test running a second late reads the same minutes.
        stop("SEM:1", "Centre du graphisme", "Échirolles", "SEM:GENCDG", [-600, 330, 930]),
        stop("SEM:2", "Victor Hugo", "Grenoble", "SEM:GENVH", [-30, 450, 1050]),
        stop("SEM:3", "Chavant", "Grenoble", "SEM:GENCHAV", [90, "|", 1170]),
      ],
      trips: [{ tripId: "t1" }, { tripId: "t2" }, { tripId: "t3" }],
      prevTime: 1,
      nextTime: 2,
    },
    "1": {
      arrets: [
        stop("SEM:4", "Chavant", "Grenoble", "SEM:GENCHAV", [210, 810, 1410]),
        stop("SEM:5", "Victor Hugo", "Grenoble", "SEM:GENVH", [320, 920, 1520]),
        stop("SEM:6", "Centre du graphisme", "Échirolles", "SEM:GENCDG", [930, 1530, 2130]),
      ],
      trips: [{ tripId: "t4" }, { tripId: "t5" }, { tripId: "t6" }],
    },
  };
}

/** A fetch stub that answers the M API endpoints the map screen calls. */
/**
 * `GET /findType/json?types=rue,lieux&query=biblio` (and "felix poulat"), copied from the live
 * API on 2026-11-17, trimmed. M lists the Chartreuse street first: the app must rank.
 */
export const PLACES: PlaceFeature[] = [
  {"type": "Feature", "properties": {"LIBELLE": "Chemin De La Bibliothèque", "COMMUNE": "La Sure en Chartreuse", "id": "38407_kebd7d", "importance": 0.32808, "numero": {"60": {"lon": 5.655969, "lat": 45.318635}}, "type": "rue", "epci": null}, "geometry": {"type": "Point", "coordinates": [5.655969, 45.318635]}},
  {"type": "Feature", "properties": {"id": 32223814, "LIBELLE": "Bibliothèque Universitaire Droit et Lettres", "typeLieux": "culture", "type": "lieux", "COMMUNE": "Saint-Martin-d'Hères", "epci": "LaMetro"}, "geometry": {"type": "Point", "coordinates": [5.772029518, 45.190713836]}},
  {"type": "Feature", "properties": {"id": 44356163, "LIBELLE": "Bibliothèque Vivian Maier", "typeLieux": "culture", "type": "lieux", "COMMUNE": "Grenoble", "epci": "LaMetro"}, "geometry": {"type": "Point", "coordinates": [5.740935678, 45.170797314]}},
];
export const FELIX_POULAT: PlaceFeature = {"type": "Feature", "properties": {"LIBELLE": "Rue Félix Poulat", "COMMUNE": "Grenoble", "id": "38185_2740", "importance": 0.63301, "numero": {"3": {"lon": 5.726818, "lat": 45.190181}, "4": {"lon": 5.726429, "lat": 45.19044}, "5": {"lon": 5.726505, "lat": 45.189908}}, "type": "rue", "epci": "LaMetro"}, "geometry": {"type": "Point", "coordinates": [5.726259, 45.190128]}};

/** Tram B as the index lists it: the planner names it by its GTFS id "SEM:92". */
export const TRAM_B: Route = { ...route("SEM:B", "B", "TRAM", "479A45"), gtfsId: "SEM:92" };

/**
 * `GET /routers/default/plan` Victor Hugo → campus (Bibliothèque Universitaire Droit et Lettres),
 * live on 2026-11-17, trimmed to the fields we read: M lists walking (55 min) first, then tram B
 * (its 9 stops passed: names from the live planner).
 */
export const PLAN: Itinerary[] = [{"duration": 3329, "startTime": 1794924918000, "endTime": 1794928247000, "walkTime": 3329, "transitTime": 0, "waitingTime": 0, "transfers": 0, "legs": [{"mode": "WALK", "startTime": 1794924918000, "endTime": 1794928247000, "duration": 3329, "distance": 4228.86, "transitLeg": false, "realTime": false, "from": {"name": "Origin", "lat": 45.1891, "lon": 5.7252}, "to": {"name": "Destination", "lat": 45.1907, "lon": 5.772}}]}, {"duration": 1299, "startTime": 1794924986000, "endTime": 1794926285000, "walkTime": 271, "transitTime": 1028, "waitingTime": 0, "transfers": 0, "legs": [{"mode": "WALK", "startTime": 1794924986000, "endTime": 1794925080000, "duration": 94, "distance": 117.57, "transitLeg": false, "realTime": false, "from": {"name": "Origin", "lat": 45.1891, "lon": 5.7252}, "to": {"name": "Grenoble, Victor Hugo", "lat": 45.18992, "lon": 5.72542}}, {"mode": "TRAM", "startTime": 1794925080000, "endTime": 1794926108000, "duration": 1028, "distance": 4825.99, "routeId": "SEM:92", "routeShortName": "B", "routeColor": "479A45", "headsign": "Gières, Plaine des Sports", "intermediateStops": [{"name": "Grenoble, Hubert Dubedout – Maison du Tourisme"}, {"name": "Grenoble, Sainte-Claire – Les Halles"}, {"name": "Grenoble, Notre-Dame – Musée"}, {"name": "Grenoble, Ile Verte"}, {"name": "La Tronche, Hôpital Couple Enfant"}, {"name": "La Tronche, Hôpital Michallon – Grésivaudan"}, {"name": "La Tronche, Grand Sablon"}, {"name": "Saint-Martin-d'Hères, Université – Les Taillées"}, {"name": "Saint-Martin-d'Hères, Gabriel Fauré – MUSE"}], "transitLeg": true, "realTime": false, "from": {"name": "Grenoble, Victor Hugo", "lat": 45.18992, "lon": 5.72542}, "to": {"name": "Saint-Martin-d'Hères, Université – Bibliothèques", "lat": 45.19196, "lon": 5.77091}}, {"mode": "WALK", "startTime": 1794926108000, "endTime": 1794926285000, "duration": 177, "distance": 221.29, "transitLeg": false, "realTime": false, "from": {"name": "Saint-Martin-d'Hères, Université – Bibliothèques", "lat": 45.19196, "lon": 5.77091}, "to": {"name": "Destination", "lat": 45.1907, "lon": 5.772}}]}];

export function apiFetch(overrides: Record<string, unknown> = {}) {
  const answers: Record<string, unknown> = {
    // Phase 8 (real answers). Traffic shapes before "/lines/poly" (first match wins).
    "/lines/poly?types=trr": { type: "FeatureCollection", features: TRAFFIC_SHAPES },
    "/dyn/trr/json": TRAFFIC_LEVELS,
    "/gbfs/citiz_grenoble/station_information": { last_updated: CITIZ_UPDATED, ttl: 300, data: { stations: CITIZ_STATIONS } },
    "/gbfs/citiz_grenoble/vehicle_status": { last_updated: CITIZ_UPDATED, ttl: 300, data: { vehicles: CITIZ_VEHICLES } },
    "/gbfs/citiz_grenoble/vehicle_types": { last_updated: CITIZ_UPDATED, ttl: 300, data: { vehicle_types: CITIZ_TYPES } },
    "/gbfs/citiz_grenoble/system_pricing_plans": { last_updated: CITIZ_UPDATED, ttl: 300, data: { plans: CITIZ_PLANS } },
    "/gbfs/voi_grenoble/free_bike_status": { last_updated: 1795104958, ttl: 0, data: { bikes: VOI_VEHICLES } },
    "/gbfs/voi_grenoble/system_pricing_plans": { last_updated: 1795105979, ttl: 86400, data: { plans: VOI_PLANS } },
    "/points/json?types=CAM&": { type: "FeatureCollection", features: CAM_POINTS },
    "/api/cam": CAM_VIDEOS,
    "/dyn/indiceAtmoCommunal/": AIR_GRENOBLE,
    "/calendar": ROUTE_CALENDAR_A,
    // A line's stops (F3 "Arrêts principaux"): before the general routes key (first match wins).
    // Victor Hugo is on all 3 lines, Chavant on 2.
    "/routes/SEM%3AA/clusters": [CLUSTERS[0], CLUSTERS[1]],
    "/routes/SEM%3AC3/clusters": [CLUSTERS[0]],
    "/routes/SEM%3A16/clusters": [CLUSTERS[1], CLUSTERS[0]],
    "/routers/default/index/routes": ROUTES,
    "/front/config/routestypes_2": ROUTE_TYPES,
    "/lines/poly": { type: "FeatureCollection", features: LINE_SHAPES },
    // Phase 4 layers (before the general "/points/json", first match wins).
    "/points/json?types=parking&": { type: "FeatureCollection", features: PARKINGS },
    "/points/json?types=irve&": { type: "FeatureCollection", features: IRVE },
    "/points/json?types=MVC&": { type: "FeatureCollection", features: BIKE_LOCKERS },
    "/points/json?types=MVA&": { type: "FeatureCollection", features: BIKE_AGENCIES },
    "/points/json?types=autostop&": { type: "FeatureCollection", features: CARPOOLS },
    "/points/json?types=agenceM&": { type: "FeatureCollection", features: AGENCIES },
    "/dyn/parking/json": parkingLive(Date.now()),
    // Like the real endpoint: the position is only in the geometry, not the properties.
    "/points/json": {
      type: "FeatureCollection",
      features: CLUSTERS.map(({ lat, lon, ...props }) => ({
        type: "Feature",
        properties: { type: "clusters", epci: "LaMetro", ...props },
        geometry: { type: "Point", coordinates: [lon, lat] },
      })),
    },
    "/clusters/SEM%3AGENVH/routes": [ROUTES[2], ROUTES[0], ROUTES[1], ROUTES[0]],
    "/clusters/SEM%3AGENVH/stoptimes": stopTimes(Date.now() / 1000),
    "/dyn/evt/json": EVENTS,
    "/ficheHoraires/json": timetable(Date.now()),
    "/findType/json": { type: "FeatureCollection", features: PLACES },
    "/routers/default/plan": { plan: { itineraries: PLAN } },
    ...overrides,
  };
  return async (input: RequestInfo | URL) => {
    const url = String(input);
    const key = Object.keys(answers).find((k) => url.includes(k));
    if (!key) throw new Error(`unexpected fetch ${url}`);
    return new Response(JSON.stringify(answers[key]), { status: 200, headers: { "Content-Type": "application/json" } });
  };
}

// Phase 4 layers: features copied from /points/json?types=… and /dyn/parking/json,
// trimmed to the fields the app reads. Chavant really has no `nb_pr`.
const pt = <P,>(properties: P, coordinates: [number, number]): PointFeature<P> => ({
  type: "Feature",
  properties,
  geometry: { type: "Point", coordinates },
});

export const PARKINGS: PointFeature<ParkingProps>[] = [
  pt({ id: "38006-P-001", nom: "ALLEVARD PLACE DE VERDUN", adresse: "Place de Verdun, 38580, Allevard", commune: "Allevard", gratuit: true, nb_places: 12, nb_pr: 0, hauteur_max: 190, type_ouvrage: "enclos_en_surface", tarif_1h: 0, tarif_24h: 0 }, [6.075166, 45.394138]),
  pt({ id: "38185-P-003", nom: "HOCHE - CENTRE", adresse: "Rue François Raoult, 38000 Grenoble", commune: "Grenoble", gratuit: false, nb_places: 660, nb_pr: 0, hauteur_max: 190, type_ouvrage: "ouvrage", tarif_1h: 2, tarif_24h: 21.8 }, [5.726327, 45.185748]),
  pt({ id: "38185-P-009", nom: "CHAVANT", adresse: "19 Bd Maréchal Lyautey, 38000, Grenoble", commune: "Grenoble", gratuit: false, nb_places: 394, hauteur_max: 190, type_ouvrage: "ouvrage", tarif_1h: 1.7, tarif_24h: 18 }, [5.731463, 45.185612]),
];

/** `time` is relative to `nowMs` so tests stay fresh; the real feed lagged ~30 min. */
export function parkingLive(nowMs: number): Record<string, ParkingLive> {
  return {
    "38006-P-001": { time: nowMs - 60_000, nb_places_libres: null, nb_parking_libres: null, nb_pr_libres: null, nsv_id: 0 },
    "38185-P-003": { time: nowMs - 30 * 60_000, nb_places_libres: 389, nb_parking_libres: 389, nb_pr_libres: 0, nsv_id: 1 },
    "38185-P-009": { time: nowMs - 2 * 60 * 60_000, nb_places_libres: 249, nb_parking_libres: 249, nb_pr_libres: 0, nsv_id: 1 },
  };
}

const plug22 = { puissance_nominale: 22, prise_type_ef: "true", prise_type_2: "true", prise_type_combo_ccs: "false", prise_type_chademo: "false", gratuit: "false" };
export const IRVE: PointFeature<IrveProps>[] = [
  pt({ id: "FREBNPBEPXE", nom_station: "COGNIN LES GORGES - Place de L'Eglise", nom_enseigne: "eborn", nom_operateur: "EASYCHARGE", adresse_station: "5062B Place de l'Église 38470 COGNIN-LES-GORGES", nbre_pdc: 2, condition_acces: "Accès libre", horaires: "24/7", pdc: [plug22, plug22] }, [5.412653, 45.170807]),
];

export const BIKE_LOCKERS: PointFeature<BikeLockerProps>[] = [
  pt({ id: "3", LIBELLE: "CATANE P+R", ADRESSE: "Rue Ampère", COMMUNE: "GRENOBLE", type_consigne_sit: "Consigne collective", TOTAL: 40 }, [5.7049, 45.18051]),
];

export const BIKE_AGENCIES: PointFeature<BikeAgencyProps>[] = [
  pt({ id: "AGENCE_METRO_VELO_CAMPUS", LIBELLE: "Mvélo+ Campus", ADRESSE: "BIBLIOTHÈQUE (AVENUE DE LA)", commune: "Saint-Martin-d'Hères" }, [5.7697, 45.193071]),
];

export const CARPOOLS: PointFeature<CarpoolProps>[] = [
  pt({ id: "38111-C-2098", nom_lieu: "La Croix Rolland 2", ad_lieu: null, com_lieu: "Claix", nbre_pl: 1, service: "M covoit' Pouce", typeCov: "Aire de covoiturage" }, [5.6712644, 45.1294115]),
];

export const AGENCIES: PointFeature<AgencyProps>[] = [
  pt({ id: "AL", NOM: "Agence de Mobilité Centre-Ville", RUE: "49, avenue Alsace Lorraine", CODEPOSTAL: 38000, COMMUNE: "Grenoble", TELEPHONE: "0438703870", HORAIRES_LUNDI: "8:00-18:30", HORAIRES_MARDI: "8:00-18:30", HORAIRES_MERCREDI: "8:00-18:30", HORAIRES_JEUDI: "8:00-18:30", HORAIRES_VENDREDI: "8:00-18:30", HORAIRES_SAMEDI: "9:00-17:00", HORAIRES_DIMANCHE: "Fermée" }, [5.71733, 45.18974]),
];

// Airweb `GET /shop/customer/wallet/tickets`: shape copied from a real answer,
// a "18-64 ans 30 Jours" pass. Ids, order number and payload replaced with fake values; the
// blueprint config is cut down to the field we read.
export const AIRWEB_PASS: AirwebTicket = {
  contractId: "00000000-0000-4000-8000-000000000001",
  // Real payload's shape (base64 JSON), owner, ids, stop and times faked; last validation on line "92" = tram B.
  payload: "eyJjb250cmFjdElkIjoiMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAxIiwiY29udHJhY3RDb2RlIjpudWxsLCJjb250cmFjdE93bmVyIjoiZ2J0Yy9wcm9kdWN0aW9uL3dsLzAwMDAwMCIsInB1bmNoQ29zdFN1bSI6MiwiZmlyc3RQdW5jaEF0IjoiMjAyNi0xMS0wNVQwNzoxMjowMC4wMDArMDA6MDAiLCJsYXN0UHVuY2hBdCI6IjIwMjYtMTEtMDVUMTY6MjA6MDAuMDAwKzAwOjAwIiwibGFzdFB1bmNoTG9jYXRpb24iOnsiZGF0ZSI6IjIwMjYtMTEtMDVUMTY6MjA6MDAuMDAwWiIsImxpbmUiOiI5MiIsInN0b3AiOiIxMDAwIiwiem9uZSI6IjEiLCJuZXR3b3JrIjoiMyIsImRpcmVjdGlvbiI6IjIiLCJwYXNzZW5nZXJzIjoxLCJsb2NhdGlvbk5ldHdvcmtDb2RlIjoiZ2J0Yy9wcm9kdWN0aW9uLzEiLCJsb2NhdGlvblZlaGljbGVUeXBlIjoiNCJ9LCJkYXlQdW5jaERhdGVzIjpbXX0=",
  contractData: {
    gbtc: {
      label: "18-64 ans 30 Jours",
      order: { id: "00000000-0000-4000-8000-000000000002", createdAt: "2026-11-05T07:05:00.000Z", identifier: "0000-0000-0000" },
      network: { id: 1, name: "M réso" },
    },
  },
  contractBlueprint: { name: "18-64 ans 30 Jours", config: { settings: { contractDurationExpression: "P30D" } } },
  validationState: {
    remainingPunches: null,
    lastValidationAt: "2026-11-05T16:20:00.000Z",
    contractStartDate: "2026-11-05T07:12:00.000Z",
    contractEndDate: "2026-12-05T01:00:59.999Z",
    validationStartDate: "2026-11-05T16:20:00.000Z",
    validationEndDate: "2026-11-05T17:19:59.999Z",
    validationPassengerCount: 1,
  },
};

// Several tickets on one account ("what if I have multiple titres?").
// Same fields as the real answer above; only values change. Only AIRWEB_PASS was seen live:
// the carnet's and the unused ticket's values (names, punches, null dates) are NOT checked
// against a real answer yet — replace them with a real one when an account has such a ticket.
const withTicket = (
  id: string,
  label: string,
  duration: string | null,
  state: NonNullable<AirwebTicket["validationState"]>
): AirwebTicket => ({
  contractId: `00000000-0000-4000-8000-0000000000${id}`,
  contractData: {
    gbtc: { ...AIRWEB_PASS.contractData!.gbtc, label, order: { identifier: `0000-0000-00${id}` } },
  },
  contractBlueprint: { name: label, config: { settings: { contractDurationExpression: duration } } },
  validationState: state,
});

/** An older pass, ended on 31 Oct. */
export const AIRWEB_EXPIRED = withTicket("11", "18-64 ans 30 Jours (octobre)", "P30D", {
  remainingPunches: null,
  lastValidationAt: "2026-10-30T07:10:00.000Z",
  contractStartDate: "2026-10-01T06:00:00.000Z",
  contractEndDate: "2026-10-31T00:59:59.999Z",
  validationStartDate: "2026-10-30T07:10:00.000Z",
  validationEndDate: "2026-10-30T08:10:00.000Z",
  validationPassengerCount: 1,
});

/** A carnet with 3 trips left, no end date (values unchecked, see above). */
export const AIRWEB_CARNET = withTicket("12", "10 voyages", null, {
  remainingPunches: 3,
  lastValidationAt: "2026-11-10T07:12:00.000Z",
  contractStartDate: "2026-11-02T07:00:00.000Z",
  contractEndDate: null,
  validationStartDate: "2026-11-10T07:12:00.000Z",
  validationEndDate: "2026-11-10T08:12:00.000Z",
  validationPassengerCount: 1,
});

/** Bought, never validated: its 30 days start at the first validation (values unchecked). */
export const AIRWEB_UNUSED = withTicket("13", "18-64 ans 30 Jours (décembre)", "P30D", {
  remainingPunches: null,
  lastValidationAt: null,
  contractStartDate: null,
  contractEndDate: null,
  validationStartDate: null,
  validationEndDate: null,
  validationPassengerCount: null,
});

// ---------- real answers of M's API, 2026-11-19 (trimmed, values untouched) ----------
// Citiz: the station "Randon", its cars, their models and pricing plans (bands cut to 2); one
// station M sends without an address.
export const CITIZ_UPDATED = "2026-11-19T17:54:22.2544395+01:00";
export const CITIZ_STATIONS: CitizStation[] = [
  {
    "station_id": "727",
    "name": [
      {
        "text": "Randon",
        "language": "fr"
      }
    ],
    "lat": 45.19882583618164,
    "lon": 5.738570213317871,
    "address": "23 Rue Ravier Piquet, 38000 Grenoble ",
    "parking_type": "street_parking",
    "capacity": 4,
    "is_virtual_station": false
  },
  {
    "station_id": "722",
    "name": [
      {
        "text": "Albert 1er de Belgique /!\\ station déportée au parking P+R  Vallier Catane  - NIVEAU 6",
        "language": "fr"
      }
    ],
    "lat": 45.180529,
    "lon": 5.70515,
    "parking_type": "street_parking",
    "capacity": 4,
    "is_virtual_station": false
  }
];
export const CITIZ_VEHICLES: CitizVehicle[] = [
  {
    "vehicle_id": "1679",
    "last_reported": "2026-11-19T10:08:13.3573375+01:00",
    "lat": 45.18224334716797,
    "lon": 5.761501789093018,
    "is_reserved": true,
    "is_disabled": false,
    "vehicle_type_id": "19",
    "current_range_meters": 300000,
    "current_fuel_percent": 0.65,
    "station_id": "727",
    "vehicle_equipment": [],
    "home_station_id": "727"
  },
  {
    "vehicle_id": "1904",
    "last_reported": "2026-11-18T12:59:43.4185489+01:00",
    "lat": 45.198974609375,
    "lon": 5.738534927368164,
    "is_reserved": false,
    "is_disabled": false,
    "vehicle_type_id": "31",
    "current_range_meters": 300000,
    "current_fuel_percent": 0.28,
    "station_id": "727",
    "vehicle_equipment": [],
    "home_station_id": "727"
  },
  {
    "vehicle_id": "2159",
    "last_reported": "2026-11-18T15:56:05.0460873+01:00",
    "lat": 45.198917388916016,
    "lon": 5.738595962524414,
    "is_reserved": false,
    "is_disabled": true,
    "vehicle_type_id": "11",
    "current_range_meters": 300000,
    "current_fuel_percent": 0.89,
    "station_id": "727",
    "vehicle_equipment": [],
    "home_station_id": "727"
  },
  {
    "vehicle_id": "3880",
    "last_reported": "2026-11-17T12:01:30.6390851+01:00",
    "lat": 45.19898223876953,
    "lon": 5.738623142242432,
    "is_reserved": false,
    "is_disabled": true,
    "vehicle_type_id": "84",
    "current_range_meters": 300000,
    "current_fuel_percent": 0.33,
    "station_id": "727",
    "vehicle_equipment": [],
    "home_station_id": "727"
  }
];
export const CITIZ_TYPES: CitizVehicleType[] = [
  {
    "vehicle_type_id": "11",
    "form_factor": "car",
    "propulsion_type": "hybrid",
    "max_range_meters": 0,
    "name": [
      {
        "text": "Toyota Yaris",
        "language": "fr"
      }
    ],
    "default_pricing_plan_id": "41_79",
    "model": [
      {
        "text": "Yaris",
        "language": "fr"
      }
    ],
    "make": [
      {
        "text": "Toyota",
        "language": "fr"
      }
    ]
  },
  {
    "vehicle_type_id": "19",
    "form_factor": "car",
    "propulsion_type": "combustion",
    "max_range_meters": 0,
    "name": [
      {
        "text": "Smart ForFour",
        "language": "fr"
      }
    ],
    "default_pricing_plan_id": "41_78",
    "model": [
      {
        "text": "ForFour",
        "language": "fr"
      }
    ],
    "make": [
      {
        "text": "Smart",
        "language": "fr"
      }
    ]
  },
  {
    "vehicle_type_id": "31",
    "form_factor": "car",
    "propulsion_type": "hybrid",
    "max_range_meters": 0,
    "name": [
      {
        "text": "Renault Clio Hybride",
        "language": "fr"
      }
    ],
    "default_pricing_plan_id": "41_79",
    "model": [
      {
        "text": "Clio Hybride",
        "language": "fr"
      }
    ],
    "make": [
      {
        "text": "Renault",
        "language": "fr"
      }
    ]
  },
  {
    "vehicle_type_id": "84",
    "form_factor": "car",
    "propulsion_type": "combustion",
    "max_range_meters": 0,
    "name": [
      {
        "text": "Dacia Sandero",
        "language": "fr"
      }
    ],
    "default_pricing_plan_id": "41_79",
    "model": [
      {
        "text": "Sandero",
        "language": "fr"
      }
    ],
    "make": [
      {
        "text": "Dacia",
        "language": "fr"
      }
    ]
  }
];
export const CITIZ_PLANS: GbfsPlan[] = [
  {
    "name": [
      {
        "text": "Sans Abonnement - Particulier standard - S",
        "language": "fr"
      }
    ],
    "description": [
      {
        "text": "Détails: de 0km à 101km chaque 1km coûte 0.44€ puis de 101km à 100001km chaque 1…",
        "language": "fr"
      }
    ],
    "plan_id": "41_78",
    "currency": "EUR",
    "price": 0,
    "is_taxable": false,
    "per_km_pricing": [
      {
        "start": 0,
        "end": 101,
        "rate": 0.44,
        "interval": 1
      },
      {
        "start": 101,
        "end": 100001,
        "rate": 0.24,
        "interval": 1
      }
    ],
    "per_min_pricing": [
      {
        "start": 0,
        "end": 466,
        "rate": 1.25,
        "interval": 15
      },
      {
        "start": 466,
        "end": 1441,
        "rate": 1.25,
        "interval": 0
      }
    ]
  },
  {
    "name": [
      {
        "text": "Sans Abonnement - Particulier standard - M",
        "language": "fr"
      }
    ],
    "description": [
      {
        "text": "Détails: de 0km à 101km chaque 1km coûte 0.44€ puis de 101km à 100001km chaque 1…",
        "language": "fr"
      }
    ],
    "plan_id": "41_79",
    "currency": "EUR",
    "price": 0,
    "is_taxable": false,
    "per_km_pricing": [
      {
        "start": 0,
        "end": 101,
        "rate": 0.44,
        "interval": 1
      },
      {
        "start": 101,
        "end": 100001,
        "rate": 0.24,
        "interval": 1
      }
    ],
    "per_min_pricing": [
      {
        "start": 0,
        "end": 436,
        "rate": 1.5,
        "interval": 15
      },
      {
        "start": 436,
        "end": 1441,
        "rate": 1.5,
        "interval": 0
      }
    ]
  }
];
// Voi: a scooter and a bike for hire, one reserved, one out of service.
export const VOI_VEHICLES: VoiVehicle[] = [
  {
    "bike_id": "c63115ff-6cb1-4f89-bfac-ffbea9f4f317",
    "lat": 45.194557,
    "lon": 5.767778,
    "is_reserved": false,
    "is_disabled": false,
    "rental_uris": {
      "android": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr",
      "ios": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr"
    },
    "vehicle_type_id": "voi_scooter",
    "last_reported": 1795107298,
    "current_range_meters": 40800,
    "pricing_plan_id": "plan-scooter-358"
  },
  {
    "bike_id": "0d5d76f4-4e91-48c8-9714-e97da191f4a7",
    "lat": 45.205997,
    "lon": 5.780746,
    "is_reserved": false,
    "is_disabled": false,
    "rental_uris": {
      "android": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr",
      "ios": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr"
    },
    "vehicle_type_id": "voi_bike",
    "last_reported": 1795107298,
    "current_range_meters": 57600,
    "pricing_plan_id": "plan-bike-358"
  },
  {
    "bike_id": "f8c97b56-bdfd-487b-a1a4-4cf5372a369e",
    "lat": 45.170583,
    "lon": 5.690159,
    "is_reserved": true,
    "is_disabled": false,
    "rental_uris": {
      "android": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr",
      "ios": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr"
    },
    "vehicle_type_id": "voi_bike",
    "last_reported": 1795107298,
    "current_range_meters": 52000,
    "pricing_plan_id": "plan-bike-358"
  },
  {
    "bike_id": "c126b74b-f5b8-4863-b725-40584428df9d",
    "lat": 45.208892,
    "lon": 5.762921,
    "is_reserved": false,
    "is_disabled": true,
    "rental_uris": {
      "android": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr",
      "ios": "https://lqfa.adj.st/closest_vehicle?adj_t=b2hnabv&adj_deep_link=voiapp%3A%2F%2Fnearest&adj_campaign=smmag.fr"
    },
    "vehicle_type_id": "voi_bike",
    "last_reported": 1795107298,
    "current_range_meters": 47200,
    "pricing_plan_id": "plan-bike-358"
  }
];
export const VOI_PLANS: GbfsPlan[] = [
  {
    "plan_id": "plan-scooter-358",
    "name": "plan-scooter-EUR",
    "currency": "EUR",
    "price": 0.49,
    "is_taxable": false,
    "description": "fee to start ride is 0.49 and then 0.25 per minute",
    "per_min_pricing": [
      {
        "start": 0,
        "rate": 0.25,
        "interval": 1
      }
    ]
  },
  {
    "plan_id": "plan-bike-358",
    "name": "plan-bike-EUR",
    "currency": "EUR",
    "price": 0.49,
    "is_taxable": false,
    "description": "fee to start ride is 0.49 and then 0.25 per minute",
    "per_min_pricing": [
      {
        "start": 0,
        "rate": 0.25,
        "interval": 1
      }
    ]
  }
];
// Webcams: Rondeau_S has a video now, Vizille has none.
export const CAM_POINTS: PointFeature<CamProps>[] = [
  {
    "type": "Feature",
    "properties": {
      "CODE": "Rondeau_S",
      "LIBELLE": "Le Rondeau - Direction Sisteron",
      "TYPE": "CAM",
      "CAP": 180,
      "nsv": 1,
      "type": "CAM",
      "commune": "Échirolles",
      "id": "Rondeau_S",
      "epci": "LaMetro"
    },
    "geometry": {
      "type": "Point",
      "coordinates": [
        5.701174,
        45.159519
      ]
    }
  },
  {
    "type": "Feature",
    "properties": {
      "CODE": "Vizille",
      "LIBELLE": "Vizille - Direction Grenoble",
      "TYPE": "CAM",
      "CAP": 280,
      "nsv": 1,
      "type": "CAM",
      "commune": "Vizille",
      "id": "Vizille",
      "epci": "LaMetro"
    },
    "geometry": {
      "type": "Point",
      "coordinates": [
        5.762113,
        45.083516
      ]
    }
  }
];
export const CAM_VIDEOS: CamVideo[] = [
  {
    "name": "Meylan",
    "time": 1795107138,
    "url": "/api/cam/video?name=Meylan.mp4"
  },
  {
    "name": "Rondeau_S",
    "time": 1795107270,
    "url": "/api/cam/video?name=Rondeau_S.mp4"
  },
  {
    "name": "Eybens",
    "time": 1795107318,
    "url": "/api/cam/video?name=Eybens.mp4"
  }
];
// Air quality of Grenoble (definitions cut to levels 0–2, sub-indices to 2).
export const AIR_GRENOBLE: AirAnswer = {
  "commentaire": "Jeudi 19 novembre, la qualité de l’air est globalement moyenne et localement bonne sur le bassin grenoblois.\nLa qualité de l’air devrait avoir tendance à s’améliorer les deux prochains jours et être bonne à moyenne.",
  "definitions": [
    {
      "indice": 0,
      "qualificatif": "Indisponible",
      "couleur": "#dddddd",
      "picto_url": "https://img.air-rhonealpes.fr/indice/ATMO_Indice_0.svg",
      "recommandations": []
    },
    {
      "indice": 1,
      "qualificatif": "Bon",
      "couleur": "#50f0e6",
      "picto_url": "https://img.air-rhonealpes.fr/indice/ATMO_Indice_1.svg",
      "recommandations": [
        {
          "categorie": "Activités physiques",
          "texte": "Profitez de vos activités habituelles.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/sport_ok.svg",
          "lien": null
        },
        {
          "categorie": "Déplacements",
          "texte": "Privilégiez vélo, trotinette, marche à pied, etc.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/deplacement_ok.svg",
          "lien": null
        },
        {
          "categorie": "Personnes sensibles",
          "texte": "Profitez de vos activités de plein air. Consultez également l'indice pollinique.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/pers_sensibles_ok.svg",
          "lien": null
        },
        {
          "categorie": "Air intérieur",
          "texte": "L’aération et la ventilation sont les moyens les plus efficaces d'améliorer votre air intérieur.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/aeration_ok.svg",
          "lien": null
        },
        {
          "categorie": "Conseil du jour",
          "texte": "Optez pour les astuces de grands-mères pour l’entretien et le ménage.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/air-attitude-logo.svg",
          "lien": "https://airattitude.fr/action_citoyen/jopte-pour-les-astuces-de-grands-meres-pour-lentretien-et-le-menage/"
        }
      ]
    },
    {
      "indice": 2,
      "qualificatif": "Moyen",
      "couleur": "#50ccaa",
      "picto_url": "https://img.air-rhonealpes.fr/indice/ATMO_Indice_2.svg",
      "recommandations": [
        {
          "categorie": "Déplacements",
          "texte": "Privilégiez vélo, trotinette, marche à pied, etc.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/deplacement_ok.svg",
          "lien": null
        },
        {
          "categorie": "Personnes sensibles",
          "texte": "Profitez de vos activités de plein air. Consultez également l'indice pollinique.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/pers_sensibles_ok.svg",
          "lien": null
        },
        {
          "categorie": "Activités physiques",
          "texte": "Privilégiez les parcs, les zones piétonnes et les rues peu circulantes pour vos activités de plein air.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/sport_ok.svg",
          "lien": null
        },
        {
          "categorie": "Air intérieur",
          "texte": "Aérez 10 à 15 minutes, deux fois par jour.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/aeration_ok.svg",
          "lien": null
        },
        {
          "categorie": "Conseil du jour",
          "texte": "Evitez de faire du sport à proximité de routes très fréquentées.",
          "picto_url": "https://img.air-rhonealpes.fr/recommandations/SVG/air-attitude-logo.svg",
          "lien": "https://airattitude.fr/action_citoyen/jevite-de-faire-du-sport-a-proximite-de-routes-tres-frequentees/"
        }
      ]
    }
  ],
  "indices": [
    {
      "echeance": 0,
      "date_echeance": "2026-11-19",
      "indice": 2,
      "qualificatif": "Moyen",
      "couleur_html": "#50ccaa",
      "date_calcul": "2026-11-19",
      "commune_insee": "38185",
      "commune_nom": "Grenoble",
      "type_valeur": "prévision",
      "sous_indices": [
        {
          "polluant_nom": "PM10",
          "concentration": 10.473407745361,
          "indice": 1
        },
        {
          "polluant_nom": "PM2.5",
          "concentration": 7.3930730819702,
          "indice": 1
        }
      ],
      "polluants_majoritaires": [
        "O3",
        "NO2"
      ]
    },
    {
      "echeance": 1,
      "date_echeance": "2026-11-20",
      "indice": 2,
      "qualificatif": "Moyen",
      "couleur_html": "#50ccaa",
      "date_calcul": "2026-11-19",
      "commune_insee": "38185",
      "commune_nom": "Grenoble",
      "type_valeur": "prévision",
      "sous_indices": [
        {
          "polluant_nom": "PM10",
          "concentration": 10.701000213623,
          "indice": 1
        },
        {
          "polluant_nom": "PM2.5",
          "concentration": 7.2735981941223,
          "indice": 1
        }
      ],
      "polluants_majoritaires": [
        "O3",
        "NO2"
      ]
    },
    {
      "echeance": 2,
      "date_echeance": "2026-11-21",
      "indice": 2,
      "qualificatif": "Moyen",
      "couleur_html": "#50ccaa",
      "date_calcul": "2026-11-19",
      "commune_insee": "38185",
      "commune_nom": "Grenoble",
      "type_valeur": "prévision",
      "sous_indices": [
        {
          "polluant_nom": "PM10",
          "concentration": 14.128952026367,
          "indice": 1
        },
        {
          "polluant_nom": "PM2.5",
          "concentration": 9.3746223449707,
          "indice": 1
        }
      ],
      "polluants_majoritaires": [
        "O3",
        "NO2"
      ]
    }
  ]
};
// Road traffic: a coarse and a detailed measured section, one unmeasured (0), one M keeps off its site.
export const TRAFFIC_SHAPES: TrafficShape[] = [
  {
    "properties": {
      "code": "N0_DDE_006",
      "pme": null,
      "niveau": 0,
      "visible_internet": 1,
      "visible_intranet": 1,
      "parent": null,
      "fcd": null,
      "type": "trr",
      "id": "N0_DDE_006",
      "shape": "}uqrG}x{a@DSRqAPuAr@yGl@sFv@kHd@aFb@sFVeFJaDD}BDmEAsCC{DIeEQ{EWiG"
    }
  },
  {
    "properties": {
      "code": "N1_CLE_02",
      "pme": null,
      "niveau": 1,
      "visible_internet": 1,
      "visible_intranet": 1,
      "parent": "N0_GRE_CLE_01",
      "fcd": null,
      "type": "trr",
      "id": "N1_CLE_02",
      "shape": "wixrGat`b@hFxITf@lNzf@?h@"
    }
  },
  {
    "properties": {
      "code": "N1_ARTE041101",
      "pme": null,
      "niveau": 1,
      "visible_internet": 1,
      "visible_intranet": 1,
      "parent": "N0_ARE_030",
      "fcd": null,
      "type": "trr",
      "id": "N1_ARTE041101",
      "shape": "ue{rGkxcb@m@sCa@aC??_AkI??wBsTyAcP??}@_M??wBsZ??WqD??i@qH??_BwR??WaD??]wD_CoW"
    }
  },
  {
    "properties": {
      "code": "N1_501",
      "pme": null,
      "niveau": 1,
      "visible_internet": 0,
      "visible_intranet": 1,
      "parent": "N0_501",
      "fcd": null,
      "type": "trr",
      "id": "N1_501",
      "shape": "cafsGsgma@hAeCjAcCtAoCbBwCxBmDhEsGrCcE`CkDPUzCmEjCmD`AiAVYvB{BxAqA\\Yn@i@`As@fCeBp@e@bC_BhD{BtCkBr@e@n@a@|I}Fr@e@hFiDhC{Ar@a@RMf@Yv@c@jAo@pAs@xAs@dAi@t@]r@[@?"
    }
  }
];
export const TRAFFIC_LEVELS: TrafficLevels = {
  "N0_DDE_006": [
    {
      "time": 1795107240000,
      "nsv_id": 2
    }
  ],
  "N1_CLE_02": [
    {
      "time": 1795107180000,
      "nsv_id": 1
    }
  ],
  "N1_ARTE041101": [
    {
      "time": 1795107290025,
      "nsv_id": 0
    }
  ]
};
export const ROUTE_CALENDAR_A: RouteCalendar = {
  "startDate": "2026-11-16T23:00:00.000Z",
  "endDate": "2026-12-30T23:00:00.000Z",
  "calendar": [
    "2026-12-27T23:00:00.000Z",
    "2026-12-28T23:00:00.000Z",
    "2026-12-29T23:00:00.000Z",
    "2026-12-30T23:00:00.000Z",
    "2026-11-20T23:00:00.000Z",
    "2026-11-27T23:00:00.000Z",
    "2026-12-04T23:00:00.000Z",
    "2026-12-25T23:00:00.000Z",
    "2026-12-11T23:00:00.000Z",
    "2026-12-18T23:00:00.000Z",
    "2026-11-16T23:00:00.000Z",
    "2026-11-17T23:00:00.000Z",
    "2026-11-18T23:00:00.000Z",
    "2026-11-19T23:00:00.000Z",
    "2026-11-22T23:00:00.000Z",
    "2026-11-23T23:00:00.000Z",
    "2026-11-24T23:00:00.000Z",
    "2026-11-25T23:00:00.000Z",
    "2026-11-26T23:00:00.000Z",
    "2026-11-29T23:00:00.000Z",
    "2026-11-30T23:00:00.000Z",
    "2026-12-01T23:00:00.000Z",
    "2026-12-02T23:00:00.000Z",
    "2026-12-03T23:00:00.000Z",
    "2026-12-06T23:00:00.000Z",
    "2026-12-07T23:00:00.000Z",
    "2026-12-08T23:00:00.000Z",
    "2026-12-09T23:00:00.000Z",
    "2026-12-10T23:00:00.000Z",
    "2026-12-13T23:00:00.000Z",
    "2026-12-14T23:00:00.000Z",
    "2026-12-15T23:00:00.000Z",
    "2026-12-16T23:00:00.000Z",
    "2026-12-17T23:00:00.000Z",
    "2026-12-20T23:00:00.000Z",
    "2026-12-21T23:00:00.000Z",
    "2026-12-22T23:00:00.000Z",
    "2026-12-23T23:00:00.000Z",
    "2026-12-24T23:00:00.000Z",
    "2026-11-21T23:00:00.000Z",
    "2026-11-28T23:00:00.000Z",
    "2026-12-05T23:00:00.000Z",
    "2026-12-12T23:00:00.000Z",
    "2026-12-19T23:00:00.000Z",
    "2026-12-26T23:00:00.000Z"
  ]
};

// The Bastille cable car, as M answers: its route, its two stations (in the stop list, no town),
// a timetable that names no stop, and no departures.
export const CABLE_ROUTE: Route = {
  id: "BUL:BUL",
  gtfsId: "BUL:BUL_1",
  shortName: "BUL",
  longName: "Téléphérique Grenoble-Bastille / Quai Stéphane Jay",
  color: "FF00FF",
  textColor: "FFFFFF",
  mode: "CABLE_CAR",
  type: "BUL",
};

export const CABLE_STATIONS: Cluster[] = [
  { id: "BUL:BASTILLE", code: "BUL:BASTILLE", city: "", name: "Téléphérique Grenoble-Bastille", lat: 45.198644, lon: 5.724519, visible: true },
  { id: "BUL:QUAIJAY", code: "BUL:QUAIJAY", city: "", name: "Quai Stéphane Jay", lat: 45.192984, lon: 5.726084, visible: true },
];

export const CABLE_TIMETABLE = {
  "0": { arrets: [], trips: [], prevTime: null, nextTime: null },
  "1": { arrets: [], trips: [], prevTime: null, nextTime: null },
};

/** A few real days: Monday 14 December 2026 is not listed, the cable car is closed then. */
export const CABLE_CALENDAR: RouteCalendar = {
  startDate: "2025-11-30T23:00:00.000Z",
  endDate: "2027-01-02T23:00:00.000Z",
  calendar: ["2026-12-12T23:00:00.000Z", "2026-12-14T23:00:00.000Z"],
};
