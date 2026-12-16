import { createContext, useContext, useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useFirstShow } from "../hooks/useFirstShow";

// Inside a radio group the <ul>/<li> list roles are dropped (a radiogroup can't be a list).
const InRadioGroup = createContext(false);

interface GroupProps {
  children: ReactNode;
  label?: string;
  /** id of a visible heading that names the group. */
  labelledBy?: string;
  /** "radiogroup" when the rows are role="radio" buttons (e.g. a language list with ✓). */
  role?: "radiogroup";
}

/**
 * Inset grouped list: a white card of rows with hairline dividers. Its rows cascade in only the
 * first time this group shows on this page, like the other lists; back to it, they are just there.
 */
export function ListGroup({ children, label, labelledBy, role }: GroupProps) {
  // Keyed by page and visible label: a `labelledBy` id is new after each navigation (React's useId).
  const page = typeof window === "undefined" ? "" : window.location.pathname;
  const cascade = useFirstShow(`list-group:${page}:${label ?? ""}`);
  return (
    <InRadioGroup.Provider value={role === "radiogroup"}>
      <ul
        className="list-group"
        data-cascade={cascade || undefined}
        role={role}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
      >
        {children}
      </ul>
    </InRadioGroup.Provider>
  );
}

interface RowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Shown before the text (icons, mini line badges). Decorative. */
  leading?: ReactNode;
  /**
   * Shown at the end: a value, a ✓, a chevron, or a control. A function gets
   * the ids of the title and subtitle, so a control (e.g. a Switch) can be
   * named and described by them.
   */
  trailing?: ReactNode | ((ids: { titleId: string; subtitleId?: string }) => ReactNode);
  /** Makes the whole row a link. */
  to?: string;
  /** Makes the whole row a link to another site (new tab); its label says so (`hrefLabel`). */
  href?: string;
  hrefLabel?: string;
  /** Makes the whole row a button. */
  onClick?: () => void;
  /** Extra attributes for a button row (e.g. role="radio"). */
  buttonProps?: { role?: string; "aria-checked"?: boolean; "aria-label"?: string; lang?: string };
}

/** One 52 px row of a ListGroup. */
export function ListRow({ title, subtitle, leading, trailing, to, href, hrefLabel, onClick, buttonProps }: RowProps) {
  const itemRole = useContext(InRadioGroup) ? "none" : undefined;
  const titleId = useId();
  const subtitleId = useId();
  const ids = { titleId, subtitleId: subtitle ? subtitleId : undefined };
  const content = (
    <>
      {leading && (
        <span className="list-row-leading" aria-hidden="true">
          {leading}
        </span>
      )}
      <span className="list-row-text">
        <span id={titleId} className="list-row-title">
          {title}
        </span>
        {subtitle && (
          <span id={subtitleId} className="list-row-subtitle">
            {subtitle}
          </span>
        )}
      </span>
      {trailing !== undefined && (
        <span className="list-row-trailing">{typeof trailing === "function" ? trailing(ids) : trailing}</span>
      )}
    </>
  );

  if (href) {
    return (
      <li role={itemRole}>
        <a href={href} target="_blank" rel="noopener noreferrer" className="list-row-inner interactive" aria-label={hrefLabel}>
          {content}
        </a>
      </li>
    );
  }
  if (to) {
    return (
      <li role={itemRole}>
        <Link to={to} className="list-row-inner interactive">
          {content}
        </Link>
      </li>
    );
  }
  if (onClick) {
    return (
      <li role={itemRole}>
        <button type="button" className="list-row-inner interactive" onClick={onClick} {...buttonProps}>
          {content}
        </button>
      </li>
    );
  }
  return (
    <li role={itemRole}>
      <div className="list-row-inner">{content}</div>
    </li>
  );
}
