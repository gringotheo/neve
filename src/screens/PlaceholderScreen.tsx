import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePageSetup } from "../hooks/usePageSetup";

interface Props {
  /** Screen title (h1). */
  title: string;
  /** What the screen will offer, as a short promise (h2). */
  heading: string;
  body: string;
  /** Decorative picture above the heading. */
  illustration: ReactNode;
  /** Main action. Without `onAction` it is shown disabled with "Disponible bientôt". */
  action?: string;
  onAction?: () => void;
  /** Small print under the card. */
  note?: string;
}

/**
 * A screen that isn't built yet, shown as a proper empty state (canvas
 * "PolishTickets"): what it will do, and a plain "Disponible bientôt".
 */
export function PlaceholderScreen({ title, heading, body, illustration, action, onAction, note }: Props) {
  const { t } = useTranslation();
  usePageSetup(title);
  const soonId = useId();
  return (
    <div className="screen">
      <header className="screen-header">
        <h1 tabIndex={-1}>{title}</h1>
      </header>
      <section className="empty-card">
        <div className="empty-illustration" aria-hidden="true">
          {illustration}
        </div>
        <h2>{heading}</h2>
        <p>{body}</p>
        {action && onAction && (
          <button type="button" className="primary-button" onClick={onAction}>
            {action}
          </button>
        )}
        {action && !onAction && (
          <>
            <button type="button" className="primary-button" disabled aria-describedby={soonId}>
              {action}
            </button>
            <p id={soonId} className="empty-soon">
              {t("common.soon")}
            </p>
          </>
        )}
        {note && <p className="empty-note-small">{note}</p>}
      </section>
    </div>
  );
}

/** Two stacked cards, the front one with three tram-coloured dots. */
export function TicketIllustration() {
  return (
    <span className="ticket-illus">
      <span className="ticket-back" />
      <span className="ticket-front">
        <span className="ticket-dots">
          <span />
          <span />
          <span />
        </span>
        <span className="ticket-bar" />
      </span>
    </span>
  );
}
