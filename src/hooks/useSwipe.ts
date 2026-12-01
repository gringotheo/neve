import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { DUR, EASE } from "../lib/motion";
import { follow, isSideways, swipeResult } from "../lib/swipe";

const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface Options {
  canEarlier: boolean;
  canLater: boolean;
  onEarlier: () => void;
  onLater: () => void;
}

/**
 * Swipe the fiche's table sideways to page. The card follows the finger;
 * on release past the threshold it slides out, the page changes, the new one slides in from the
 * other side (quick out with --ease-in, normal in with --ease-out; transform + opacity only).
 * A vertical move is left to the scroll (CSS `touch-action: pan-y` on the card).
 * The ‹ › buttons stay: they're the keyboard and screen-reader way.
 */
export function useSwipe<T extends HTMLElement>(ref: RefObject<T | null>, o: Options) {
  const start = useRef<{ x: number; y: number; id: number; sideways: boolean | null } | null>(null);

  const reset = (el: T, from: number) => {
    el.style.transform = "";
    if (from && !reducedMotion() && typeof el.animate === "function")
      el.animate([{ transform: `translateX(${from}px)` }, { transform: "translateX(0)" }], { duration: DUR.normal, easing: EASE.out });
  };

  const onPointerDown = (e: ReactPointerEvent<T>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, sideways: null };
  };

  const onPointerMove = (e: ReactPointerEvent<T>) => {
    const s = start.current;
    const el = ref.current;
    if (!s || !el || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (s.sideways === null) {
      s.sideways = isSideways(dx, dy);
      if (s.sideways === false) {
        start.current = null; // a scroll: let it be
        return;
      }
      if (s.sideways) el.setPointerCapture?.(e.pointerId);
    }
    if (s.sideways) el.style.transform = `translateX(${follow(dx, dx < 0 ? o.canLater : o.canEarlier)}px)`;
  };

  const onPointerUp = (e: ReactPointerEvent<T>) => {
    const s = start.current;
    const el = ref.current;
    start.current = null;
    if (!s || !el || !s.sideways) return;
    const dx = e.type === "pointercancel" ? 0 : e.clientX - s.x;
    const now = follow(dx, dx < 0 ? o.canLater : o.canEarlier);
    const result = swipeResult(dx, o.canEarlier, o.canLater);
    if (!result) return reset(el, now);
    const go = result === "later" ? o.onLater : o.onEarlier;
    const side = result === "later" ? -1 : 1;
    el.style.transform = "";
    if (reducedMotion() || typeof el.animate !== "function") return go();
    const out = el.animate(
      [{ transform: `translateX(${now}px)` }, { transform: `translateX(${side * 96}px)`, opacity: 0 }],
      { duration: DUR.quick, easing: EASE.in, fill: "forwards" }
    );
    out.onfinish = () => {
      go();
      el.animate([{ transform: `translateX(${-side * 96}px)`, opacity: 0 }, { transform: "translateX(0)", opacity: 1 }], {
        duration: DUR.normal,
        easing: EASE.out,
      });
      out.cancel();
    };
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
}
