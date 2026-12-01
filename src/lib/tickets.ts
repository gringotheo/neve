import type { AirwebTicket } from "../api/types";

export type TicketStatus =
  /** A trip validated now: still inside its validity window. */
  | "riding"
  /** Usable (pass running, or punches left). */
  | "valid"
  /** Bought, never validated: the validity starts at the first validation. */
  | "notStarted"
  /** Ended, or no punch left. */
  | "expired";

export interface TicketSummary {
  id: string;
  /** Name as M sends it ("18-64 ans 30 Jours"). */
  label: string;
  /** "M réso", when sent. */
  network: string | null;
  status: TicketStatus;
  /** End of the pass's validity (ms), when known. */
  endsAt: number | null;
  /** End of the current trip's validity (ms), only when riding. */
  rideEndsAt: number | null;
  lastValidationAt: number | null;
  /** Trips left on a carnet; null for a pass. */
  remainingPunches: number | null;
  /** Order number shown in M's receipts ("0580-1901-1380"). */
  orderNumber: string | null;
  /** Start of the pass's validity (ms), set by its first validation. */
  startsAt: number | null;
  /** Validity length in days from the first validation ("P30D" → 30), when M says so. */
  durationDays: number | null;
  /** Line of the last validation as our `Route.gtfsId` ("SEM:92" = tram B), when known. */
  lastLineGtfsId: string | null;
}

const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** Reads one Airweb ticket into what Titres shows. Pure: `now` in ms. */
export function summarizeTicket(t: AirwebTicket, now: number): TicketSummary {
  const v = t.validationState;
  const gbtc = t.contractData?.gbtc;
  const endsAt = ms(v?.contractEndDate);
  const startedAt = ms(v?.contractStartDate);
  const rideEnd = ms(v?.validationEndDate);
  const rideStart = ms(v?.validationStartDate);
  const remaining = v?.remainingPunches ?? null;

  const riding = rideEnd !== null && rideEnd > now && (rideStart === null || rideStart <= now);
  let status: TicketStatus;
  if (riding) status = "riding";
  else if ((endsAt !== null && endsAt <= now) || remaining === 0) status = "expired";
  else if (startedAt === null && endsAt === null) status = "notStarted";
  else status = "valid";

  return {
    id: t.contractId,
    label: (gbtc?.label ?? t.contractBlueprint?.name ?? "").replace(/ {2,}/g, " ").trim(),
    network: gbtc?.network?.name ?? null,
    status,
    endsAt,
    rideEndsAt: riding ? rideEnd : null,
    lastValidationAt: ms(v?.lastValidationAt),
    remainingPunches: remaining,
    orderNumber: gbtc?.order?.identifier ?? null,
    startsAt: startedAt,
    durationDays: daysOf(t.contractBlueprint?.config?.settings?.contractDurationExpression),
    lastLineGtfsId: lastLine(t.payload),
  };
}

/** "P30D" → 30; other ISO periods are not shown (no guessing months into days). */
function daysOf(expr: string | null | undefined): number | null {
  const m = /^P(\d+)D$/.exec(expr ?? "");
  return m ? Number(m[1]) : null;
}

// The TAG/SEM network's code in Airweb, the only one whose line numbers we can map: its line
// "92" is our route `SEM:92` (tram B), checked against M's routes.
const SEM_NETWORK = "gbtc/production/1";

/**
 * Line of the last validation, read from the ticket's payload (base64 JSON). Only `lastPunchLocation.line` + its network are read; anything unexpected → null.
 */
export function lastLine(payload: unknown): string | null {
  if (typeof payload !== "string" || !payload) return null;
  try {
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes)) as {
      lastPunchLocation?: { line?: unknown; locationNetworkCode?: unknown };
    };
    const loc = data.lastPunchLocation;
    const line = typeof loc?.line === "string" ? loc.line.trim() : "";
    return line && loc?.locationNetworkCode === SEM_NETWORK ? `SEM:${line}` : null;
  } catch {
    return null;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left, rounded up ("16 jours" until the last day, then "1 jour"). */
export function daysLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / DAY_MS));
}

/** Share of the validity still left, 0–1 (for the bar); null without a start. */
export function shareLeft(s: TicketSummary, now: number): number | null {
  if (s.startsAt === null || s.endsAt === null || s.endsAt <= s.startsAt) return null;
  return Math.min(1, Math.max(0, (s.endsAt - now) / (s.endsAt - s.startsAt)));
}

const RANK: Record<TicketStatus, number> = { riding: 0, valid: 1, notStarted: 2, expired: 3 };

/**
 * Usable tickets first (the one being ridden on top), expired last. Usable: soonest end first;
 * expired: most recently ended first.
 */
export function sortTickets(list: TicketSummary[]): TicketSummary[] {
  return [...list].sort((a, b) => {
    const byStatus = RANK[a.status] - RANK[b.status];
    if (byStatus !== 0) return byStatus;
    if (a.status === "expired") return (b.endsAt ?? 0) - (a.endsAt ?? 0);
    return (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity);
  });
}
