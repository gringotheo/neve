import { API_BASE } from "../config";
import { noteLiveAnswer, noteNoNetwork } from "../store/connection";
import type { Route, Cluster, PatternStopTimes, Departure, TransitEvent, PlanResponse, PlaceFeature, TimetableDirection, PointFeature, ParkingLive, GbfsAnswer, CamVideo, AirAnswer, TrafficShape, TrafficLevels, RouteCalendar } from "./types";
import type { PolyFeature } from "../lib/networkGeo";
import type { RouteTypeBlock } from "../lib/lineGroups";
import { addDays, fromWallMs, mergePlatforms, nowWall as nowWallClock, pageBefore, wallMs as wallMsOf, type Wall } from "../lib/timetable";
import { displayCase } from "../lib/displayCase";
import { DAY_TRIPS, dayPageTime, serviceDayOf, sliceDay, stopTimesFromDay } from "../lib/dayTimetable";
import { routeIdOfPattern } from "../lib/departures";

export class ApiError extends Error {
  readonly status: number;
  readonly path: string;
  constructor(status: number, path: string, detail?: string) {
    super(`API ${status} on ${path}${detail ? `: ${detail}` : ""}`);
    this.status = status;
    this.path = path;
  }
}

/**
 * The API sometimes refuses a request with HTTP 200 and a body of just
 * `{"error": "…"}` (e.g. "Missing origin header" when no Origin is sent).
 */
function errorBody(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  const error = (body as { error?: unknown }).error;
  return keys.length === 1 && typeof error === "string" ? error : null;
}

/**
 * A request M hasn't answered after this long is given up, so a weak network (a tunnel, poor
 * 4G) ends on the screen's error + "Réessayer" instead of an endless "Chargement"
 * . Long enough for the 0.7 MB line shapes on a slow connection.
 */
export const REQUEST_TIMEOUT_MS = 20_000;

export class TimeoutError extends Error {
  constructor(path: string) {
    super(`API timeout on ${path}`);
    this.name = "TimeoutError";
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  // Our own controller (AbortSignal.any is too new for older iPhones): aborts on the caller's
  // signal (React Query cancelling) or on the time limit.
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, REQUEST_TIMEOUT_MS);
  const cancel = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await getJsonOnce<T>(path, ctrl.signal);
  } catch (e) {
    if (timedOut) throw new TimeoutError(path);
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

/**
 * Answers the service worker serves from its saved copy even with network (line shapes, a line's
 * whole day): they say nothing about being online.
 */
const ALWAYS_SAVED = /\/lines\/poly\b|nbTrips=500\b/;

const savedAts = new WeakMap<object, number>();

/** When the service worker saved this answer, if it came from its copy (no network then). */
export function savedAtOf(body: unknown): number | undefined {
  return typeof body === "object" && body !== null ? savedAts.get(body) : undefined;
}

async function getJsonOnce<T>(path: string, signal: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { signal });
  } catch (e) {
    if (!signal.aborted) noteNoNetwork();
    throw e;
  }
  // Stamped by the service worker on the copies it saves (see vite.config.ts).
  const savedAt = Number(res.headers.get("x-saved-at")) || undefined;
  if (!ALWAYS_SAVED.test(path)) {
    if (savedAt) noteNoNetwork();
    else noteLiveAnswer();
  }
  if (res.status === 204) return [] as unknown as T; // the API answers 204 for "no result"
  if (!res.ok) throw new ApiError(res.status, path);
  const body: unknown = await res.json();
  const error = errorBody(body);
  if (error !== null) throw new ApiError(res.status, path, error);
  if (savedAt && typeof body === "object" && body !== null) savedAts.set(body, savedAt);
  return body as T;
}

/**
 * A tiny answer (one line, about 0.2 kB), asked only to learn whether M answers again while the
 * app says "Hors ligne" (`useCheckWhenOffline`).
 */
export function askIfMAnswers(): Promise<unknown> {
  return getJson<unknown>("/routers/default/index/routes?codes=SEM:A");
}

/** All lines of every network (trams, buses, coaches, SNCF…). */
export function fetchRoutes(signal?: AbortSignal): Promise<Route[]> {
  return getJson<Route[]>("/routers/default/index/routes", signal);
}

/** M's own config: badge shape per line type (circle / rounded / rectangle). */
export function fetchRouteTypes(signal?: AbortSignal): Promise<RouteTypeBlock[]> {
  return getJson<RouteTypeBlock[]>("/front/config/routestypes_2", signal);
}

