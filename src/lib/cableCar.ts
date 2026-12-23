import type { Cluster } from "../api/types";

/** The Bastille cable car, the one line of its kind in M's data. */
export const CABLE_CAR_ROUTE = "BUL:BUL";

/** True for the cable car's line id and for its stations' codes ("BUL:BASTILLE"). */
export const isCableCar = (code: string) => code.startsWith("BUL:");

/** The cable car's stations, as M lists them in its stops. */
export function cableStations(stops: Cluster[] | undefined): Cluster[] {
  return (stops ?? []).filter((s) => isCableCar(s.code) && s.visible !== false && Number.isFinite(s.lat) && Number.isFinite(s.lon));
}
