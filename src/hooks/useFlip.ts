import { useCallback, useRef } from "react";
import { DUR, EASE } from "../lib/motion";

const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Card flip for a direction change (then "sideways"): the
 * element turns edge-on around its vertical axis, like a card turned over, the content swaps
 * while it can't be seen, then it turns back with the sheet's spring. Reduced motion (or no Web
 * Animations): just swap. `axis` "X" turns it over top to bottom (stacked things: Itinéraire's
 * two fields).
 */
export function useFlip<T extends HTMLElement>(depth = 1400, axis: "X" | "Y" = "Y") {
  const rotate = `rotate${axis}`;
  const ref = useRef<T>(null);
  const busy = useRef(false);
  const flip = useCallback((swap: () => void) => {
    const el = ref.current;
    if (!el || busy.current || reducedMotion() || typeof el.animate !== "function") {
      swap();
      return;
    }
    busy.current = true;
    const out = el.animate(
      [{ transform: `perspective(${depth}px) ${rotate}(0deg)` }, { transform: `perspective(${depth}px) ${rotate}(90deg)`, opacity: 0.6 }],
      { duration: DUR.quick, easing: EASE.in, fill: "forwards" }
    );
    out.onfinish = () => {
      swap();
      const back = el.animate(
        [{ transform: `perspective(${depth}px) ${rotate}(-90deg)`, opacity: 0.6 }, { transform: `perspective(${depth}px) ${rotate}(0deg)`, opacity: 1 }],
        { duration: DUR.sheet, easing: EASE.spring } // a big move: the sheet's spring
      );
      out.cancel();
      back.onfinish = back.oncancel = () => {
        busy.current = false;
      };
    };
  }, [depth, rotate]);
  return { ref, flip };
}
