import { createSearchParams } from "react-router-dom";
import type { Route } from "../api/types";
import { badgeText } from "./lineBadge";

/** The line screen, opened from a stop on the direction of one of its rows. */
export function lineHref(routeId: string, stopCode: string | null, towards?: string) {
  const q: Record<string, string> = { ligne: routeId };
  if (stopCode) q.arret = stopCode;
  if (towards) q.vers = towards;
  return { pathname: "/", search: `?${createSearchParams(q)}` };
}

/**
 * Navigation state: open the line with the sheet full. From the Horaires tab
 * or a search you came for the times; from a stop row the sheet keeps its height.
 */
export const OPEN_FULL = { full: true } as const;

/** The kind of line, shown as the title next to its logo (the logo already
 * says "A" or "C3"). Keys under `line.kind` in the translations. */
export function lineKind(route: Pick<Route, "type"> & Partial<Pick<Route, "mode">>): string {
  switch (route.type) {
    case "TRAM":
      return "tram";
    case "CHRONO":
    case "CHRONO_PERI":
      return "chrono";
    case "PROXIMO":
      return "proximo";
    case "FLEXO":
      return "flexo";
    case "NAVETTE":
      return "navette";
    case "C38_STRUCT":
    case "C38_AUTRE":
    case "TRA":
      return "car";
    case "SNC":
      return route.mode === "BUS" ? "car" : "ter"; // SNCF coaches (E01…) are coaches, not trains
    case "BUL":
      return "cable";
    case "SCOL":
      return "scolaire";
    default:
      return "ligne";
  }
}

/** The line's badge text ("A", "C3", "TER"…), for screen readers next to the visible kind. */
export function lineName(route: Route): string {
  return badgeText(route.shortName, route.id.split(":")[0], route.type, route.mode);
}

/** "Tram B", "Chrono C1", but "TER" once: the kind and the logo can say the same thing (SNCF). */
export function kindAndName(kind: string, name: string): string {
  return kind.toLowerCase() === name.toLowerCase() ? name : `${kind} ${name}`;
}

