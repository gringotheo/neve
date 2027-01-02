import { useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { TabBar } from "../components/TabBar";
import { useApplySettings } from "../hooks/useApplySettings";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { useForgetAccount } from "../hooks/useSession";
import { useCheckWhenOffline } from "../hooks/useRetryWhenBack";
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
  useCheckWhenOffline();
  useForgetAccount();
  const onMap = isMapPath(pathname);
  const [mapUsed, setMapUsed] = useState(onMap);
  if (onMap && !mapUsed) setMapUsed(true);

  // After a navigation (not on first load), move focus to the new screen's
  // heading so screen-reader users hear where they landed.
  useEffect(() => {
    if (previous.current !== null && previous.current !== pathname) {
      document.querySelector<HTMLElement>("#main h1")?.focus();
    }
    previous.current = pathname;
  }, [pathname]);

  const skipLink = (
    <a className="skip-link" href="#main">
      {t("app.skipToContent")}
    </a>
  );
  const main = (
    <main id="main" className="app-main" tabIndex={-1}>
      <Outlet />
    </main>
  );

  if (desktop) {
    // The panel comes first in the page so Tab reaches it before the map.
    return (
      <div className="app app-desktop">
        {skipLink}
        <div className="desktop-panel">
          <TabBar />
          {main}
        </div>
        <div className="desktop-map">
          <MapStage />
        </div>
      </div>
    );
  }
  // Phone: the map is created the first time a map screen opens, then kept alive behind the
  // other tabs (hidden, not removed) so coming back shows it at once, already drawn
  // . The map screens draw only their sheet over it.
  return (
    <div className="app">
      {skipLink}
      <div className="phone-stage" data-sheet-host="" data-map={onMap || undefined}>
        {mapUsed && (
          <div className="phone-map" data-off={!onMap || undefined} inert={!onMap}>
            <MapStage />
          </div>
        )}
        {main}
      </div>
      <TabBar />
    </div>
  );
}
