import { useTranslation } from "react-i18next";
import { LineBadge } from "./LineBadge";
import { useRoutes, useShapeRules } from "../hooks/useNetwork";
import { badgeText } from "../lib/lineBadge";
import { shapeFor } from "../lib/lineGroups";
import type { TicketSummary } from "../lib/tickets";

/** The official logo of the line a ticket was last validated on, when M's data says which. */
export function TicketLineBadge({ gtfsId, size = 24 }: { gtfsId: string | null; size?: number }) {
  const { t } = useTranslation();
  const routes = useRoutes();
  const rules = useShapeRules();
  const route = gtfsId ? routes.data?.find((r) => r.gtfsId === gtfsId) : undefined;
  if (!route) return null;
  const name = badgeText(route.shortName, route.id.split(":")[0], route.type, route.mode);
  return (
    <span role="img" aria-label={t("line.label", { name })} className="ticket-line-badge">
      <span aria-hidden="true">
        <LineBadge
          name={name}
          color={route.color || "888888"}
          textColor={route.textColor || "FFFFFF"}
          shape={shapeFor(route, rules.data)}
          size={size}
        />
      </span>
    </span>
  );
}

/** "Valable", "Trajet en cours"… as a soft chip. */
export function TicketStatus({ summary }: { summary: TicketSummary }) {
  const { t } = useTranslation();
  return (
    <span className="chip ticket-status" data-status={summary.status}>
      {t(`tickets.status.${summary.status}`)}
    </span>
  );
}

/** Minutes as the app writes them everywhere: "52′" (the hidden " min" is what is read). */
export function Minutes({ value }: { value: number }) {
  const { t } = useTranslation();
  return (
    <span className="wait-min">
      {value}
      <span className="sr-only"> {t("tickets.min")}</span>
    </span>
  );
}
