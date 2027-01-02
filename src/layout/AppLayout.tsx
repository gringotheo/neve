import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { TabBar } from "../components/TabBar";
import { useApplySettings } from "../hooks/useApplySettings";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { useForgetAccount } from "../hooks/useSession";
import { useCheckWhenOffline } from "../hooks/useRetryWhenBack";
import { useWidgetBridge } from "../hooks/useWidgetBridge";
import { MapStage } from "../screens/MapScreen";
import { isMapPath } from "../lib/mapPaths";

/**
 * App frame. Phone: skip link, the current screen, and the bottom tab bar.
 * Computer: the map fills the window (behind every tab) and a panel on the
 * left holds the tabs and the current screen.
 */
export function AppLayout() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const previous = useRef<string | null>(null);
  const desktop = useIsDesktop();
  useApplySettings();
  useWidgetBridge();
  useCheckWhenOffline();
  useForgetAccount();
  const onMap = isMapPath(pathname);
  // The wide layout always shows the map. Once made, it stays made.
  const [mapUsed, setMapUsed] = useState(onMap || desktop);
  if ((onMap || desktop) && !mapUsed) setMapUsed(true);

  // Turning a phone swaps layouts. The map and the page must not be made again, so there is one
  // tree, and the map lives in a box of its own that is moved (not remade) to its place: Tab
  // reaches the page's panel before the map on the wide layout, the map before the page on a phone.
  const app = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  const [mapHost] = useState(() => {
    const el = document.createElement("div");
    el.style.display = "contents";
    return el;
  });
  useLayoutEffect(() => {
    // A moved node loses the focus.
    const focused = mapHost.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    if (desktop) {
      app.current?.appendChild(mapHost);
      // What the phone's sheet wrote on the frame means nothing to the panel.
      frame.current?.style.removeProperty("--sheet-visible");
      for (const name of ["data-sheet-dragging", "data-sheet-high", "data-sheet-size"]) frame.current?.removeAttribute(name);
    } else frame.current?.insertBefore(mapHost, page.current);
    focused?.focus({ preventScroll: true });
  }, [desktop, mapHost]);

  // After a navigation (not on first load), move focus to the new screen's
  // heading so screen-reader users hear where they landed.
  useEffect(() => {
    if (previous.current !== null && previous.current !== pathname) {
      document.querySelector<HTMLElement>("#main h1")?.focus();
    }
    previous.current = pathname;
  }, [pathname]);

  // Phone: skip link, the map (made the first time a map screen opens, then kept, hidden, behind
  // the other tabs), the screen over it, the tab bar. Wide: the panel (tabs, screen), then the map.
  return (
    <div ref={app} className={desktop ? "app app-desktop" : "app"}>
      <a className="skip-link" href="#main">
        {t("app.skipToContent")}
      </a>
      <div
        ref={frame}
        className={desktop ? "desktop-panel" : "phone-stage"}
        data-sheet-host={desktop ? undefined : ""}
        data-map={(!desktop && onMap) || undefined}
      >
        {desktop && <TabBar />}
        <main ref={page} id="main" className="app-main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      {!desktop && <TabBar />}
      {mapUsed &&
        createPortal(
          <div
            className={desktop ? "desktop-map" : "phone-map"}
            data-off={(!desktop && !onMap) || undefined}
            inert={!desktop && !onMap}
          >
            <MapStage />
          </div>,
          mapHost
        )}
    </div>
  );
}
