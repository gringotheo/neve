import { replaceEqualDeep } from "@tanstack/react-query";

/**
 * Answers that come from a saved copy (the service worker's, or the tickets kept on the device)
 * are marked with the time they were saved. The mark is on the object itself, so the data layer
 * must not swap one object for another that only holds the same values: `keepSavedMarks`.
 */
const savedAts = new WeakMap<object, number>();

export function markSaved(body: object, at: number): void {
  savedAts.set(body, at);
}

/** When this answer was saved, if it is a saved copy (no network then): else undefined. */
export function savedAtOf(body: unknown): number | undefined {
  return typeof body === "object" && body !== null ? savedAts.get(body) : undefined;
}

/**
 * React Query's structural sharing, aware of the mark: a live answer and a saved copy are never
 * merged (the "Hors ligne" state would stay, or be lost), even with the same values. The same
 * saved copy twice keeps the first object, so nothing redraws.
 */
export function keepSavedMarks(prev: unknown, next: unknown): unknown {
  const was = savedAtOf(prev);
  const is = savedAtOf(next);
  if (was === undefined && is === undefined) return replaceEqualDeep(prev, next);
  return was === is ? prev : next;
}