/** Line shapes as encoded polylines: 0.7 MB instead of 4.5 MB of GeoJSON. */
export async function fetchLineShapes(signal?: AbortSignal): Promise<PolyFeature[]> {
  const fc = await getJson<{ features?: PolyFeature[] }>("/lines/poly?types=ligne", signal);
  return fc.features ?? [];
}

/**
 * Every stop (cluster) in the region (~4 150). In this endpoint the position is
 * only in the GeoJSON geometry, not in the properties: read it from there.
 */
export async function fetchAllClusters(signal?: AbortSignal): Promise<Cluster[]> {
  const fc = await getJson<{
    features?: { properties: Omit<Cluster, "lat" | "lon">; geometry?: { coordinates?: [number, number] } }[];
  }>("/points/json?types=clusters&epci=All", signal);
  return (fc.features ?? []).flatMap((f): Cluster[] => {
    const [lon, lat] = f.geometry?.coordinates ?? [];
    if (typeof lon !== "number" || typeof lat !== "number" || !Number.isFinite(lon) || !Number.isFinite(lat)) return [];
    return [{ ...f.properties, name: cleanName(f.properties.name), city: cleanOpt(f.properties.city), lon, lat }];
  });
}

/**
 * M's names sometimes hold double spaces: one space, trimmed.
 * A name sent all in capitals ("PALAIS DES SPORTS") is shown in normal case, words unchanged
 * (same rule for stops and services, `displayCase`).
 */
export function cleanName(name: string): string {
  return displayCase(name.replace(/\s+/g, " ").trim());
}

const cleanOpt = <T extends string | undefined>(s: T): T => (typeof s === "string" ? (cleanName(s) as T) : s);

/** Stops served by one line. */
export async function fetchRouteClusters(routeId: string, signal?: AbortSignal): Promise<Cluster[]> {
  const list = await getJson<Cluster[]>(`/routers/default/index/routes/${encodeURIComponent(routeId)}/clusters`, signal);
  return list.map((c) => ({ ...c, name: cleanName(c.name), city: cleanOpt(c.city) }));
}

export class NothingSavedError extends Error {
  constructor(clusterCode: string) {
    super(`No saved timetable for ${clusterCode}`);
    this.name = "NothingSavedError";
  }
}

/**
 * A stop's planned departures from the saved days of its lines (never shown as live), for when
 * its real time can't be had at all. Without network these come from the service worker's copy.
 */
export async function fetchPlannedStopTimes(clusterCode: string, signal?: AbortSignal): Promise<PatternStopTimes[]> {
  const { date } = serviceDayOf(wallMsOf(nowWallClock()));
  // M may list a line twice for one stop.
  const routeIds = [...new Set((await fetchClusterRoutes(clusterCode, signal)).map((r) => r.id))];
  const days = await Promise.all(
    routeIds.map((id) =>
      askTimetablePage(id, dayPageTime(date), DAY_TRIPS, signal).then(
        (day) => stopTimesFromDay(id, day, date, clusterCode),
        () => null
      )
    )
  );
  if (days.every((d) => d === null)) throw new NothingSavedError(clusterCode);
  return days.flatMap((d) => d ?? []);
}

/** Lines serving a stop. */
export function fetchClusterRoutes(clusterCode: string, signal?: AbortSignal): Promise<Route[]> {
  return getJson<Route[]>(`/routers/default/index/clusters/${encodeURIComponent(clusterCode)}/routes`, signal);
}

/** Raw real-time passages at a stop (phase 2). */
export async function fetchStopTimes(clusterCode: string, signal?: AbortSignal): Promise<PatternStopTimes[]> {
  const list = await getJson<PatternStopTimes[]>(`/routers/default/index/clusters/${encodeURIComponent(clusterCode)}/stoptimes`, signal);
  for (const routeId of new Set(list.map((p) => routeIdOfPattern(p.pattern.id)))) saveDayTimetable(routeId);
  return list.map((p) => ({
    ...p,
    pattern: { ...p.pattern, desc: cleanOpt(p.pattern.desc), lastStopName: cleanOpt(p.pattern.lastStopName) },
  }));
}

