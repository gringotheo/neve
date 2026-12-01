import { POI_COLORS, POI_GLYPHS, type GlyphKey } from "../lib/poiGlyphs";

/** A service layer's tile (same shapes and colour as its pin on the map). Decorative. */
export function PoiTile({ kind, size = 30 }: { kind: GlyphKey; size?: number }) {
  return (
    <span className="poi-tile" style={{ width: size, height: size, background: POI_COLORS[kind] }} aria-hidden="true">
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" focusable="false">
        {POI_GLYPHS[kind].map((part, i) => (
          <g key={i} transform={part.at ? `translate(${part.at[0]} ${part.at[1]}) scale(${part.at[2]})` : undefined}>
            {part.stroke ? (
              <path d={part.d} fill="none" stroke="#fff" strokeWidth={part.stroke} strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <path d={part.d} fill="#fff" />
            )}
          </g>
        ))}
      </svg>
    </span>
  );
}
