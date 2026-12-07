import type { AirwebTicket } from "../api/types";

const KEY = "m_alt_tickets";

/**
 * The signed-in rider's tickets, kept on this device to show them without network. Never the
 * signed validation data (`payload`): validating and inspection stay in the official app.
 * Erased when the session ends (sign-out, or M refusing the session).
 */
export interface SavedTickets {
  at: number;
  tickets: AirwebTicket[];
}

export function saveTickets(tickets: AirwebTicket[], at = Date.now()): void {
  try {
    const kept = tickets.map((t) => {
      const copy = { ...t };
      delete copy.payload;
      return copy;
    });
    localStorage.setItem(KEY, JSON.stringify({ at, tickets: kept } satisfies SavedTickets));
  } catch {
    // storage full or blocked: nothing kept, the list still shows while online
  }
}

export function readSavedTickets(): SavedTickets | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedTickets>;
    return typeof v.at === "number" && Array.isArray(v.tickets) ? { at: v.at, tickets: v.tickets } : null;
  } catch {
    return null;
  }
}

export function forgetSavedTickets(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing kept anyway
  }
}
