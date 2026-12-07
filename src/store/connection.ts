import { create } from "zustand";

const LIVE_AT_KEY = "m_alt_live_at";

function readLiveAt(): number | null {
  try {
    const v = Number(localStorage.getItem(LIVE_AT_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function writeLiveAt(at: number): void {
  try {
    localStorage.setItem(LIVE_AT_KEY, String(at));
  } catch {
    // storage blocked: the time just isn't kept between visits
  }
}

interface ConnectionState {
  /** No answer from M's network right now: the app shows saved data. */
  offline: boolean;
  /** When M last answered over the network (ms), kept between visits: "Données de 14:32". */
  liveAt: number | null;
}

export const useConnection = create<ConnectionState>()(() => ({
  offline: typeof navigator !== "undefined" && navigator.onLine === false,
  liveAt: readLiveAt(),
}));

/** M answered over the network. Written at most every 10 s (answers come in bursts). */
export function noteLiveAnswer(now = Date.now()): void {
  const { offline, liveAt } = useConnection.getState();
  if (!offline && liveAt !== null && now - liveAt < 10_000) return;
  useConnection.setState({ offline: false, liveAt: now });
  writeLiveAt(now);
}

/** A request got no answer, or the answer came from the saved copy. */
export function noteNoNetwork(): void {
  if (!useConnection.getState().offline) useConnection.setState({ offline: true });
}

if (typeof window !== "undefined") window.addEventListener("offline", noteNoNetwork);
