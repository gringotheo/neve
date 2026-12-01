import { useId, useMemo } from "react";
import { createSearchParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRoutes, useShapeRules, useStops, useStopsRoutes } from "../hooks/useNetwork";
import { StopLineBadges } from "./StopLineBadges";
import { LineBadge } from "./LineBadge";
import { ChevronIcon, PinIcon } from "./Icons";
import { badgeText } from "../lib/lineBadge";
import { shapeFor } from "../lib/lineGroups";
import { lineHref, OPEN_FULL } from "../lib/lineLinks";
import { highlight, searchLines, searchStops, type Range } from "../lib/search";

/** Text with the matched letters in bold. */
function Marked({ text, ranges }: { text: string; ranges: Range[] }) {
  return (
    <>
      {highlight(text, ranges).map((part, i) =>
        part.bold ? (
          <mark key={i} className="match">
            {part.text}
          </mark>
        ) : (
          part.text
        )
      )}
    </>
  );
}

/** Results while typing: stops first, then lines. */
export function SearchResults({ query }: { query: string }) {
  const { t } = useTranslation();
  const stops = useStops();
  const routes = useRoutes();
  const rules = useShapeRules();
  const stopsId = useId();
  const linesId = useId();

  const stopHits = useMemo(() => (stops.data ? searchStops(stops.data, query) : []), [stops.data, query]);
  // Each stop's lines (one cached request per stop, like "À proximité").
  const stopRoutes = useStopsRoutes(useMemo(() => stopHits.map((h) => h.stop.code), [stopHits]));
  const lineHits = useMemo(() => (routes.data ? searchLines(routes.data, query) : []), [routes.data, query]);
  const total = stopHits.length + lineHits.length;
  const loading = stops.isLoading || routes.isLoading;

  return (
    <div className="search-results">
      <p className="sr-only" role="status">
        {loading ? t("search.loading") : total ? t("search.count", { n: total }) : t("search.none", { q: query.trim() })}
      </p>

      {!loading && total === 0 && (
        <div className="search-empty" aria-hidden="true">
          <p>{t("search.none", { q: query.trim() })}</p>
          <p className="muted">{t("search.noneHint")}</p>
        </div>
      )}

      {stopHits.length > 0 && (
        <section aria-labelledby={stopsId}>
          <h2 id={stopsId} className="section-title">
            {t("search.stops")}
          </h2>
          <ul className="result-list">
            {stopHits.map(({ stop, ranges }) => (
              <li key={stop.code}>
                <Link className="result" to={{ pathname: "/", search: `?${createSearchParams({ arret: stop.code })}` }}>
                  <span className="result-icon">
                    <PinIcon size={18} />
                  </span>
                  <span className="result-text">
                    <span className="result-name">
                      <Marked text={stop.name} ranges={ranges} />
                    </span>
                    {stop.city && (
                      <span className="result-city">
                        <span className="sr-only">, </span>
                        {stop.city}
                      </span>
                    )}
                    <StopLineBadges routes={stopRoutes.get(stop.code)} />
                  </span>
                  <span className="result-chevron">
                    <ChevronIcon size={16} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {lineHits.length > 0 && (
        <section aria-labelledby={linesId}>
          <h2 id={linesId} className="section-title">
            {t("search.lines")}
          </h2>
          <ul className="result-list">
            {lineHits.map(({ route, ranges }) => (
              <li key={route.id}>
                <Link className="result" to={lineHref(route.id, null)} state={OPEN_FULL}>
                  <LineBadge
                    name={badgeText(route.shortName, route.id.split(":")[0], route.type, route.mode)}
                    color={route.color || "888888"}
                    textColor={route.textColor || "FFFFFF"}
                    shape={shapeFor(route, rules.data)}
                    size={34}
                  />
                  <span className="result-text result-line">
                    {/* " / " and " ↔ " have the same length, so the bold ranges still fit. */}
                    <Marked text={route.longName.replace(/ \/ /g, " ↔ ")} ranges={ranges} />
                  </span>
                  <span className="result-chevron">
                    <ChevronIcon size={16} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
