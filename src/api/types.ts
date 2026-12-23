// Types mirror the real responses from data.mobilites-m.fr/api (verified against live data).

export type TransitMode = "TRAM" | "BUS" | "FUNICULAR" | "CABLE_CAR" | "RAIL" | "WALK";

/** GET /routers/default/index/routes */
export interface Route {
  id: string; // e.g. "SEM:A"
  gtfsId: string;
  shortName: string; // "A", "C3", "12"...
  longName: string;
  color: string; // hex without '#'
  textColor: string;
  mode: TransitMode;
  type: string;
  timeSheet?: boolean;
}

/** GET /routers/default/index/routes/{routeId}/clusters
 *  GET /points/json?types=clusters — a stop grouping (a named stop, both directions) */
export interface Cluster {
  id: string; // "SEM:LP"
  code: string; // "SEM:GENLP" — used for stoptimes
  city: string;
  name: string;
  lat: number;
  lon: number;
  visible?: boolean;
  /** Area, from /points/json: "LaMetro" (Grenoble), "LeGresivaudan", "PaysVoironnais"… or none. */
  epci?: string;
}

/** One upcoming passage at a stop. */
export interface StopTime {
  stopId: string;
  stopName: string;
  scheduledArrival: number; // seconds since serviceDay
  scheduledDeparture: number;
  realtimeArrival: number;
  realtimeDeparture: number;
  arrivalDelay: number; // seconds
  departureDelay: number;
  realtime: boolean;
  realtimeState: string; // "UPDATED" | "SCHEDULED" ...
  serviceDay: number; // unix seconds (midnight of service day)
  tripId: string;
  occupancy?: string; // seen: "Faible", "Modérée"
  occupancyId?: number;
  timepoint?: boolean;
  pickupType?: string; // "0" everywhere seen so far
  /** Present on some real-time trips; true = the trip is not running. */
  cancelled?: boolean;
}

export interface PatternInfo {
  id: string;
  desc: string; // destination label
  dir: number;
  shortDesc: string;
  lastStop: string;
  lastStopName: string;
}

/** GET /routers/default/index/clusters/{code}/stoptimes */
export interface PatternStopTimes {
  pattern: PatternInfo;
  times: StopTime[];
}

/** Normalised "next departure" row for the UI. */
export interface Departure {
  routeShortName: string;
  routeColor?: string;
  routeTextColor?: string;
  mode?: TransitMode;
  headsign: string; // destination
  etaSeconds: number; // seconds from now until realtime departure
  delaySeconds: number;
  realtime: boolean;
  occupancy?: string;
  tripId: string;
}

/** A disruption/event from GET /dyn/evt/json (an object keyed by `code`; checked live). */
export interface TransitEvent {
  code: string;
  /** "restriction_ltc" (transit), "chantier", "restriction", "bouchon", "panne"… */
  type: string;
  /** "16/11/2026 16:12", Grenoble time. */
  dateDebut: string;
  dateFin: string;
  /** "Title|jusqu'au 01/01/2027 03:00|Body" (2 to 4 parts). */
  texte: string;
  titre: string;
  description?: string;
  /** Shown to transit riders (false for road traffic, bike…). */
  visibleTC: boolean;
  /** Lines, "SEM_C3" (comma-separated; only single lines seen so far). */
  listeLigne?: string;
  plan?: string;
}

/** One stop of a line in GET /ficheHoraires/json. */
export interface TimetableStop {
  /** The platform, "SEM:2217". */
  stopId: string;
  name: string;
  city: string;
  /** Scheduled times, seconds since midnight of the asked day (can pass 86400 after midnight). */
  trips: (number | string)[];
  /** The named stop (cluster) it belongs to: `code` opens the stop screen. */
  parentStation: { code: string; name: string; city: string };
}

/** One direction of GET /ficheHoraires/json: stops in order, first stop first. */
export interface TimetableDirection {
  arrets: TimetableStop[];
  trips: { tripId: string }[];
  /** Asked-for time of the page before / after, same "Paris wall clock as UTC" ms as `time`. */
  prevTime?: number;
  nextTime?: number;
  /**
   * Set by us: the day the page's times belong to, when it isn't the day asked:
   * after the last departure M sends that day's first (past) trips; we ask the next day instead.
   */
  date?: string;
}