/** Normalised, sorted next departures at a stop (phase 2). */
export async function fetchDepartures(
  clusterCode: string,
  routeIndex: Map<string, Route>,
  signal?: AbortSignal
): Promise<Departure[]> {
  const patterns = await fetchStopTimes(clusterCode, signal);
  const nowSec = Date.now() / 1000;
  const rows: Departure[] = [];
  for (const p of patterns) {
    const routeId = p.pattern.id.split(":").slice(0, 2).join(":");
    const route = routeIndex.get(routeId);
    for (const t of p.times) {
      const eta = t.serviceDay + t.realtimeDeparture - nowSec;
      if (eta < -60) continue;
      rows.push({
        routeShortName: route?.shortName ?? routeId,
        routeColor: route?.color,
        routeTextColor: route?.textColor,
        mode: route?.mode,
        headsign: p.pattern.desc || p.pattern.lastStopName,
        etaSeconds: eta,
        delaySeconds: t.departureDelay,
        realtime: t.realtime,
        occupancy: t.occupancy,
        tripId: t.tripId,
      });
    }
  }
  return rows.sort((a, b) => a.etaSeconds - b.etaSeconds);
}

/** All events: transit disruptions, road works, traffic. Filter with `currentDisruptions`. */
export async function fetchEvents(signal?: AbortSignal): Promise<TransitEvent[]> {
  return Object.values(await getJson<Record<string, TransitEvent>>("/dyn/evt/json", signal));
}

/**
 * Timetable of a line, both directions ("0", "1"): every stop with the scheduled times of the
 * next `nbTrips` trips leaving the first stop from `wallMs`. Trap: `time` is Paris wall-clock
 * time written as UTC (see `wallMs` in lib/timetable). Timetable only, no real time.
 */
export async function fetchTimetable(
  routeId: string,
  wallMs: number,
  nbTrips: number,
  signal?: AbortSignal
): Promise<TimetableDirection[]> {
  const dirs = await fetchTimetablePage(routeId, wallMs, nbTrips, signal);
  // After a direction's last departure M sends that day's first (past) trips: ask the next day's
  // instead, and say which day they are (the fiche showed today's date with them).
  const asked = fromWallMs(wallMs);
  if (!dirs.some((d) => pageBefore(d.arrets, asked.minutes * 60))) return dirs;
  const date = addDays(asked.date, 1);
  // 04:00, not 00:00: until about 03:00 M still serves the previous day's.
  const next = await fetchTimetablePage(routeId, wallMsOf({ date, minutes: NEXT_DAY_FROM }), nbTrips, signal);
  return dirs.map((d, i) => (pageBefore(d.arrets, asked.minutes * 60) && next[i] ? { ...next[i], date } : d));
}

/**
 * The time to ask for a day's last departures in one direction (`dir`, index as `fetchTimetable`):
 * M's "earlier" from a day's first page points back to that same page, so ‹ found nothing ("go to the day before"). From 20:00, follows M's "later" pages while the next one is
 * still that day's; steps back 2 h when the service ended before. Null when M has nothing that day.
 */
export async function fetchDayEnd(routeId: string, date: string, dir: number, nbTrips: number, signal?: AbortSignal): Promise<Wall | null> {
  let minutes = 20 * 60;
  for (let i = 0; i < 8; i++) {
    const t = wallMsOf({ date, minutes });
    const page = (await fetchTimetablePage(routeId, t, nbTrips, signal))[dir];
    if (!page) return null;
    if (pageBefore(page.arrets, minutes * 60)) {
      if (minutes <= NEXT_DAY_FROM) return null;
      minutes -= 120;
      continue;
    }
    if (!page.nextTime || page.nextTime <= t) return { date, minutes };
    const later = fromWallMs(page.nextTime);
    if (later.date !== date) return { date, minutes };
    const next = (await fetchTimetablePage(routeId, page.nextTime, nbTrips, signal))[dir];
    if (!next || pageBefore(next.arrets, later.minutes * 60)) return { date, minutes };
    minutes = later.minutes;
  }
  return { date, minutes };
}

/** A day's first departure in one direction (from 04:00, see `NEXT_DAY_FROM`), or null. */
export async function fetchDayStart(routeId: string, date: string, dir: number, nbTrips: number, signal?: AbortSignal): Promise<Wall | null> {
  const page = (await fetchTimetablePage(routeId, wallMsOf({ date, minutes: NEXT_DAY_FROM }), nbTrips, signal))[dir];
  const times = page?.arrets.flatMap((a) => a.trips).filter((x): x is number => typeof x === "number") ?? [];
  return times.length ? { date, minutes: Math.floor(Math.min(...times) / 60) } : null;
}

