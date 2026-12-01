/**
 * Reordering a list by drag (favourites edit mode). Pure, so it is unit-tested;
 * the pointer handling lives in `components/FavouritesEditor.tsx`.
 */

/** A copy of `items` with the one at `from` moved to `to`. Out-of-range indexes change nothing. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const copy = [...items];
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return copy;
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/**
 * Where a dragged row would land: `mids` = each row's vertical middle before the drag, `index` =
 * the dragged row, `center` = the dragged row's middle now. A row is passed once the dragged
 * row's middle reaches its middle (reaches, not crosses: the drag stops at the list's end, where
 * the dragged row's middle is exactly the last row's).
 */
export function dropIndex(mids: readonly number[], index: number, center: number): number {
  let target = index;
  for (let i = index + 1; i < mids.length; i++) if (center >= mids[i]) target = i;
  for (let i = index - 1; i >= 0; i--) if (center <= mids[i]) target = i;
  return target;
}

/**
 * How far row `i` moves aside while row `index` is dragged towards `target`: the rows it passed
 * slide up (or down) by the dragged row's height + gap (`step`) to show the gap it will drop into.
 */
export function shiftFor(i: number, index: number, target: number, step: number): number {
  if (i === index) return 0;
  if (target > index && i > index && i <= target) return -step;
  if (target < index && i >= target && i < index) return step;
  return 0;
}