/** OpenTripPlanner itinerary (GET /routers/default/plan). */
export interface PlanLeg {
  /** "WALK", "TRAM", "BUS", "RAIL", "BICYCLE"… */
  mode: string;
  /** GTFS id, e.g. "SEM:92" for tram B: our `Route.gtfsId`, not `Route.id`. */
  routeId?: string;
  transitLeg?: boolean;
  /** Always false in M's planner so far: timetable times. */
  realTime?: boolean;
  startTime: number;
  endTime: number;
  duration: number;
  distance: number;
  route?: string;
  routeShortName?: string;
  routeColor?: string;
  /** "Grenoble, Victor Hugo" (town, then stop); "Origin" / "Destination" for the ends. */
  from: { name: string; lat: number; lon: number };
  to: { name: string; lat: number; lon: number };
  /** Encoded polyline, precision 5. */
  legGeometry?: { points: string; length: number };
  headsign?: string;
  /** The ride's trip, the same id as `/stoptimes`. */
  tripId?: string;
  /** With `showIntermediateStops=true`: the stops passed without getting off. */
  intermediateStops?: { name: string; lat?: number; lon?: number; arrival?: number; departure?: number }[];
}

export interface Itinerary {
  duration: number;
  startTime: number;
  endTime: number;
  walkTime: number;
  transitTime: number;
  waitingTime: number;
  transfers: number;
  legs: PlanLeg[];
}

export interface PlanResponse {
  plan?: { itineraries: Itinerary[] };
  /** Set by us when the answer came from the offline copy: when it was saved (ms). */
  savedAt?: number;
  /**
   * In an HTTP 200 answer. `message` "PATH_NOT_FOUND" (id 404) = really no trip; "SYSTEM_ERROR"
   * (id 500, "calculateur temporairement indisponible") = M's planner failed (it does, every time,
   * for some pairs such as Victor Hugo → Vizille).
   */
  error?: { id?: number; message?: string; msg: string };
}

/**
 * One result of `GET /findType/json?types=rue,lieux&query=`: a street (with
 * the position of each house number it knows) or a named place ("CHU Grenoble Alpes - site Sud").
 */
export interface PlaceFeature {
  type: "Feature";
  properties: {
    id: string | number;
    type: "rue" | "lieux" | string;
    LIBELLE: string;
    COMMUNE: string;
    /** "LaMetro" for the Grenoble area, another area's name, or null. */
    epci: string | null;
    importance?: number;
    /** Places only: "centre médical", "loisir"… */
    typeLieux?: string;
    /** Streets only: house number → its position. */
    numero?: Record<string, { lat: number; lon: number }>;
  };
  geometry: { type: "Point"; coordinates: [number, number] };
}


// ── multimodal layers, GET /points/json?types=<type>&epci=All ──
// Only the fields the app reads; types as seen in the live answers (null where M sends null).

/** A GeoJSON point feature of /points/json (position only in the geometry for most types). */
export interface PointFeature<P> {
  type: "Feature";
  properties: P;
  geometry?: { type: "Point"; coordinates?: [number, number] };
}

/** types=parking (72): car parks, P+R included (`nb_pr` = places reserved for P+R users). */
export interface ParkingProps {
  id: string; // "38185-P-012", same key as /dyn/parking/json
  nom: string; // upper case as sent: "HOCHE - CENTRE"
  adresse: string;
  commune: string;
  gratuit: boolean;
  nb_places: number;
  nb_pr?: number | null; // missing once (Chavant)
  hauteur_max: number | string | null; // cm, or "N/A"
  type_ouvrage: string; // "ouvrage" (multi-storey) | "enclos_en_surface"
  tarif_1h: number | null; // €
  tarif_24h: number | null;
}

/** GET /dyn/parking/json: live state per car park id; 26 of 72 send numbers. */
export interface ParkingLive {
  time: number; // ms
  nb_places_libres: number | null;
  nb_parking_libres: number | null;
  nb_pr_libres: number | null;
  /** 0 = no live data; 1–3 seen, meaning not documented (looks like a fill level): unused. */
  nsv_id: number;
}

/** One charging point of an `irve` station. */
export interface IrvePlug {
  puissance_nominale: number; // kW
  prise_type_2: string; // "true" | "false" (strings)
  prise_type_combo_ccs: string;
  prise_type_chademo: string;
  prise_type_ef: string;
  gratuit: string;
}

/** types=irve (451): EV charging stations (national IRVE data). No live state. */
export interface IrveProps {
  id: string;
  nom_station: string;
  nom_enseigne: string;
  nom_operateur: string;
  adresse_station: string;
  nbre_pdc: number;
  condition_acces: string; // "Accès libre", "Accès réservé"
  horaires: string; // "24/7"
  pdc: IrvePlug[];
}

/** types=MVC (127): Métrovélo bike lockers (Minibox, MvéloBox, Consigne collective). */
export interface BikeLockerProps {
  id: string;
  LIBELLE: string;
  ADRESSE: string;
  COMMUNE: string;
  type_consigne_sit: string;
  TOTAL: number; // places
}