/**
 * Where › goes from a page (`date` = the day it shows): M's next page, or the next day's first
 * departure when M sends nothing there. On a past day M answers 204 from about 23:00 (checked
 * Tram A Saturday 22:50 has times, 23:00 is empty, today's 23:05 has times), so
 * following its "later" left the fiche empty with ‹ › disabled.
 */
export async function fetchLater(routeId: string, nextTime: number, date: string, dir: number, nbTrips: number, signal?: AbortSignal): Promise<Wall | null> {
  const page = (await fetchTimetablePage(routeId, nextTime, nbTrips, signal))[dir];
  if (page) return fromWallMs(nextTime);
  return fetchDayStart(routeId, addDays(date, 1), dir, nbTrips, signal);
}

/** Minutes after midnight from which M's ficheHoraires serves the new day (03:00 still the old one). */
const NEXT_DAY_FROM = 4 * 60;

/**
 * Network trouble (offline, no answer in time), not an answer from M: the cases where a saved
 * day's timetable can stand in.
 */
export function isNetworkTrouble(e: unknown, signal?: AbortSignal): boolean {
  return !signal?.aborted && !(e instanceof ApiError) && !(e instanceof DOMException && e.name === "AbortError");
}

const savedDays = new Set<string>();

/**
 * Asks once per line and day for the whole day's timetable, so the app can stand in for M
 * without network. The answer is kept by the service worker (see `vite.config.ts`).
 */
