import type { AirAnswer } from "../api/types";

/**
 * Air quality: Atmo Auvergne-Rhône-Alpes via M's API, for Grenoble
 * (INSEE 38185, M's own default: no location asked). M's words and colours as sent.
 */
export const AIR_INSEE = "38185";

export interface AirDay {
  /** "2026-11-19". */
  date: string;
  index: number;
  /** "Moyen", as sent. */
  label: string;
  /** Atmo's colour for that level. */
  color: string;
}

export interface AirSummary {
  town: string | null;
  days: AirDay[];
  comment: string | null;
  /** ["O3", "NO2"], as sent. */
  pollutants: string[];
  /** Atmo's advice for today's level. */
  advice: { category: string; text: string }[];
}

const COLOR = /^#[0-9a-f]{6}$/i;

export function summarizeAir(a: AirAnswer | undefined): AirSummary | null {
  const days = (a?.indices ?? [])
    .filter((i) => typeof i.indice === "number" && i.indice > 0 && i.qualificatif && i.date_echeance)
    .sort((x, y) => x.echeance - y.echeance)
    .map((i) => ({
      date: i.date_echeance,
      index: i.indice,
      label: i.qualificatif,
      color: COLOR.test(i.couleur_html) ? i.couleur_html : "#dddddd",
    }));
  if (!a || days.length === 0) return null;
  const today = a.indices.find((i) => i.date_echeance === days[0].date);
  const def = a.definitions?.find((d) => d.indice === days[0].index);
  return {
    town: today?.commune_nom ?? null,
    days,
    comment: a.commentaire?.replace(/\s+/g, " ").trim() || null,
    pollutants: today?.polluants_majoritaires ?? [],
    advice: (def?.recommandations ?? [])
      .filter((r) => r.categorie && r.texte)
      // "Conseil du jour" changes daily; the rest is the advice for the level.
      .map((r) => ({ category: r.categorie.replace(/\s+/g, " ").trim(), text: r.texte.replace(/\s+/g, " ").trim() })),
  };
}

/**
 * Dark text on Atmo's light colours, white on its dark ones (5 Très mauvais #960032 and up), so
 * the level always reads (WCAG contrast of the two, the better one wins).
 */
export function textOn(hex: string): "#16323a" | "#ffffff" {
  const lum = (h: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const bg = lum(hex);
  const contrast = (fg: number) => (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
  return contrast(lum("#16323a")) >= contrast(1) ? "#16323a" : "#ffffff";
}
