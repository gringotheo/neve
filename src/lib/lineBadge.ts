/**
 * Line badge geometry, reproducing the deployed pass.mobilites-m.fr logic
 * (m-logo-lines). Reimplemented from its documented behaviour, not copied:
 * M's m-ui library is AGPL-3.0.
 *
 *  - default box 40×40; rectangle 60×40 (width = 1.5 × height)
 *  - corners: circle 50 %, rounded/rectangle 8 px at 40 px (20 % of height), square 0
 *  - text: Arial bold, centred, x=51 % y=50 % dy=.34em
 *  - font-size = min(0.1·(w − 0.23w)/len, 0.05·(h − 0.23h)) em, em = 16 px
 */
export type LineShape = "circle" | "rounded" | "rectangle" | "square";

export interface BadgeGeometry {
  width: number;
  height: number;
  fontSize: number;
  radius: number;
}

const EM = 16;
const PADDING = 0.23;

export function lineBadgeGeometry(name: string, shape: LineShape, height = 40): BadgeGeometry {
  const width = shape === "rectangle" ? height * 1.5 : height;
  const len = Math.max(1, name.length);
  const byWidth = ((width - width * PADDING) / len) * 0.1;
  const byHeight = 0.05 * (height - height * PADDING);
  const fontSize = Math.min(byWidth, byHeight) * EM;
  const radius = shape === "circle" ? height / 2 : shape === "square" ? 0 : height * 0.2;
  return { width, height, fontSize, radius };
}

/**
 * Text shown in the badge, as on the official app:
 * SNCF trains read "TER"; tram relief buses (type NAVETTE) show their last letter.
 * **SNCF coaches** (mode BUS: E01 "RE Chamonix / Grenoble", P64…) show their own number
 *: four "TER" logos at Grenoble-Victor-Hugo could not be told apart.
 */
export function badgeText(shortName: string, network?: string, type?: string, mode?: string): string {
  if (network === "SNC") return mode === "BUS" ? shortName : "TER";
  if (type === "NAVETTE") return shortName.slice(-1);
  return shortName;
}