export function saveDayTimetable(routeId: string, date = serviceDayOf(wallMsOf(nowWallClock())).date): void {
  const key = `${routeId}|${date}`;
  if (savedDays.has(key) || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  savedDays.add(key);
  askTimetablePage(routeId, dayPageTime(date), DAY_TRIPS).catch(() => savedDays.delete(key));
}

/** A page cut from the saved day, or the original error when that day was never saved. */
async function fromSavedDay(routeId: string, wallMs: number, nbTrips: number, error: unknown): Promise<TimetableDirection[]> {
  const { date, seconds } = serviceDayOf(wallMs);
  const day = await askTimetablePage(routeId, dayPageTime(date), DAY_TRIPS).catch(() => {
    throw error;
  });
  return sliceDay(day, date, seconds, nbTrips);
}

async function fetchTimetablePage(routeId: string, wallMs: number, nbTrips: number, signal?: AbortSignal): Promise<TimetableDirection[]> {
  try {
    const page = await askTimetablePage(routeId, wallMs, nbTrips, signal);
    saveDayTimetable(routeId, serviceDayOf(wallMs).date);
    return page;
  } catch (e) {
    if (!isNetworkTrouble(e, signal)) throw e;
    return fromSavedDay(routeId, wallMs, nbTrips, e);
  }
}

async function askTimetablePage(routeId: string, wallMs: number, nbTrips: number, signal?: AbortSignal): Promise<TimetableDirection[]> {
  const q = new URLSearchParams({ route: routeId, time: String(wallMs), nbTrips: String(nbTrips) });
  const body = await getJson<Record<string, TimetableDirection>>(`/ficheHoraires/json?${q}`, signal);
  return ["0", "1"]
    .map((k) => body[k])
    .filter((d): d is TimetableDirection => !!d && Array.isArray(d.arrets))
    .map((d) => ({
      ...d,
      arrets: d.arrets.map((a) => ({
        ...a,
        name: cleanOpt(a.name),
        city: cleanOpt(a.city),
        parentStation: a.parentStation && { ...a.parentStation, name: cleanOpt(a.parentStation.name), city: cleanOpt(a.parentStation.city) },
      })),
    }))
    .map(mergePlatforms);
}

/**
 * Streets and named places matching `query` (M's own search). It answers 204 for no result, and
 * for a query starting with a house number: split that off first (`lib/places.ts`).
 */
export async function fetchPlaces(query: string, signal?: AbortSignal): Promise<PlaceFeature[]> {
  const q = new URLSearchParams({ types: "rue,lieux", query });
  const body = await getJson<{ features?: PlaceFeature[] } | []>(`/findType/json?${q}`, signal);
  const features = Array.isArray(body) ? [] : (body.features ?? []);
  return features.map((f) => ({
    ...f,
    properties: { ...f.properties, LIBELLE: cleanName(f.properties.LIBELLE), COMMUNE: cleanOpt(f.properties.COMMUNE) },
  }));
}

/**
 * Trips from A to B, leaving now (M's OpenTripPlanner, ~1 s). Positions are [lat, lon]. M's
 * planner ignores disruptions and has timetable times only.
 */
export async function planJourney(
  from: [number, number],
  to: [number, number],
  modes = "TRANSIT,WALK",
  signal?: AbortSignal,
  /** Leave at / arrive by this Grenoble day and time; none = now. */
  when?: { date: string; time: string; arriveBy: boolean }
): Promise<PlanResponse> {
  const q = new URLSearchParams({
    fromPlace: `${from[0]},${from[1]}`,
    toPlace: `${to[0]},${to[1]}`,
    mode: modes,
    // 5 answers (M's planner often repeats one) and walking counted 5× its time, so a change
    // beats a long walk: Péri – Brossolette → Victor Hugo then gives "C → C1" and "15 → A" like
    // M's own app instead of "C + 13 min on foot" (OTP's
    // default is 2). Only for transit: a walk-only or bike search is asked as is.
    numItineraries: modes.includes("TRANSIT") ? "5" : "1",
    ...(modes.includes("TRANSIT") ? { walkReluctance: "5" } : {}),
    showIntermediateStops: "true", // for the stops passed in a trip's steps
  });
  if (when) {
    q.set("date", when.date);
    q.set("time", when.time);
    q.set("arriveBy", String(when.arriveBy));
  }
  const res = await getJson<PlanResponse>(`/routers/default/plan?${q.toString()}`, signal);
  const savedAt = savedAtOf(res);
  if (savedAt) res.savedAt = savedAt;
  for (const it of res.plan?.itineraries ?? [])
    for (const leg of it.legs ?? []) {
      leg.from = { ...leg.from, name: cleanName(leg.from.name) };
      leg.to = { ...leg.to, name: cleanName(leg.to.name) };
      leg.headsign = cleanOpt(leg.headsign);
      leg.intermediateStops = leg.intermediateStops?.map((x) => ({ ...x, name: cleanName(x.name) }));
    }
  return res;
}

/**
 * Raw features of one `/points/json` type (e.g. "parking"). Parse them with `lib/poi.ts`. "irve" is 1.4 MB: fetch it only when
 * its layer is on.
 */
export async function fetchPoints<P>(type: string, signal?: AbortSignal): Promise<PointFeature<P>[]> {
  const q = new URLSearchParams({ types: type, epci: "All" });
  const fc = await getJson<{ features?: PointFeature<P>[] } | []>(`/points/json?${q}`, signal);
  return Array.isArray(fc) ? [] : (fc.features ?? []);
}

/** Live free places per car park id (all 72 keys; numbers for 26 of them when checked). */
export function fetchParkingLive(signal?: AbortSignal): Promise<Record<string, ParkingLive>> {
  return getJson<Record<string, ParkingLive>>("/dyn/parking/json", signal);
}

// ---------- Open-API extras ----------

/** One GBFS feed of M's API ("citiz_grenoble", "station_information"). */
export function fetchGbfs<D>(producer: "citiz_grenoble" | "voi_grenoble", feed: string, signal?: AbortSignal) {
  return getJson<GbfsAnswer<D>>(`/gbfs/${producer}/${feed}`, signal);
}

/** The webcams that have a video right now. */
export function fetchCamVideos(signal?: AbortSignal): Promise<CamVideo[]> {
  return getJson<CamVideo[]>("/cam", signal);
}

/** Air quality of a town (INSEE code; Grenoble 38185): today and the next days. */
export function fetchAirQuality(insee: string, signal?: AbortSignal): Promise<AirAnswer> {
  return getJson<AirAnswer>(`/dyn/indiceAtmoCommunal/${encodeURIComponent(insee)}/json`, signal);
}

/** Road sections (shapes), once a day. */
export async function fetchTrafficShapes(signal?: AbortSignal): Promise<TrafficShape[]> {
  const fc = await getJson<{ features?: TrafficShape[] } | []>("/lines/poly?types=trr", signal);
  return Array.isArray(fc) ? [] : (fc.features ?? []);
}

/** Live road traffic level per section. */
export function fetchTrafficLevels(signal?: AbortSignal): Promise<TrafficLevels> {
  return getJson<TrafficLevels>("/dyn/trr/json", signal);
}

/** The days a line runs. */
export function fetchRouteCalendar(routeId: string, signal?: AbortSignal): Promise<RouteCalendar> {
  return getJson<RouteCalendar>(`/routers/default/index/routes/${encodeURIComponent(routeId)}/calendar`, signal);
}
