import { useSyncExternalStore } from "react";

/** Same width as the `@media (min-width: 700px)` block in app.css. */
export const DESKTOP_QUERY = "(min-width: 700px)";

const isWide = () => !!window.matchMedia?.(DESKTOP_QUERY).matches;

// One listener for every caller. With one each, React drew after the first (a "change" event is
// urgent): a screen was already the phone's inside a frame still wide, and measured itself there.
const callers = new Set<() => void>();
const tell = () => callers.forEach((fn) => fn());
let media: MediaQueryList | undefined;

function subscribe(onChange: () => void) {
  callers.add(onChange);
  if (callers.size === 1) {
    media = window.matchMedia?.(DESKTOP_QUERY);
    media?.addEventListener?.("change", tell);
  }
  return () => {
    callers.delete(onChange);
    if (!callers.size) media?.removeEventListener?.("change", tell);
  };
}

/**
 * True on a wide window (computer, tablet, unfolded phone, phone sideways):
 * the map fills the window and the screens open in a panel on the left.
 * Phones held upright and narrow windows: false (map + bottom sheet).
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, isWide);
}
