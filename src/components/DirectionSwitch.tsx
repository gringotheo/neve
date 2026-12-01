import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useFlip } from "../hooks/useFlip";

/**
 * One compact row "Direction L'Étoile ⇅" (like the official app): a tap swaps
 * to the other direction. Long names wrap inside the row instead of growing two big halves.
 */
export function DirectionSwitch({ names, value, onChange }: { names: string[]; value: number; onChange: (i: number) => void }) {
  const { t } = useTranslation();
  // The pill turns over with the list (same timing): its text changes while it's edge-on.
  const { ref, flip } = useFlip<HTMLButtonElement>(700);
  // Each tap turns ⇅ half a turn further (never back the other way).
  const turns = useRef(0);
  const last = useRef(value);
  if (last.current !== value) {
    turns.current += 1;
    last.current = value;
  }
  if (names.length < 2) return null;
  const next = (value + 1) % names.length;
  return (
    <button
      type="button"
      ref={ref}
      className="direction-switch"
      onClick={() => {
        flip(() => {});
        onChange(next);
      }}
      aria-label={`${t("line.towards", { name: names[value] })}. ${t("line.swap", { name: names[next] })}`}
    >
      <span className="direction-switch-text" aria-hidden="true">
        {t("line.towards", { name: names[value] })}
      </span>
      <svg className="direction-switch-icon" style={{ transform: `rotate(${turns.current * 180}deg)` }} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" />
      </svg>
    </button>
  );
}
