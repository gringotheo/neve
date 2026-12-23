import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Route } from "../api/types";
import { useRoutes, useShapeRules } from "../hooks/useNetwork";
import { badgeText } from "../lib/lineBadge";
import { compareRoutes, groupOf, MAP_GROUPS, shapeFor, type MapGroup } from "../lib/lineGroups";
import { useMapPrefs } from "../store/mapPrefs";
import { LayersIcon } from "./Icons";
import { LineBadge } from "./LineBadge";
import { ListGroup, ListRow } from "./ListGroup";
import { ModalSheet } from "./ModalSheet";
import { Switch } from "./Switch";
import { PoiTile } from "./PoiTile";
import { POI_LAYERS } from "../lib/poi";

/** A few well-known lines per group, shown as overlapping mini badges (as on the canvas). */
const SAMPLE_LINES: Record<MapGroup, string[]> = {
  tram: ["SEM:A", "SEM:B"],
  chrono: ["SEM:C1", "SE2:C11"],
  bus: ["SEM:16", "SEM:41"],
  coach: ["C38:T40"],
  cable: ["BUL:BUL"],
};

/** Map button + sheet "Sur la carte": one switch per line group, then one per service layer. */
export function LayersSheet() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { visible, toggle, pois, togglePoi, traffic, toggleTraffic } = useMapPrefs();
  const linesHeading = useId();
  const servicesHeading = useId();
  const routeHeading = useId();
  const routes = useRoutes();
  const rules = useShapeRules();

  const byId = useMemo(() => new Map((routes.data ?? []).map((r) => [r.id, r])), [routes.data]);

  // Subtitles built from the data where it's a list of names ("A, B, C, D, E", "C1 à C14").
  const subtitles = useMemo(() => {
    const names = (g: MapGroup) =>
      (routes.data ?? [])
        .filter((r) => groupOf(r) === g)
        .sort(compareRoutes)
        .map((r) => r.shortName);
    const trams = names("tram");
    const chronos = names("chrono");
    return {
      tram: trams.join(", "),
      chrono: chronos.length > 1 ? t("layers.range", { first: chronos[0], last: chronos[chronos.length - 1] }) : chronos[0],
      bus: t("layers.busNote"),
      coach: t("layers.coachNote"),
      cable: t("layers.cableNote"),
    } satisfies Record<MapGroup, string | undefined>;
  }, [routes.data, t]);

  const badges = (g: MapGroup) => {
    const lines = SAMPLE_LINES[g].map((id) => byId.get(id)).filter((r): r is Route => !!r);
    return (
      <span className="badge-stack">
        {lines.map((r) => (
          <LineBadge
            key={r.id}
            name={badgeText(r.shortName, r.id.split(":")[0], r.type, r.mode)}
            color={r.color || "888888"}
            textColor={r.textColor || "FFFFFF"}
            shape={shapeFor(r, rules.data)}
            size={26}
          />
        ))}
      </span>
    );
  };

  return (
    <>
      <button
        type="button"
        className="map-button"
        aria-label={t("layers.button")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <LayersIcon size={20} />
      </button>
      <ModalSheet open={open} onClose={() => setOpen(false)} title={t("layers.title")} closeLabel={t("layers.close")}>
        <h3 className="section-title" id={linesHeading}>
          {t("layers.linesGroup")}
        </h3>
        <ListGroup labelledBy={linesHeading}>
          {MAP_GROUPS.map(({ group, labelKey }) => (
            <ListRow
              key={group}
              leading={badges(group)}
              title={t(labelKey)}
              subtitle={subtitles[group]}
              trailing={({ titleId, subtitleId }) => (
                <Switch
                  checked={visible[group]}
                  onChange={() => toggle(group)}
                  labelledBy={titleId}
                  describedBy={subtitleId}
                />
              )}
            />
          ))}
        </ListGroup>
        <h3 className="section-title" id={servicesHeading}>
          {t("layers.servicesGroup")}
        </h3>
        <ListGroup labelledBy={servicesHeading}>
          {POI_LAYERS.filter((l) => l.group === "services").map(({ kind }) => (
            <ListRow
              key={kind}
              leading={<PoiTile kind={kind} size={30} />}
              title={t(`layers.poi.${kind}`)}
              trailing={({ titleId }) => <Switch checked={pois[kind]} onChange={() => togglePoi(kind)} labelledBy={titleId} />}
            />
          ))}
        </ListGroup>
        {/* Road traffic (lines) and webcams. */}
        <h3 className="section-title" id={routeHeading}>
          {t("layers.routeGroup")}
        </h3>
        <ListGroup labelledBy={routeHeading}>
          <ListRow
            leading={<PoiTile kind="traffic" size={30} />}
            title={t("layers.traffic")}
            trailing={({ titleId }) => <Switch checked={traffic} onChange={toggleTraffic} labelledBy={titleId} />}
          />
          {POI_LAYERS.filter((l) => l.group === "route").map(({ kind }) => (
            <ListRow
              key={kind}
              leading={<PoiTile kind={kind} size={30} />}
              title={t(`layers.poi.${kind}`)}
              trailing={({ titleId }) => <Switch checked={pois[kind]} onChange={() => togglePoi(kind)} labelledBy={titleId} />}
            />
          ))}
        </ListGroup>
      </ModalSheet>
    </>
  );
}