/** types=MVA (5): Métrovélo agencies ("Mvélo+ Campus"). */
export interface BikeAgencyProps {
  id: string;
  LIBELLE: string;
  ADRESSE: string;
  commune: string;
}

/** types=autostop (584): car-pool / hitch-hiking points ("Aire de covoiturage"). */
export interface CarpoolProps {
  id: string;
  nom_lieu: string;
  ad_lieu: string | null;
  com_lieu: string;
  nbre_pl: number | null;
  service?: string; // "M covoit' Pouce"
  typeCov: string;
}

/** types=agenceM (5): M's agencies, opening hours per day ("8:00-18:30", "Fermée"). */
export interface AgencyProps {
  id: string;
  NOM: string;
  RUE: string;
  CODEPOSTAL: number;
  COMMUNE: string;
  TELEPHONE: string | null;
  HORAIRES_LUNDI: string | null;
  HORAIRES_MARDI: string | null;
  HORAIRES_MERCREDI: string | null;
  HORAIRES_JEUDI: string | null;
  HORAIRES_VENDREDI: string | null;
  HORAIRES_SAMEDI: string | null;
  HORAIRES_DIMANCHE: string | null;
}

// ---------- Airweb (M's ticketing provider), checked with a real account ----------
// Only the fields the app reads are typed; the real answer holds much more (blueprint config,
// override rules, `payload` = the signed validation data, never read or shown).

/** One ticket or pass from `GET /shop/customer/wallet/tickets`. */
export interface AirwebTicket {
  contractId: string;
  /** Base64 JSON of the ticket state; only `lastPunchLocation.line` is read (lib/tickets). */
  payload?: unknown;
  contractData?: {
    gbtc?: {
      label?: string; // "18-64 ans 30 Jours"
      order?: { id?: string; createdAt?: string; identifier?: string }; // "0580-1901-1380"
      network?: { id?: number; name?: string }; // "M réso"
    };
  };
  contractBlueprint?: {
    name?: string;
    config?: { settings?: { contractDurationExpression?: string | null } }; // "P30D"
  };
  validationState?: {
    remainingPunches: number | null; // null for a pass
    lastValidationAt: string | null;
    contractStartDate: string | null; // set by the first validation (pass started then)
    contractEndDate: string | null;
    validationStartDate: string | null;
    validationEndDate: string | null; // end of the current trip's validity
    validationPassengerCount: number | null;
  };
}

// ---------- The account (real answers, account) ----------
// Only the fields the app reads are typed.

/** Airweb `GET /shop/benefit/statuses`: one fare reduction ("Etudiant", "QFA") of one network. */
export interface AirwebBenefit {
  id: string;
  code?: string;
  name: string;
  /** 1 = M réso (the only network whose name M sends, on tickets); 2–6 have no name anywhere. */
  networkId: number;
  identityRequired?: boolean;
  identityValidated?: boolean;
  cmiRequired?: boolean; // carte mobilité inclusion
  cmiValidated?: boolean;
  studentRequired?: boolean;
  studentValidated?: boolean;
  photoRequired?: boolean;
  photoValidated?: boolean;
  mproRequired?: boolean;
  /** 0 = none; 1–5 = the quotient familial band ("QF1 TAG" 1, "QFA" 2 … "QFD" 5). */
  qfRequired?: number;
  startDate?: string | null;
  endDate?: string | null;
  [extra: string]: unknown;
}

/** Airweb `GET /shop/customer/orders`: one purchase. Prices in cents. */
export interface AirwebOrder {
  id: string;
  identifier?: string; // "0580-1901-1380"
  price: number;
  currency?: string; // "EUR"
  status: string; // "COMPLETED" | "CANCELED" seen
  createdAt: string;
  paymentMethod?: string; // "CARD" seen
  discountAmount?: number | null;
  articles?: {
    productLabel?: string;
    quantity?: number;
    networkId?: number;
    productPrice?: number; // cents, VAT included
    productTaxRatio?: number; // 0.1 seen
    [extra: string]: unknown;
  }[];
  [extra: string]: unknown;
}

/** pmgback status of a checked document or the photo: "VALIDATED", "VERIFIED" seen. */
type PmgStatus = string | null;

