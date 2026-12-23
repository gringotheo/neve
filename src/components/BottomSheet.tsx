import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { lastSheetPx, rememberSheetPx, setSharedSheetHeight, sharedSheetHeight } from "../store/sheetHeight";
import { SHEET_SIZES, sheetHeights } from "../lib/sheetSizes";
import { DUR } from "../lib/motion";
import { revealInSheet } from "../lib/sheetReveal";
import { useSheetFrame } from "../store/sheetFrame";
import { SheetRaise } from "./sheetRaise";

interface Props {
  /** Accessible name of the sheet region. */
  label: string;
  expandLabel: string;
  collapseLabel: string;
  /**
   * A moment that sets the height for a while: `snap` 0 small, 1 medium, 2 large;
   * `key` names the moment ("search", "trip", "follow"…). A new key moves the sheet to `snap`; no
   * moment (null) brings it back to the app's one shared height, unless the user dragged meanwhile.
   * `fit`: the large height stops where the content ends (never under medium), so a short content
   * leaves no empty band under it (a short trip opened large).
   */
  auto?: { snap: number; key: string; fit?: boolean } | null;
  children: ReactNode;
}

/** The grab bar above the content (handle 24 px + 2 px padding). */
const GRAB_PX = 26;

const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Bottom sheet with three heights, the same for every sheet: small 160,
 * medium 310, large 681 px of the area above the tab bar, capped on short screens
 * (`sheetHeights`). Drag the top bar, flick it, or use the handle button (click, or arrow keys),
 * so it works without a touch screen. One height for the whole app (`store/sheetHeight`), raised
 * for a while by `auto` moments and open disruption banners (`SheetRaise`). It never shrinks by
 * itself: only a finger, or the end of a moment the user ended (‹, ✕, closing the banner), brings
 * it down.
 *
 * Its content has one layout at every height (like Apple / Google Maps):
 * growing only shows more of it, and it scrolls at every height. Nothing swaps while it moves.
 */
