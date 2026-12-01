/** Human ETA: "now", "3 min", "12 min", or clock time if far out. */
export function formatEta(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min <= 0) return "à quai";
  if (min < 60) return `${min} min`;
  const d = new Date(Date.now() + seconds * 1000);
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

export function formatDelay(seconds: number): string | null {
  if (!seconds) return null;
  const min = Math.round(seconds / 60);
  if (min === 0) return null;
  return min > 0 ? `+${min} min` : `${min} min`;
}

export function occupancyLabel(o?: string): { label: string; level: number } | null {
  if (!o) return null;
  const map: Record<string, number> = { Faible: 1, Moyenne: 2, Forte: 3 };
  return { label: o, level: map[o] ?? 0 };
}

export function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, "0")}`;
}
