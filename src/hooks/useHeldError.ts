import { useState } from "react";

/**
 * A load that failed with nothing to show keeps its error on screen while a background
 * refetch (a poll) runs, instead of going back to a skeleton and announcing the error
 * again on every try. `retry()` (the Réessayer tap) lets go: the skeleton shows, and a
 * new failure is a new error. Data arriving, or another `resetKey` (another stop or
 * place), clears it.
 */
export function useHeldError(failed: boolean, hasData: boolean, resetKey: string | null) {
  const [s, setS] = useState({ held: false, retrying: false, key: resetKey });
  let next = s;
  if (s.key !== resetKey) next = { held: false, retrying: false, key: resetKey };
  else if (hasData && (s.held || s.retrying)) next = { ...s, held: false, retrying: false };
  else if (s.retrying && !failed) next = { ...s, retrying: false };
  else if (failed && !hasData && !s.held && !s.retrying) next = { ...s, held: true };
  if (next !== s) setS(next);
  const show = next.held || (failed && !next.retrying);
  return {
    /** Draw the error. */
    show,
    /** Call before refetching on a tap. */
    retry: () => setS((c) => ({ ...c, held: false, retrying: true })),
  };
}
