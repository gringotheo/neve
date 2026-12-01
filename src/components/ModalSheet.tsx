import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "./Icons";
import { DUR } from "../lib/motion";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
  /**
   * A sheet of text only (air quality): its body becomes a tab stop, so the keyboard can scroll
   * it (axe "scrollable-region-focusable", seen live). Sheets with buttons don't need it.
   */
  focusableBody?: boolean;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
// Same curve and length as the map sheet, so every sheet moves alike.
const CLOSE_MS = DUR.sheet;

const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Bottom sheet over a dimmed backdrop (a modal dialog). Slides up; closes on a
 * backdrop tap, Escape, the × button or a drag down. Keeps keyboard focus
 * inside while open and gives it back to the control that opened it.
 */
export function ModalSheet({ open, onClose, title, closeLabel, children, focusableBody = false }: Props) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Stays mounted while the closing slide plays.
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const drag = useRef<{ y: number; t: number } | null>(null);

  useEffect(() => {
    if (open) {
      opener.current = document.activeElement as HTMLElement | null;
      setMounted(true);
      setClosing(false);
      setDragY(0);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const id = setTimeout(
      () => {
        setMounted(false);
        setClosing(false);
        // With reduced motion this runs at once, possibly before the effect
        // below has unlocked the page: unlock it first, or focus is refused.
        document.getElementById("root")?.removeAttribute("inert");
        opener.current?.focus();
      },
      reducedMotion() ? 0 : CLOSE_MS
    );
    return () => clearTimeout(id);
  }, [open, mounted]);

  // Focus the first control when it opens; hide the page behind from
  // screen readers and the keyboard.
  useEffect(() => {
    if (!mounted || closing) return;
    panel.current?.querySelector<HTMLElement>(`[data-autofocus], ${FOCUSABLE}`)?.focus();
    const root = document.getElementById("root");
    root?.setAttribute("inert", "");
    return () => root?.removeAttribute("inert");
  }, [mounted, closing]);

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose]
  );

  const onPointerDown = (e: ReactPointerEvent) => {
    drag.current = { y: e.clientY, t: performance.now() };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (drag.current) setDragY(Math.max(0, e.clientY - drag.current.y));
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dy = Math.max(0, e.clientY - d.y);
    const speed = dy / Math.max(1, performance.now() - d.t); // px/ms
    const height = panel.current?.offsetHeight ?? 400;
    if (dy > height * 0.25 || speed > 0.6) onClose();
    else setDragY(0);
  };

  if (!mounted) return null;
  return createPortal(
    <div className={`modal-sheet${closing ? " closing" : ""}`} onKeyDown={onKeyDown}>
      <div className="modal-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={panel}
        className={`modal-panel${dragY && !closing ? " dragging" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={dragY && !closing ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        <div
          className="modal-grab"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-hidden="true"
        >
          <span className="modal-grab-bar" />
        </div>
        <div className="modal-head">
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          <button type="button" className="modal-close" aria-label={closeLabel} onClick={onClose}>
            <CloseIcon size={20} />
          </button>
        </div>
        <div
          className="modal-body"
          tabIndex={focusableBody ? 0 : undefined}
          role={focusableBody ? "region" : undefined}
          aria-labelledby={focusableBody ? titleId : undefined}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
