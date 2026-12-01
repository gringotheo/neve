import { useEffect, useState } from "react";

/** Same width as the `@media (min-width: 700px)` block in app.css. */
export const DESKTOP_QUERY = "(min-width: 700px)";

/**
 * True on a wide window (computer, tablet, unfolded phone, phone sideways):
 * the map fills the window and the screens open in a panel on the left.
 * Phones held upright and narrow windows: false (map + bottom sheet).
 */
export function useIsDesktop(): boolean {
  const [wide, setWide] = useState(() => !!window.matchMedia?.(DESKTOP_QUERY).matches);

  useEffect(() => {
    const media = window.matchMedia?.(DESKTOP_QUERY);
    if (!media) return;
    const update = () => setWide(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  return wide;
}
