import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTrip } from "../store/trip";
import { MapIcon, RouteIcon, ClockIcon, PersonIcon } from "./Icons";

export const TABS = [
  { to: "/", key: "tabs.map", Icon: MapIcon, end: true },
  { to: "/itineraire", key: "tabs.route", Icon: RouteIcon, end: false },
  { to: "/horaires", key: "tabs.schedule", Icon: ClockIcon, end: false },
  { to: "/titres", key: "tabs.tickets", Icon: PersonIcon, end: false },
] as const;

/** Bottom navigation. NavLink sets aria-current="page" on the active tab. */
export function TabBar() {
  const { t } = useTranslation();
  // Itinéraire reopens where it was left (a followed trip, an open trip, the list).
  const routeSearch = useTrip((s) => s.lastSearch);
  return (
    <nav className="tabbar" aria-label={t("tabs.label")}>
      {TABS.map(({ to, key, Icon, end }) => (
        <NavLink key={to} to={to === "/itineraire" ? { pathname: to, search: routeSearch } : to} end={end} className="tab">
          <span className="tab-pill">
            <Icon />
          </span>
          <span className="tab-label">{t(key)}</span>
        </NavLink>
      ))}
    </nav>
  );
}
