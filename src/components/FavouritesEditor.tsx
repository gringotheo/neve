import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { useStops } from "../hooks/useNetwork";
import { useFavorites } from "../store/favorites";
import { dropIndex, shiftFor } from "../lib/reorder";
import { DUR, EASE } from "../lib/motion";
import { GripIcon, MinusIcon } from "./Icons";

const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface Drag {
  index: number;
  pointerId: number;
  startY: number;
  dy: number;
  target: number;
  mids: number[];
  step: number;
  minDy: number;
  maxDy: number;
}

/**
 * Favourites edit mode: one row per favourite
 * stop, − removes it at once, ≡ drags it to a new place (or ↑ / ↓ from the keyboard, the new
 * place read out). Stops only: ★ lines keep the Horaires order. The long-press shortcut was
 * built then removed.
 */
export function FavouritesEditor({ onEmpty }: { onEmpty: () => void }) {
  const { t } = useTranslation();
  const hintId = useId();
  const codes = useFavorites((s) => s.stops);
  const moveStop = useFavorites((s) => s.moveStop);
  const toggleStop = useFavorites((s) => s.toggleStop);
  const stops = useStops();
  const rows = useRef(new Map<string, HTMLLIElement>());
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [said, setSaid] = useState("");
  // After a move or a removal: which control gets the focus once the list has re-rendered.
  const focusNext = useRef<{ code: string; part: "move" | "remove" } | null>(null);
  // The dragged row's place on screen when it was dropped, to glide it into its new slot.
  const dropFrom = useRef<{ code: string; top: number } | null>(null);

  const nameOf = useCallback(
    (code: string) => stops.data?.find((s) => s.code === code)?.name ?? t("home.goneTitle"),
    [stops.data, t]
  );

  const update = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  const begin = useCallback(
    (index: number, pointerId: number, clientY: number) => {
      const rects = codes.map((c) => rows.current.get(c)?.getBoundingClientRect());
      if (rects.some((r) => !r)) return;
      const all = rects as DOMRect[];
      const r = all[index];
      update({
        index,
        pointerId,
        startY: clientY,
        dy: 0,
        target: index,
        mids: all.map((x) => x.top + x.height / 2),
        step: r.height,
        minDy: all[0].top - r.top,
        maxDy: all[all.length - 1].bottom - r.bottom,
      });
    },
    [codes]
  );

  // Window listeners for the drag in progress.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const dy = Math.round(Math.max(d.minDy, Math.min(d.maxDy, e.clientY - d.startY)));
      update({ ...d, dy, target: dropIndex(d.mids, d.index, d.mids[d.index] + dy) });
    };
    const onEnd = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const code = codes[d.index];
      const top = rows.current.get(code)?.getBoundingClientRect().top;
      if (top !== undefined) dropFrom.current = { code, top };
      update(null);
      if (d.target !== d.index) {
        moveStop(d.index, d.target);
        setSaid(t("home.moved", { name: nameOf(code), pos: d.target + 1, total: codes.length }));
      }
    };
    // The finger moves the row, not the sheet: no scroll while a row is held.
    const noScroll = (e: TouchEvent) => e.cancelable && e.preventDefault();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    window.addEventListener("touchmove", noScroll, { passive: false });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("touchmove", noScroll);
    };
  }, [dragging, codes, moveStop, nameOf, t]);

  // After a drop: the row glides from where the finger left it into its slot.
  useLayoutEffect(() => {
    const from = dropFrom.current;
    if (!from || drag) return;
    dropFrom.current = null;
    const el = rows.current.get(from.code);
    if (!el || reducedMotion()) return;
    const delta = Math.round(from.top - el.getBoundingClientRect().top);
    if (delta) el.animate?.([{ transform: `translateY(${delta}px)` }, { transform: "none" }], { duration: DUR.normal, easing: EASE.out });
  }, [codes, drag]);

  // Focus after a keyboard move or a removal.
  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    rows.current.get(next.code)?.querySelector<HTMLElement>(`[data-part="${next.part}"]`)?.focus();
  }, [codes]);

  useEffect(() => {
    if (codes.length === 0) onEmpty();
  }, [codes.length, onEmpty]);

  const onHandleDown = (index: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    begin(index, e.pointerId, e.clientY);
  };

  const onHandleKey = (index: number) => (e: ReactKeyboardEvent) => {
    const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : null;
    if (to === null) return;
    e.preventDefault();
    if (to < 0 || to >= codes.length) return;
    const code = codes[index];
    focusNext.current = { code, part: "move" };
    moveStop(index, to);
    setSaid(t("home.moved", { name: nameOf(code), pos: to + 1, total: codes.length }));
  };

  const remove = (index: number) => {
    const code = codes[index];
    const neighbour = codes[index + 1] ?? codes[index - 1];
    if (neighbour) focusNext.current = { code: neighbour, part: "remove" };
    toggleStop(code);
    setSaid(t("home.removed", { name: nameOf(code) }));
  };

  return (
    <>
      <ul className="fav-edit" data-dragging={drag ? "" : undefined}>
        {codes.map((code, i) => {
          const stop = stops.data?.find((s) => s.code === code);
          const name = nameOf(code);
          const held = drag?.index === i;
          const shift = drag ? (held ? drag.dy : shiftFor(i, drag.index, drag.target, drag.step)) : 0;
          return (
            <li
              key={code}
              ref={(el) => {
                if (el) rows.current.set(code, el);
                else rows.current.delete(code);
              }}
              className="fav-edit-row"
              data-lifted={held || undefined}
              style={shift ? { transform: `translateY(${shift}px)` } : undefined}
            >
              <button
                type="button"
                className="fav-edit-remove"
                data-part="remove"
                aria-label={t("home.remove", { name })}
                onClick={() => remove(i)}
              >
                <MinusIcon size={18} />
              </button>
              <span className="fav-edit-text">
                <span className="fav-edit-name">{name}</span>
                {stop?.city && <span className="fav-edit-town">{stop.city}</span>}
              </span>
              <button
                type="button"
                className="fav-edit-grip"
                data-part="move"
                aria-label={t("home.move", { name })}
                aria-describedby={hintId}
                onPointerDown={onHandleDown(i)}
                onKeyDown={onHandleKey(i)}
              >
                <GripIcon size={22} />
              </button>
            </li>
          );
        })}
      </ul>
      <span id={hintId} className="sr-only">
        {t("home.moveHint")}
      </span>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </>
  );
}
