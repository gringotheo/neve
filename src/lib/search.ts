import type { Cluster, Route } from "../api/types";
import { compareRoutes } from "./lineGroups";

/**
 * Search folding, one character at a time so positions stay the same as in the
 * original text (used to bold the matched letters): "É" → "e", "–" → " ".
 */
function foldChar(c: string): string {
  const f = c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (f.length !== 1) return c.toLowerCase().charAt(0) || " ";
  return /[\p{L}\p{N}]/u.test(f) ? f : " ";
}

export function fold(text: string): string {
  return Array.from(text, foldChar).join("");
}

// Short forms people type: "st bruno" finds "Saint-Bruno".
const SHORT_FORMS: Record<string, string> = { st: "saint", ste: "sainte", av: "avenue", bd: "boulevard" };

/** Query words: "  Vict  hu " → ["vict", "hu"]. */
export function queryWords(query: string): string[] {
  return fold(query)
    .split(" ")
    .filter(Boolean)
    .map((w) => SHORT_FORMS[w] ?? w);
}

const ARTICLES = new Set(["le", "la", "les", "l"]);

/** TAG (Grenoble's main network, codes "SEM:…") before another network's stop of the same place. */
const tagRank = (stop: Cluster) => (stop.code.startsWith("SEM:") ? 0 : 1);

/** Grenoble's own network area first, then the other named areas, then the rest. */
function areaRank(stop: Cluster): number {
  return stop.epci === "LaMetro" ? 0 : stop.epci ? 1 : 2;
}

interface Word {
  start: number;
  text: string;
}

function words(folded: string): Word[] {
  const out: Word[] = [];
  const re = /\S+/g;
  for (let m = re.exec(folded); m; m = re.exec(folded)) out.push({ start: m.index, text: m[0] });
  return out;
}

/** [start, end) ranges of `text` to show in bold. */
export type Range = [number, number];

/**
 * Every query word must start a word of `text` (or of `extra`, e.g. the town).
 * Returns the bold ranges in `text`, or null when it doesn't match.
 */
export function matchWords(text: string, q: string[], extra = ""): Range[] | null {
  const own = words(fold(text));
  const other = words(fold(extra));
  const ranges: Range[] = [];
  for (const w of q) {
    const hit = own.find((x) => x.text.startsWith(w));
    if (hit) ranges.push([hit.start, hit.start + w.length]);
    else if (!other.some((x) => x.text.startsWith(w))) return null;
  }
  return ranges;
}

export interface StopResult {
  stop: Cluster;
  ranges: Range[];
}

export interface LineResult {
  route: Route;
  ranges: Range[];
}

/**
 * Stops whose name (or town) starts words with every query word. Hidden
 * duplicates (the same stop in another network, `visible: false`) are skipped.
 * Best first: name starts with the query, then a word of the name, then only the
 * town; within that, the Grenoble area first, then fewer letters, then A→Z.
 */
export function searchStops(stops: Cluster[], query: string, limit = 8): StopResult[] {
  const q = queryWords(query);
  if (!q.length) return [];
  const seen = new Set<string>();
  const hits: (StopResult & { score: number })[] = [];
  for (const stop of stops) {
    if (stop.visible === false) continue;
    const key = `${stop.name}|${stop.city}`;
    if (seen.has(key)) continue;
    const ranges = matchWords(stop.name, q, stop.city);
    if (!ranges) continue;
    seen.add(key);
    // Spaces collapsed: "Vallier – Catane" folds to "vallier   catane" and must still start with "vallier catane".
    const score = fold(stop.name).replace(/\s+/g, " ").trim().startsWith(q.join(" ")) ? 0 : ranges.length ? 1 : 2;
    hits.push({ stop, ranges, score });
  }
  // Twins (M lists some places once per network: "Verdun – Préfecture" TAG with trams,
  // "Verdun - Préfecture" with C9) differ only by punctuation, case or an article: compare on the
  // bare words so they sit together, then TAG first (the hyphen used to
  // put the C9-only stop first).
  const bare = (name: string) =>
    fold(name)
      .split(" ")
      .filter((w) => w && !ARTICLES.has(w))
      .join(" ");
  return hits
    .sort(
      (a, b) =>
        a.score - b.score ||
        areaRank(a.stop) - areaRank(b.stop) ||
        bare(a.stop.name).length - bare(b.stop.name).length ||
        bare(a.stop.name).localeCompare(bare(b.stop.name), "fr") ||
        a.stop.city.localeCompare(b.stop.city, "fr") ||
        tagRank(a.stop) - tagRank(b.stop) ||
        a.stop.name.localeCompare(b.stop.name, "fr")
    )
    .slice(0, limit)
    .map(({ stop, ranges }) => ({ stop, ranges }));
}

/**
 * Lines by number ("c3", "a") or by the names in their long name ("vict" finds
 * C3 "Grenoble Victor Hugo / Échirolles…"). Exact number first, then number
 * prefix, then name matches; trams before Chrono before buses.
 */
export function searchLines(routes: Route[], query: string, limit = 6): LineResult[] {
  const q = queryWords(query);
  if (!q.length) return [];
  const whole = q.join("");
  const seen = new Set<string>();
  const hits: (LineResult & { score: number })[] = [];
  for (const route of routes) {
    if (seen.has(route.id)) continue;
    const number = fold(route.shortName).replace(/ /g, "");
    let score: number | null = null;
    let ranges: Range[] = [];
    if (number === whole) score = 0;
    else if (q.length === 1 && number.startsWith(whole)) score = 1;
    else {
      const r = matchWords(route.longName, q);
      if (r) {
        score = 2;
        ranges = r;
      }
    }
    if (score === null) continue;
    seen.add(route.id);
    hits.push({ route, ranges, score });
  }
  return hits
    .sort((a, b) => a.score - b.score || compareRoutes(a.route, b.route))
    .slice(0, limit)
    .map(({ route, ranges }) => ({ route, ranges }));
}

/** Split `text` into plain and bold parts for display. */
export function highlight(text: string, ranges: Range[]): { text: string; bold: boolean }[] {
  const marks = new Array<boolean>(text.length).fill(false);
  for (const [s, e] of ranges) for (let i = s; i < e && i < text.length; i++) marks[i] = true;
  const parts: { text: string; bold: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.bold === marks[i]) last.text += text[i];
    else parts.push({ text: text[i], bold: marks[i] });
  }
  return parts;
}