export function BottomSheet({
  label,
  expandLabel,
  collapseLabel,
  auto = null,
  children,
}: Props) {
  const sheet = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const top = SHEET_SIZES.length - 1;
  const autoSnap = auto ? Math.min(top, Math.max(0, auto.snap)) : null;
  const autoKey = auto?.key ?? null;
  // One height for the whole app, or the moment's own. Already right on the
  // first frame (Itinéraire while typing): no slide after it.
  const [snap, setSnap] = useState(() => autoSnap ?? sharedSheetHeight());
  // What open banners raise it to, over `snap`: for a while only, never the app's height.
  const [raises, setRaises] = useState<{ id: object; to: number }[]>([]);
  const shown = raises.reduce((high, r) => Math.max(high, r.to), snap);
  const raised = shown > snap;
  // Where the content goes when the user closes a banner that raised the sheet (`back`): where it
  // was before opening, or where the reader has scrolled since (`rest`: where opening left it).
  // Read at the click: opening already moves the scroll (the browser keeps what's below).
  const clickedAt = useRef(0);
  const held = useRef<{ at: number; rest: number | null; open: Set<object>; back: boolean } | null>(null);
  // The user's own choice (drag, handle, keys, "show the map"): it becomes the app's height.
  // Whether the last height change was the user's (false: a moment starting or ending).
  const [byUser, setByUser] = useState(false);
  const choose = useCallback((n: number) => {
    setSnap(n);
    setRaises([]);
    held.current = null;
    setByUser(true);
    setSharedSheetHeight(n);
  }, []);
  // A new screen's sheet starts where the last one was shown and slides to its own height, so a
  // tab switch never jumps; null once placed.
  const [startPx, setStartPx] = useState(lastSheetPx);
  // False until the sheet has been drawn once at its height: that first placement must not
  // slide. Switching between Carte and Itinéraire drew it full for one frame, then sprang it
  // down with an overshoot.
  const [placed, setPlaced] = useState(false);
  const [dragVisible, setDragVisible] = useState<number | null>(null);
  const drag = useRef<{ y: number; start: number; t: number; moved: boolean } | null>(null);
  // A drag ends with a click on the handle; that click must not also change the height.
  const suppressClick = useRef(false);
  // The content's own height + the grab bar, for a `fit` moment (null: not measured, or no fit).
  const [fitPx, setFitPx] = useState<number | null>(null);
  const fit = !!auto?.fit;
  useLayoutEffect(() => {
    const el = body.current;
    const content = el?.firstElementChild;
    if (!fit || !el || !content) {
      setFitPx(null);
      return;
    }
    const measure = () => setFitPx(el.scrollHeight + GRAB_PX);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(content);
    return () => ro.disconnect();
  }, [fit, autoKey]);
  const base = sheetHeights(height);
  const snaps = fitPx === null ? base : [base[0], base[1], Math.max(base[1], Math.min(base[2], Math.ceil(fitPx)))];

  // Follow the parent's size. Measured before the first paint, so the sheet never shows at full
  // height for a frame.
  useLayoutEffect(() => {
    const parent = sheet.current?.parentElement;
    if (!parent) return;
    const measure = () => setHeight(parent.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);

  // A new moment has its own content: nothing to go back to. Before any banner it removes lets go.
  useLayoutEffect(() => {
    held.current = null;
  }, [autoKey]);

  // A moment starts (search, a trip…): its height; it ends: back to the shared height (what the
  // user last chose, a drag during the moment included). Set during render, so the new content
  // never draws one frame at the old height.
  const [shownAuto, setShownAuto] = useState(autoKey);
  if (shownAuto !== autoKey) {
    setShownAuto(autoKey);
    setSnap(autoSnap ?? sharedSheetHeight());
    setRaises([]);
    setByUser(false);
  }

  useEffect(() => {
    if (!height || placed) return;
    const id = requestAnimationFrame(() => {
      setPlaced(true);
      setStartPx(null);
    });
    return () => cancelAnimationFrame(id);
  }, [height, placed]);

  // The map frames the sheet's subject in what it will leave visible, moving with the sheet from
  // the release on (after the slide, it looked like a second jolt). Large keeps
  // the medium frame: the map never shrinks its subject into the thin strip
  // above a large sheet, and medium ↔ large doesn't move it.
  const setFrame = useSheetFrame((st) => st.setFrame);
  const targetPx = Math.min(snaps[shown], snaps[1]);
  useEffect(() => {
    if (height) setFrame(targetPx, SHEET_SIZES[shown]);
  }, [targetPx, shown, height, setFrame]);

  const clamp = useCallback((i: number) => Math.max(0, Math.min(top, i)), [top]);
  const visible = dragVisible ?? (startPx !== null && !placed ? Math.min(startPx, height || startPx) : snaps[shown]);
  const settledPx = snaps[shown];
  useEffect(() => {
    if (height) rememberSheetPx(settledPx);
  }, [height, settledPx]);
  // The content's box ends at the sheet's visible edge (so all of it scrolls into view). Going
  // down, it keeps the taller box until the slide ends: cut at once, the sheet slid down with an
  // empty band under the content ("the size changes, then the display").
  const [bodyPx, setBodyPx] = useState(visible);
  useEffect(() => {
    if (visible >= bodyPx || dragVisible !== null || !placed || reducedMotion()) {
      setBodyPx(visible);
      return;
    }
    const id = setTimeout(() => setBodyPx(visible), DUR.sheet);
    return () => clearTimeout(id);
  }, [visible, bodyPx, dragVisible, placed]);

  // Settled low: back to what the content shows first, its marked row (a line's rail: your stop,
  // under the pinned header) or else its top. Again once the content's box has shrunk: from large,
  // the taller box can't scroll that far yet.
  // Lowered by a moment ending (back from the fiche, large → medium): the marked row comes back
  // into view if the lower sheet hid it; a height the user chose, or raised for a banner they are
  // reading, leaves their scroll alone.
  useEffect(() => {
    if (!placed || dragVisible !== null) return;
    const smooth = !reducedMotion();
    // A banner the user closed: back where they were, again once the box has its final height.
    if (held.current?.back) {
      body.current?.scrollTo?.({ top: held.current.at, behavior: smooth ? "smooth" : "auto" });
      if (bodyPx === visible) held.current = null;
      return;
    }
    const anchor = body.current?.querySelector("[data-sheet-anchor]") ?? null;
    if (shown === 0) {
      if (anchor) revealInSheet(anchor, { smooth, onlyIfHidden: false });
      else body.current?.scrollTo?.({ top: 0, behavior: smooth ? "smooth" : "auto" });
    } else if (!byUser && !raised && anchor) revealInSheet(anchor, { smooth, onlyIfHidden: true });
  }, [shown, raised, placed, dragVisible, bodyPx, visible, byUser]);

  // While the sheet slides to a new height, a focused field's text cursor is hidden: iOS draws it on
  // its own layer, which lagged behind the sliding field. Back once it settles.
  useEffect(() => {
    const el = sheet.current;
    if (!el || !placed || reducedMotion()) return;
    el.setAttribute("data-sliding", "");
    const id = setTimeout(() => el.removeAttribute("data-sliding"), DUR.sheet);
    return () => {
      clearTimeout(id);
      el.removeAttribute("data-sliding");
    };
  }, [settledPx, placed]);

  // A tap on a field of the sheet: we focus it ourselves, telling the browser not to scroll. iOS
  // otherwise slid the whole app (map included) up to keep a low field above its keyboard while the
  // sheet rose to large (K1's snap-back fought it and flashed). The sheet
  // slides on its own: the screen raises it from the field's focus.
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const isField = (t: EventTarget | null): t is HTMLInputElement | HTMLTextAreaElement =>
      t instanceof HTMLTextAreaElement ||
      (t instanceof HTMLInputElement && ["search", "text", "email", "tel", "url", "number", "password"].includes(t.type));
    let start: { x: number; y: number; field: HTMLInputElement | HTMLTextAreaElement } | null = null;
    const onStart = (e: TouchEvent) => {
      const t = e.target;
      start = e.touches.length === 1 && isField(t) && t !== document.activeElement
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, field: t }
        : null;
    };
    const onEnd = (e: TouchEvent) => {
      const s = start;
      start = null;
      const touch = e.changedTouches[0];
      // A scroll that started on a field is not a tap.
      if (!s || !touch || Math.hypot(touch.clientX - s.x, touch.clientY - s.y) > 10) return;
      e.preventDefault(); // no native focus (and its scroll), no click
      s.field.focus({ preventScroll: true });
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchend", onEnd, { passive: false });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchend", onEnd);
    };
  }, []);

  // Tell the screen how much of it the sheet covers, so things on the map (the credits ⓘ)
  // can sit just above it and follow it.
  useLayoutEffect(() => {
    // On a phone the map is a sibling of the screen (kept in the app frame): the value goes on
    // the shared box marked `data-sheet-host`, so the map's credits can read it.
    const parent = sheet.current?.parentElement;
    if (!parent || !height) return;
    const host = parent.closest<HTMLElement>("[data-sheet-host]") ?? parent;
    host.style.setProperty("--sheet-visible", `${Math.round(visible)}px`);
    host.toggleAttribute("data-sheet-dragging", dragVisible !== null);
    // Over half the screen: the map's + / − would meet layers + locate at the top, so they hide.
    host.toggleAttribute("data-sheet-high", visible > height * 0.5);
    // The map frames what the sheet is about on small and medium, not on large.
    host.dataset.sheetSize = SHEET_SIZES[shown];
  }, [visible, height, dragVisible, shown]);

  // Two frames on, the browser has made its own moves (scroll anchoring, cut by a larger box): a
  // later difference is the reader's.
  const noteRest = () => {
    const h = held.current;
    if (!h) return;
    h.rest = null;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (held.current === h && body.current) h.rest = body.current.scrollTop;
      })
    );
  };

  // The lowest height, from the current one up, that shows all of `el`; large when none does. Both
  // edges move together while the sheet slides, so the distance holds at any moment.
  const raise = (el: Element) => {
    const id = {};
    // In a pinned header, measured from that header: near the end of a list a tall one is pushed up
    // past the sheet's edge, so its place on screen is no longer the height it takes to show it.
    const pinned = el.closest("[data-sheet-sticky]");
    const from = pinned
      ? pinned.getBoundingClientRect().top - GRAB_PX
      : (sheet.current?.getBoundingClientRect().top ?? 0);
    const need = el.getBoundingClientRect().bottom - from;
    const fits = snaps.findIndex((px, i) => i >= shown && px >= need);
    const to = fits === -1 ? top : fits;
    if (to > snap) {
      setRaises((all) => [...all, { id, to }]);
      // Once released, coming down is like a moment ending.
      setByUser(false);
      held.current ??= { at: clickedAt.current, rest: null, open: new Set(), back: false };
      held.current.open.add(id);
      noteRest();
    }
    return (closed?: boolean) => {
      // The last one: closed by the user, the scroll goes back; gone from the page, it doesn't.
      const h = held.current;
      if (h?.open.delete(id)) {
        if (h.open.size) noteRest();
        else if (closed) h.back = true;
        else held.current = null;
      }
      setRaises((all) => all.filter((r) => r.id !== id));
    };
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    drag.current = { y: e.clientY, start: snaps[shown], t: performance.now(), moved: false };
    // Capture at once: the bar is ~30 px tall and a drag leaves it immediately.
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || !height) return;
    const dy = e.clientY - d.y;
    if (Math.abs(dy) > 4) d.moved = true;
    if (d.moved) setDragVisible(Math.max(height * 0.12, Math.min(height * 0.95, d.start - dy)));
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.moved) return;
    const dy = e.clientY - d.y;
    const speed = dy / Math.max(1, performance.now() - d.t); // px/ms, positive = down
    const current = dragVisible ?? snaps[shown];
    // The sheet follows the drag's direction (small → full took
    // two drags): let go right on a height → that one; otherwise the next height past the finger
    // in the direction it moved; a fast flick goes all the way. A tiny move snaps back.
    const nearest = snaps.reduce((best, s, i) => (Math.abs(s - current) < Math.abs(snaps[best] - current) ? i : best), 0);
    const indexed = snaps.map((s, i) => ({ s, i }));
    let next: number;
    if (Math.abs(speed) > 1.6) next = speed > 0 ? 0 : top;
    // "Right on a height" = within 16 px: the medium height sits 150 px above small, and a flick
    // from small that passes it by 30 px still means "open fully" (B5).
    else if (Math.abs(snaps[nearest] - current) < 16 || Math.abs(dy) < 24) next = nearest;
    else if (dy < 0) next = indexed.find(({ s }) => s > current)?.i ?? top;
    else next = indexed.filter(({ s }) => s < current).pop()?.i ?? 0;
    choose(clamp(next));
    setDragVisible(null);
    suppressClick.current = true;
  };

  const onHandleClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    choose(shown >= top ? 0 : shown + 1);
  };
  const onHandleKey = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      choose(clamp(shown + 1));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      choose(clamp(shown - 1));
    }
  };

  const atTop = shown >= top && dragVisible === null;
  return (
    <section
      ref={sheet}
      className={`sheet${dragVisible !== null ? " dragging" : ""}`}
      aria-label={label}
      // Whole pixels: a fractional offset blurs every letter in the sheet on non-retina screens.
      style={{ transform: height ? `translateY(${Math.round(height - visible)}px)` : undefined }}
      data-snap={shown}
      data-size={SHEET_SIZES[shown]}
      data-placed={placed || undefined}
    >
      <div
        className="sheet-grab"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        // With the pointer captured (see onPointerDown), Chrome sends a mouse click to this
        // bar, not to the handle button inside it. Clicks on the button itself are handled
        // by the button; this only catches the redirected ones.
        onClick={(e) => {
          if (e.target === e.currentTarget) onHandleClick();
        }}
      >
        <button
          type="button"
          className="sheet-handle"
          aria-label={atTop ? collapseLabel : expandLabel}
          aria-expanded={atTop}
          onClick={onHandleClick}
          onKeyDown={onHandleKey}
        />
      </div>
      <div
        ref={body}
        className="sheet-body"
        style={{ maxHeight: height ? bodyPx - GRAB_PX : undefined }}
        onClickCapture={(e) => {
          const h = held.current;
          const at = e.currentTarget.scrollTop;
          if (h?.back) {
            // Tapped while still sliding down: the place to go back to stands for this tap.
            clickedAt.current = h.at;
            held.current = null;
          } else {
            clickedAt.current = at;
            if (h && h.rest !== null && Math.abs(at - h.rest) > 1) h.at = h.rest = at;
          }
        }}
      >
        <SheetRaise.Provider value={raise}>{children}</SheetRaise.Provider>
      </div>
    </section>
  );
}
