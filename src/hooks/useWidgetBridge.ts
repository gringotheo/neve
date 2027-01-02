import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createSearchParams, useLocation, useNavigate } from "react-router-dom";
import { nativeApp } from "../lib/nativeApp";
import { buildSnapshot, saveSnapshot, takeStop, WIDGET_EVENT } from "../lib/widgetBridge";
import { useFavorites } from "../store/favorites";
import { useRoutes, useShapeRules, useStops } from "./useNetwork";

/**
 * The iPhone app's Home Screen widget: keeps it told about the favourite stops, and opens the
 * stop it was tapped on. Does nothing in a browser.
 */
export function useWidgetBridge(): void {
  const [inApp] = useState(() => !!nativeApp());
  const favourites = useFavorites((s) => s.stops);
  // The same queries as the home screen and its map, so nothing is asked twice.
  const routes = useRoutes(inApp).data;
  const rules = useShapeRules(inApp).data;
  const stops = useStops(inApp && favourites.length > 0).data;
  const sent = useRef<string | null>(null);

  useEffect(() => {
    if (!inApp || !routes || !rules || (favourites.length > 0 && !stops)) return;
    const data = JSON.stringify(buildSnapshot(favourites, stops ?? [], routes, rules));
    if (data === sent.current) return;
    sent.current = data;
    // Silent on an older app; tried again at the next change.
    saveSnapshot(data).catch(() => {
      sent.current = null;
    });
  }, [inApp, favourites, stops, routes, rules]);

  const navigate = useNavigate();
  const location = useLocation();
  // Read when the app answers, without listening again at each page change.
  const latest = useRef({ navigate, location });
  useLayoutEffect(() => {
    latest.current = { navigate, location };
  }, [navigate, location]);
  const mounted = useRef(false);

  useEffect(() => {
    if (!inApp) return;
    mounted.current = true;
    const open = async () => {
      const stop = await takeStop(useFavorites.getState().stops);
      // The app gives a stop only once: dropped only if the page is gone for good, not when
      // React runs the effect a second time.
      if (!stop || !mounted.current) return;
      const { navigate, location } = latest.current;
      const query = new URLSearchParams(location.search);
      // The same history rule as a stop picked on the map: one stop replaces another.
      const replace = location.pathname === "/" && query.has("arret") && !query.has("ligne");
      navigate({ pathname: "/", search: `?${createSearchParams({ arret: stop })}` }, { replace, state: { fromMap: true } });
    };
    const onTap = () => void open();
    onTap();
    window.addEventListener(WIDGET_EVENT, onTap);
    return () => {
      mounted.current = false;
      window.removeEventListener(WIDGET_EVENT, onTap);
    };
  }, [inApp]);
}
