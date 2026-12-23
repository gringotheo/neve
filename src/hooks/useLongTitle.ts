import { useLayoutEffect, type RefObject } from "react";

/**
 * Sets `data-long` on a title when one of its words is wider than its room at the normal size,
 * so the style can set it smaller. `text` is what the title shows: it measures again when that
 * changes, when the room changes and once the fonts are in.
 * The title's size must never be in transition (`transition-property: none` in its style): the
 * measure would read the old one.
 */
export function useLongTitle(ref: RefObject<HTMLElement | null>, text: string | undefined) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    let width = el.clientWidth;
    const measure = () => {
      // Read at the normal size, and set again before anything is painted.
      el.removeAttribute("data-long");
      el.toggleAttribute("data-long", el.scrollWidth > el.clientWidth);
    };
    measure();
    void document.fonts?.ready.then(() => live && measure());
    if (typeof ResizeObserver === "undefined") return () => void (live = false);
    // Width only: the smaller size changes the height, which must not measure again.
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      measure();
    });
    ro.observe(el);
    return () => {
      live = false;
      ro.disconnect();
    };
  }, [ref, text]);
}
