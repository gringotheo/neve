/**
 * Bring a row of a phone sheet into view, just under the sheet's pinned header (an element marked
 * `data-sheet-sticky`), e.g. your stop on a line's rail. Rows above
 * it stay a scroll away. Does nothing outside a phone sheet (the computer's panel).
 */
export function revealInSheet(row: Element | null, { smooth, onlyIfHidden }: { smooth: boolean; onlyIfHidden: boolean }) {
  const body = row?.closest<HTMLElement>(".sheet-body");
  if (!row || !body) return;
  const sticky = body.querySelector("[data-sheet-sticky]");
  const box = body.getBoundingClientRect();
  const top = box.top + (sticky?.getBoundingClientRect().height ?? 0);
  const r = row.getBoundingClientRect();
  if (onlyIfHidden && r.top >= top - 1 && r.bottom <= box.bottom + 1) return;
  // 8 px of air under the header, so the row doesn't look cut by it.
  const target = Math.max(0, body.scrollTop + r.top - top - 8);
  if (typeof body.scrollTo === "function") body.scrollTo({ top: target, behavior: smooth ? "smooth" : "auto" });
  else body.scrollTop = target;
}
