import { useEffect, useRef, useState } from "react";
import { StarIcon } from "./Icons";
import { DUR } from "../lib/motion";

/**
 * The ★ that adds or removes a favourite, the same on every sheet: the star bursts when it is
 * added (not when removed). One component so the stop and the line never drift apart.
 */
export function StarButton({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  const [burst, setBurst] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const click = () => {
    onToggle();
    if (on) return;
    setBurst(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setBurst(false), DUR.normal);
  };
  return (
    <button
      type="button"
      className="icon-button soft star-button"
      aria-label={label}
      aria-pressed={on}
      data-burst={burst || undefined}
      onClick={click}
    >
      <StarIcon size={21} filled={on} />
    </button>
  );
}
