import { useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShapeRules } from "../hooks/useNetwork";
import type { Disruption } from "../lib/disruptions";
import type { Route } from "../api/types";
import { badgeText } from "../lib/lineBadge";
import { shapeFor } from "../lib/lineGroups";
import { LineBadge } from "./LineBadge";
import { ChevronIcon } from "./Icons";
import { SheetRaise } from "./sheetRaise";

/** The ⚠ triangle, decorative (the section heading says "Perturbations"). */
export function WarnIcon({ size = 18 }: { size?: number }) {
  return (
    <svg className="warn-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 2 1 21h22z" />
      <path d="M12 9v5M12 17h.01" className="warn-icon-bang" />
    </svg>
  );
}

const SHOWN = 2;

/** One banner: open, it raises a bottom sheet until its whole message shows. */
function AlertBanner({ alert: a, route: r, rules }: { alert: Disruption; route?: Route; rules: Parameters<typeof shapeFor>[1] }) {
  const raise = useContext(SheetRaise);
  const release = useRef<((closed?: boolean) => void) | null>(null);
  // An open banner can leave the page (‹, another line, "fewer"): that closes it too.
  useEffect(() => () => release.current?.(), []);
  return (
    <details
      className="alert"
      onToggle={(e) => {
        release.current?.(!e.currentTarget.open);
        release.current = e.currentTarget.open ? (raise?.(e.currentTarget) ?? null) : null;
      }}
    >
      <summary>
        <WarnIcon />
        {r && (
          <LineBadge
            name={badgeText(r.shortName, r.id.split(":")[0], r.type, r.mode)}
            color={r.color || "888888"}
            textColor={r.textColor || "FFFFFF"}
            shape={shapeFor(r, rules)}
            size={20}
          />
        )}
        <span className="alert-title">{a.title}</span>
        <span className="alert-chevron">
          <ChevronIcon size={16} />
        </span>
      </summary>
      <div className="alert-body">
        {a.when && <p className="alert-when">{a.when}</p>}
        <p>{a.body}</p>
      </div>
    </details>
  );
}

/** Compact disruption lines (badge + title, opens M's message); 2 shown, the rest behind "+ N". */
export function AlertList({ alerts: all, routes }: { alerts: Disruption[]; routes: Route[] }) {
  const { t } = useTranslation();
  const rules = useShapeRules();
  const [more, setMore] = useState(false);
  if (!all.length) return null;
  const alerts = more ? all : all.slice(0, SHOWN);
  const hidden = all.length - SHOWN;
  return (
    <section className="stop-alerts" aria-label={t("alerts.title")}>
      <ul>
        {alerts.map((a) => (
          <li key={a.code}>
            <AlertBanner alert={a} route={routes.find((x) => a.routeIds.includes(x.id))} rules={rules.data} />
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="text-button alerts-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {more ? t("alerts.less") : t("alerts.more", { count: hidden })}
        </button>
      )}
    </section>
  );
}
