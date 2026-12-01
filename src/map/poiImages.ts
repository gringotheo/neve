import type { Map as MlMap } from "maplibre-gl";
import { PIN_ICONS, type PoiKind } from "../lib/poi";
import { POI_COLORS, POI_GLYPHS, type GlyphKey } from "../lib/poiGlyphs";

/**
 * Map images for the Service pins, drawn on a canvas at 2× (sharp on phones):
 * `poi-<icon>`: a 30 px tile (26 px in the layer colour inside a 2 px ring);
 * `poi-live-<kind>-<n>`: the layer's tile on a white pill with the live number and a green dot
 * (car parks' free places, Citiz's free cars), drawn whole for each number (MapLibre's stretching
 * squashed the P and overlapped the text), as soon as the data arrives.
 */
const R = 2; // pixel ratio
const TILE = 30;

export interface PinColors {
  ring: string;
  pill: string;
  live: string;
  /** Border of the selected pin (its card is open): the app's accent. */
  selected: string;
}

/** Selected pins (`…-sel`): a 3 px accent ring around the white one (border A). */
const SEL = 3;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTile(ctx: CanvasRenderingContext2D, kind: GlyphKey, x: number, y: number, size: number) {
  ctx.fillStyle = POI_COLORS[kind];
  roundRect(ctx, x, y, size, size, size * 0.3);
  ctx.fill();
  const g = size * 0.62;
  ctx.save();
  ctx.translate(x + (size - g) / 2, y + (size - g) / 2);
  ctx.scale(g / 24, g / 24);
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ffffff";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const part of POI_GLYPHS[kind]) {
    const path = new Path2D(part.d);
    ctx.save();
    if (part.at) {
      ctx.translate(part.at[0], part.at[1]);
      ctx.scale(part.at[2], part.at[2]);
    }
    if (part.stroke) {
      ctx.lineWidth = part.stroke;
      ctx.stroke(path);
    } else ctx.fill(path);
    ctx.restore();
  }
  ctx.restore();
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w * R;
  c.height = h * R;
  const ctx = c.getContext("2d")!;
  ctx.scale(R, R);
  return { c, ctx };
}

function put(map: MlMap, id: string, img: ImageData, options: Parameters<MlMap["addImage"]>[2] = {}) {
  if (map.hasImage(id)) map.removeImage(id);
  map.addImage(id, img, { pixelRatio: R, ...options });
}

/** Adds (or replaces, on a theme change) every pin image. */
export function addPoiImages(map: MlMap, colors: PinColors) {
  for (const kind of PIN_ICONS) {
    const { c, ctx } = canvas(TILE, TILE);
    ctx.fillStyle = colors.ring;
    roundRect(ctx, 0, 0, TILE, TILE, 10);
    ctx.fill();
    drawTile(ctx, kind, 2, 2, TILE - 4);
    put(map, `poi-${kind}`, ctx.getImageData(0, 0, c.width, c.height));
    const S = TILE + 2 * SEL;
    const sel = canvas(S, S);
    sel.ctx.fillStyle = colors.selected;
    roundRect(sel.ctx, 0, 0, S, S, 12);
    sel.ctx.fill();
    sel.ctx.fillStyle = colors.ring;
    roundRect(sel.ctx, SEL, SEL, TILE, TILE, 10);
    sel.ctx.fill();
    drawTile(sel.ctx, kind, SEL + 2, SEL + 2, TILE - 4);
    put(map, `poi-${kind}-sel`, sel.ctx.getImageData(0, 0, sel.c.width, sel.c.height));
  }
}

export const LIVE_PIN_PREFIX = "poi-live-";

/** "poi-live-citiz-3" for a pin with kind "citiz" and label "3". */
export const livePinId = (kind: PoiKind, label: string) => `${LIVE_PIN_PREFIX}${kind}-${label}`;
const FONT = '800 14px "Manrope Variable", Manrope, system-ui, sans-serif';

/**
 * The live pill for one number: [tile][8][389][6][●][9], and its selected twin (`…-sel`, same
 * pill inside a 3 px accent border). "0" (no free Citiz car) is written faded.
 */
export function addLivePin(map: MlMap, id: string, colors: PinColors & { text: string }) {
  const rest = id.slice(LIVE_PIN_PREFIX.length);
  const dash = rest.lastIndexOf("-");
  const kind = rest.slice(0, dash) as PoiKind;
  const label = rest.slice(dash + 1);
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = FONT;
  const textW = Math.ceil(probe.measureText(label).width);
  const W = 2 + 26 + 8 + textW + 6 + 7 + 9;
  for (const selected of [false, true]) {
    const pad = selected ? SEL : 0;
    const { c, ctx } = canvas(W + 2 * pad, TILE + 2 * pad);
    if (selected) {
      ctx.fillStyle = colors.selected;
      roundRect(ctx, 0, 0, W + 2 * pad, TILE + 2 * pad, 12);
      ctx.fill();
    }
    ctx.translate(pad, pad);
    // Same 2 px ring as every tile (border A), then the pill inside it.
    ctx.fillStyle = colors.ring;
    roundRect(ctx, 0, 0, W, TILE, 10);
    ctx.fill();
    ctx.fillStyle = colors.pill;
    roundRect(ctx, 2, 2, W - 4, TILE - 4, 8);
    ctx.fill();
    drawTile(ctx, kind, 2, 2, TILE - 4);
    ctx.font = FONT;
    ctx.fillStyle = colors.text;
    ctx.globalAlpha = label === "0" ? 0.55 : 1;
    ctx.textBaseline = "middle";
    ctx.fillText(label, 36, TILE / 2 + 1);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.live;
    ctx.beginPath();
    ctx.arc(36 + textW + 6 + 3.5, TILE / 2, 3.5, 0, Math.PI * 2);
    ctx.fill();
    put(map, selected ? `${id}-sel` : id, ctx.getImageData(0, 0, c.width, c.height));
  }
}
