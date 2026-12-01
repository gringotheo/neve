import { useEffect, useState } from "react";

const shown = new Set<string>();

/**
 * True only the first time a list with this key appears in this session (motion rule 3,
 * Animate arrivals, not swaps). Coming back to it (home after a stop, a stop
 * after its line) shows it at once, without the cascade. Kept in memory: a reload starts over.
 */
export function useFirstShow(key: string): boolean {
  const [state, setState] = useState(() => ({ key, first: !shown.has(key) }));
  if (state.key !== key) setState({ key, first: !shown.has(key) });
  useEffect(() => {
    shown.add(key);
  }, [key]);
  return state.key === key ? state.first : !shown.has(key);
}