/** pmgback `GET /v1/mobilityAccount/me` (dates: epoch ms, birth date `[y, m, d]`). */
export interface PmgMe {
  mobilityAccount?: {
    mobilityAccountId?: number | string;
    userOrigin?: string;
    mobilityAccountCreationDate?: number;
    status?: string; // "ACTIVE"
    mobilityAccountIdentity?: {
      mobilityAccountId?: number | string;
      mobilityAccountLastName?: string | null;
      mobilityAccountFirstName?: string | null;
      mobilityAccountBirthName?: string | null;
      mobilityAccountBirthDate?: number[] | null;
      mobilityAccountIdentityStatus?: PmgStatus;
      /** Where M keeps the Oùra card number (sic, M's site reads it here). */
      mobilityAccountMiddleNames?: string | null;
    } | null;
    mobilityAccountContactDetails?: {
      mobilityAccountId?: number | string;
      mobilityAccountPhoneNumber?: string | null;
      mobilityAccountMobileNumber?: string | null;
      mobilityAccountMobileNumberVerified?: boolean;
      mobilityAccountEmailAddress?: string | null;
      mobilityAccountEmailAddressVerified?: boolean;
      mobilityAccountContactDetailsStatus?: PmgStatus;
    } | null;
    mobilityAccountPhotos?: { mobilityAccountId?: number | string; filePath?: string | null; status?: PmgStatus; mobilityAccountPhotoModificationDate?: number }[] | null;
    mobilityAccountStatusesHistory?: { mobilityAccountStatusHistoryId?: number; mobilityAccountId?: number | string; creationDate?: number; status?: string; modificationDate?: number | null }[] | null;
    /** Number plate: M's site reads `vehicles[0].numberPlate` (not seen live yet). */
    mobilityAccountDriver?: {
      vehicles?: { numberPlate?: string | null }[] | null;
      /** Driving licence (from M's site, not seen live). Dates: as M sends them. */
      drivingLicence?: {
        reference?: string | null;
        issueDate?: unknown;
        issueLocation?: string | null;
        status?: string | null;
        expirationDate?: unknown;
      } | null;
    } | null;
  };
}

/**
 * pmgback `GET /v1/mobilityaccounts/me/addresses`: one address. Fields from M's site code
 * (not seen live yet); the same object is the body of `PUT …/addresses`.
 */
export interface PmgAddress {
  addressId?: number | string | null;
  addressName?: string; // "HOME" | "WORK" | "INVOICING"
  addressStatus?: string;
  addressNumber?: string | null;
  addressStreet?: string | null;
  addressComplement?: string | null;
  addressPostalCode?: string | null;
  addressCity?: string | null;
  addressCountry?: string | null;
  /** Home only: the proof photo M checks (from M's site, not seen live). */
  documentaryProof?: { status?: string | null; documentaryProofFiles?: unknown[] | null } | null;
  /** Sent with a home address: the proof as a data URL, as M's site sends it. */
  frontSideScan?: string;
  hasUploadedScans?: boolean;
}

/** `PUT /v1/mobilityAccounts/me/drivingLicense`: the body M's site sends (photos only, "A"). */
export interface PmgDrivingLicenceBody {
  licenseNumber: string;
  issueDate: string;
  issueLocation: string;
  hasUploadedScans: boolean;
  frontSideScan: string;
  backSideScan: string;
  status: string;
}

/** pmgback `GET /v1/cms/servicefunctions`: one link of M's service catalogue. */
export interface PmgServiceFunction {
  id: number;
  title: string;
  description?: string | null;
  /** A base64 PNG data URL, or the name of an icon inside M's own app. */
  icon?: string | null;
  label?: string;
  linkType?: string; // "HTTP" | "PAGE" | "DEEPLINK"
  url?: { multiplatformUrlId?: number; urlWeb?: string; urlAndroid?: string; urlIos?: string; relativeUrl?: string } | null;
  order?: number | null;
  faveSections?: { favSectionId?: number; label: string; picto?: string | null; order?: number | null }[] | null;
  [extra: string]: unknown;
}

// ---------- Open-API extras (shapes from the real answers) ----------

/** GBFS text in several languages (Citiz, v3): `[{ text, language }]`. */
export type GbfsText = { text: string; language: string }[];

/** One rate band of a GBFS pricing plan ("1.25 € each 15 min from minute 0"). */
export interface GbfsRate {
  start: number;
  end?: number;
  rate: number;
  interval: number;
}

export interface GbfsPlan {
  plan_id: string;
  /** Citiz: language array; Voi: plain text. */
  name: GbfsText | string;
  currency: string;
  /** Fixed price to start (Voi: 0.49 unlock; Citiz: 0). */
  price: number;
  per_min_pricing?: GbfsRate[];
  per_km_pricing?: GbfsRate[];
  /** Citiz: a long French text of every band; unused (the bands are read instead). */
  description?: GbfsText | string;
  is_taxable?: boolean;
}

