/**
 * Grey placeholder rows shaped like what is coming, while a page's first answer loads (stop departures, a line and its fiche, Compte). Screen readers still hear the
 * loading text. Only for a first load: a refresh keeps the old content (motion rule 1).
 */
type Kind = "departures" | "rail" | "table" | "rows";

// Varied widths so the rows read as text, not as a grid of equal bars.
const WIDTHS = ["62%", "48%", "70%", "55%", "40%", "66%"];

export function SkeletonRows({ kind, count, label }: { kind: Kind; count: number; label: string }) {
  return (
    <div className={`skeleton-rows skeleton-${kind}`} role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-row" aria-hidden="true">
          {(kind === "departures" || kind === "rail") && <span className="skeleton skeleton-lead" />}
          <span className="skeleton-text">
            <span className="skeleton" style={{ width: WIDTHS[i % WIDTHS.length] }} />
            {(kind === "departures" || kind === "rows") && <span className="skeleton skeleton-small" style={{ width: "28%" }} />}
          </span>
          {kind === "table" ? (
            <>
              <span className="skeleton skeleton-time" />
              <span className="skeleton skeleton-time" />
              <span className="skeleton skeleton-time" />
            </>
          ) : kind === "rows" ? null : (
            <span className="skeleton skeleton-time" />
          )}
        </div>
      ))}
    </div>
  );
}

/** One short grey line in place of a list row's subtitle (Compte rows). */
export function SkeletonText({ label }: { label: string }) {
  return (
    <>
      <span className="skeleton skeleton-small skeleton-inline" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </>
  );
}

/** Trip cards while M's planner answers (1a): times, line logos, duration. */
export function SkeletonTrips({ label }: { label: string }) {
  return (
    <div className="skeleton-trips" role="status">
      <span className="sr-only">{label}</span>
      {["48%", "40%", "52%"].map((w) => (
        <div key={w} className="skeleton-card skeleton-trip" aria-hidden="true">
          <span className="skeleton-line">
            <span className="skeleton skeleton-big" style={{ width: w }} />
            <span className="skeleton skeleton-time" />
          </span>
          <span className="skeleton-line skeleton-badges">
            <span className="skeleton skeleton-badge" />
            <span className="skeleton skeleton-badge" />
            <span className="skeleton skeleton-small" style={{ width: "30%" }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * A ticket card while the tickets load: the most common one, an active pass that has been
 * validated (title and network, validity with its bar, last validation, the two buttons). It is
 * built from the real card's own classes, so heights come from the same CSS and follow font size
 * and language, and the card doesn't change height when that ticket arrives. Another shape (never
 * validated, expired, a carnet) is a little taller or shorter; the page below moves, nothing above.
 */
export function SkeletonTicket({ label }: { label: string }) {
  return (
    <div className="skeleton-card skeleton-ticket" role="status">
      <span className="sr-only">{label}</span>
      <div className="ticket-head" aria-hidden="true">
        <div className="ticket-title">
          <h3><SkeletonWord width="55%" /></h3>
          <p className="ticket-sub"><SkeletonWord width="30%" /></p>
        </div>
      </div>
      <div className="ticket-validity" aria-hidden="true">
        <div className="ticket-row">
          <span><SkeletonWord width="5em" /></span>
          <span><SkeletonWord width="7em" /></span>
        </div>
        <div className="ticket-progress" />
      </div>
      <div className="ticket-last" aria-hidden="true">
        <span className="skeleton skeleton-ticket-badge" />
        <span>
          <span className="ticket-row-label"><SkeletonWord width="7em" /></span>
          <br />
          <strong><SkeletonWord width="9em" /></strong>
        </span>
      </div>
      <div className="ticket-actions-wrap" aria-hidden="true">
        <div className="ticket-actions">
          <span className="primary-button skeleton-action" />
          <span className="primary-button skeleton-action" />
        </div>
      </div>
    </div>
  );
}

/** A grey bar inside a line of real text: the line keeps the text's height. */
function SkeletonWord({ width }: { width: string }) {
  return <span className="skeleton skeleton-word" style={{ width }} />;
}

/** A list group's rows while a Compte page loads (1c). */
export function SkeletonGroup({ label, count = 3 }: { label: string; count?: number }) {
  return (
    <div className="skeleton-group">
      <SkeletonRows kind="rows" count={count} label={label} />
    </div>
  );
}
