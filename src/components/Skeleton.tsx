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

/** A ticket card while the tickets load (1b): name, network, validity and its bar. */
export function SkeletonTicket({ label }: { label: string }) {
  return (
    <div className="skeleton-card skeleton-ticket" role="status">
      <span className="sr-only">{label}</span>
      <span className="skeleton-text" aria-hidden="true">
        <span className="skeleton skeleton-big" style={{ width: "55%" }} />
        <span className="skeleton skeleton-small" style={{ width: "30%" }} />
      </span>
      <span className="skeleton-line" aria-hidden="true">
        <span className="skeleton skeleton-small" style={{ width: "25%" }} />
        <span className="skeleton skeleton-small" style={{ width: "32%" }} />
      </span>
      <span className="skeleton skeleton-bar" aria-hidden="true" />
    </div>
  );
}

/** A list group's rows while a Compte page loads (1c). */
export function SkeletonGroup({ label, count = 3 }: { label: string; count?: number }) {
  return (
    <div className="skeleton-group">
      <SkeletonRows kind="rows" count={count} label={label} />
    </div>
  );
}
