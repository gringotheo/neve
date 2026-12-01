import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useShapeRules } from "../hooks/useNetwork";
import { LineBadge } from "./LineBadge";
import { badgeText } from "../lib/lineBadge";
import { compareRoutes, shapeFor } from "../lib/lineGroups";
import type { Route } from "../api/types";

const SHOWN = 7;

/**
 * A stop's lines as small logos, under its name in search results and in the map's "which stop?"
 *: M lists some places twice, one stop per network ("Verdun – Préfecture"
 * with trams A, B; "Verdun - Préfecture" with C9); the lines tell them apart. An empty row of the same height while they load (no
 * jump); "+3" past seven.
 */
export function StopLineBadges({ routes }: { routes: Route[] | undefined }) {
  const { t } = useTranslation();
  const rules = useShapeRules();
  const sorted = useMemo(
    () => (routes ? [...new Map(routes.map((r) => [r.id, r])).values()].sort(compareRoutes) : []),
    [routes]
  );
  // Loading: the row's height is kept, empty, so results don't jump down when the logos arrive
  //. Loaded with no line: nothing.
  if (!routes) return <span className="stop-line-badges" data-loading="" aria-hidden="true" />;
  if (!sorted.length) return null;
  const names = sorted.map((r) => badgeText(r.shortName, r.id.split(":")[0], r.type, r.mode));
  const more = sorted.length - SHOWN;
  return (
    <span className="stop-line-badges">
      <span className="sr-only">{t("search.linesAt", { lines: names.join(", ") })}</span>
      {sorted.slice(0, SHOWN).map((r, i) => (
        <span key={r.id} aria-hidden="true">
          <LineBadge name={names[i]} color={r.color || "888888"} textColor={r.textColor || "FFFFFF"} shape={shapeFor(r, rules.data)} size={20} />
        </span>
      ))}
      {more > 0 && (
        <span className="stop-line-more" aria-hidden="true">
          +{more}
        </span>
      )}
    </span>
  );
}
