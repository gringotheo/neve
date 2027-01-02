import type { Cluster, Route } from "../api/types";
import { badgeText, lineBadgeGeometry } from "./lineBadge";
import { shapeFor, type ShapeRules } from "./lineGroups";
import { nativeApp } from "./nativeApp";

/** Fired on `window` by the app when the widget is tapped while the page is already open. */
export const WIDGET_EVENT = "neve:widget";

/** A line badge, ready to draw: width, corner radius and font size are shares of its height. */
export interface WidgetRoute {
  name: string;
  color: string;
  text: string;
  w: number;
  r: number;
  f: number;
}

/**
 * What the Home Screen widget can't work out by itself: the favourite stops and how each line's
 * badge looks. Sent from here so the app never repeats the badge rules.
 */
export interface WidgetSnapshot {
  v: 1;
  stops: { id: string; name: string }[];
  routes: Record<string, WidgetRoute>;
}

const HEIGHT = 40;
const ratio = (n: number) => Math.round((n / HEIGHT) * 1000) / 1000;

export function buildSnapshot(
  favourites: string[],
  stops: Pick<Cluster, "code" | "name">[],
  routes: Route[],
  rules: ShapeRules
): WidgetSnapshot {
  const names = new Map(stops.map((s) => [s.code, s.name]));
  return {
    v: 1,
    // A favourite M no longer lists has no name and no departures: left out.
    stops: favourites.flatMap((id) => {
      const name = names.get(id);
      return name === undefined ? [] : [{ id, name }];
    }),
    routes: Object.fromEntries(
      routes.map((route) => {
        const name = badgeText(route.shortName, route.id.split(":")[0], route.type, route.mode);
        const g = lineBadgeGeometry(name, shapeFor(route, rules), HEIGHT);
        const badge: WidgetRoute = {
          name,
          color: route.color || "888888",
          text: route.textColor || "FFFFFF",
          w: ratio(g.width),
          r: ratio(g.radius),
          f: ratio(g.fontSize),
        };
        return [route.id, badge];
      })
    ),
  };
}

/** Rejects on an app too old to have the widget. */
export async function saveSnapshot(data: string): Promise<void> {
  await nativeApp()?.nativePromise?.("NeveWidget", "save", { data });
}

/** The stop of a tapped widget, given once by the app; `null` when there is none. */
export async function takeStop(favourites: string[]): Promise<string | null> {
  try {
    const answer = await nativeApp()?.nativePromise?.("NeveWidget", "takeStop", {});
    const stop = (answer as { stop?: unknown } | null | undefined)?.stop;
    if (typeof stop !== "string") return null;
    // It ends up in the address: only a stop code gets through.
    return favourites.includes(stop) || /^[A-Za-z]+:[A-Za-z0-9_-]+$/.test(stop) ? stop : null;
  } catch {
    return null;
  }
}
