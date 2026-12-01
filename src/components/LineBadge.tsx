import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lineBadgeGeometry, type LineShape } from "../lib/lineBadge";

interface Props {
  /** Text in the badge, e.g. "A", "C3", "T40". */
  name: string;
  /** Background, hex without '#', from the API's route colour. */
  color: string;
  /** Text colour, hex without '#'. */
  textColor: string;
  shape: LineShape;
  /** Badge height in px (40 = official default size). */
  size?: number;
}

/** Line badge drawn like the official M logos (shape per line type). */
export function LineBadge({ name, color, textColor, shape, size = 40 }: Props) {
  const { t } = useTranslation();
  const g = lineBadgeGeometry(name, shape, size);
  return (
    <svg
      className="line-badge"
      width={g.width}
      height={g.height}
      viewBox={`0 0 ${g.width} ${g.height}`}
      role="img"
      aria-label={t("line.label", { name })}
      style={{ background: `#${color}`, borderRadius: Math.round(g.radius * 100) / 100, display: "block", flexShrink: 0 }}
    >
      <text
        x="51%"
        y="50%"
        textAnchor="middle"
        dy="0.34em"
        fill={`#${textColor}`}
        fontFamily="Arial, Helvetica, sans-serif"
        fontWeight={700}
        fontSize={Number(g.fontSize.toFixed(2))}
        aria-hidden="true"
      >
        {name}
      </text>
    </svg>
  );
}

/** A line badge with the small ⚠ of a current disruption on its corner (§1i). */
export function AlertMark({ on, children }: { on: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  if (!on) return <>{children}</>;
  return (
    <span className="alert-mark">
      {children}
      <svg className="alert-mark-icon" width="15" height="15" viewBox="0 0 24 24" role="img" aria-label={t("alerts.mark")}>
        <path d="M12 2 1 21h22z" />
        <path d="M12 9v5M12 17h.01" className="alert-mark-bang" />
      </svg>
    </span>
  );
}