/** `gbfs/citiz_grenoble/station_information` (397 stations: Alpes-Loire, not only Grenoble). */
export interface CitizStation {
  station_id: string;
  name: GbfsText;
  lat: number;
  lon: number;
  /** Sometimes absent. */
  address?: string;
  capacity?: number;
  parking_type?: string;
  is_virtual_station?: boolean;
}

/**
 * `gbfs/citiz_grenoble/vehicle_status` (543 cars). `current_range_meters` is 300000 for 537 of 543
 * (a placeholder: never shown); `current_fuel_percent` 0 on 33 (unknown: hidden).
 */
export interface CitizVehicle {
  vehicle_id: string;
  lat: number;
  lon: number;
  is_reserved: boolean;
  is_disabled: boolean;
  vehicle_type_id: string;
  current_fuel_percent?: number;
  /** 300000 on 537 of 543 cars: a placeholder, never shown. */
  current_range_meters?: number;
  station_id?: string;
  home_station_id?: string;
  vehicle_equipment?: string[];
  last_reported?: string;
}

export interface CitizVehicleType {
  vehicle_type_id: string;
  form_factor: string;
  /** "combustion" | "electric" | "hybrid"… as sent. */
  propulsion_type: string;
  name: GbfsText;
  default_pricing_plan_id?: string;
  /** 0 for every model: not shown. */
  max_range_meters?: number;
  make?: GbfsText;
  model?: GbfsText;
}

/** `gbfs/voi_grenoble/free_bike_status` (v2.3, ~1 900 vehicles, 955 kB). */
export interface VoiVehicle {
  bike_id: string;
  lat: number;
  lon: number;
  is_reserved: boolean;
  is_disabled: boolean;
  /** "voi_scooter" | "voi_bike" seen. */
  vehicle_type_id: string;
  current_range_meters?: number;
  pricing_plan_id?: string;
  rental_uris?: { android?: string; ios?: string };
  /** Seconds. */
  last_reported?: number;
}

/** A GBFS answer: `{ last_updated, ttl, data }` (Citiz: ISO date; Voi: seconds). */
export interface GbfsAnswer<D> {
  last_updated: string | number;
  ttl: number;
  data: D;
}

/** `points/json?types=CAM` (6 road webcams). `CODE` matches a `/cam` video name. */
export interface CamProps {
  CODE: string;
  LIBELLE: string;
  commune?: string;
  TYPE?: string;
  type?: string;
  id?: string;
  epci?: string;
  /** Camera heading in degrees; M's site turns its icon with it. Unused. */
  CAP?: number;
  nsv?: number;
}

/** `/cam`: the webcams that have a video right now (3 of 6 at the time of writing). `time` in s. */
export interface CamVideo {
  name: string;
  time: number;
  /** "/api/cam/video?name=Meylan.mp4" (≈ 1.3 MB mp4, CORS open, no Origin needed). */
  url: string;
}

/** `/dyn/indiceAtmoCommunal/{insee}/json`: Atmo Auvergne-Rhône-Alpes air quality. */
export interface AirAnswer {
  commentaire?: string;
  // `picto_url`: pictures on Atmo's own server, never loaded (privacy: requests go to M's API only).
  definitions: {
    indice: number;
    qualificatif: string;
    couleur: string;
    picto_url?: string;
    recommandations: { categorie: string; texte: string; picto_url?: string; lien?: string | null }[];
  }[];
  indices: {
    echeance: number;
    date_echeance: string;
    indice: number;
    qualificatif: string;
    couleur_html: string;
    commune_nom?: string;
    commune_insee?: string;
    date_calcul?: string;
    /** "prévision". */
    type_valeur?: string;
    polluants_majoritaires?: string[];
    sous_indices?: { polluant_nom: string; concentration: number; indice: number }[];
  }[];
}

/** `/lines/poly?types=trr`: road sections (403), shape = encoded polyline (precision 5). */
export interface TrafficShape {
  properties: {
    id: string;
    code?: string;
    type?: string;
    parent?: string | null;
    pme?: unknown;
    fcd?: unknown;
    visible_intranet?: number;
    /** 0 = coarse view (zoomed out), 1 = detailed view (zoomed in). */
    niveau: number;
    /** 0 on 150 sections: M keeps them off its public site, so do we. */
    visible_internet: number;
    shape: string;
  };
}

/** `/dyn/trr/json`: per section id, its level(s); the last one counts (as on M's site). */
export type TrafficLevels = Record<string, { time: number; nsv_id: number }[]>;

/** `routers/default/index/routes/{id}/calendar`: every day the line runs in the period. */
export interface RouteCalendar {
  startDate: string;
  endDate: string;
  calendar: string[];
}
