/**
 * Motion rules, for animations run from JS. Same values
 * as the CSS tokens `--dur-*` / `--ease-*` in src/styles/tokens.css: change both together.
 */
export const DUR = { quick: 150, normal: 250, sheet: 560, hold: 100 } as const;
export const EASE = {
  out: "cubic-bezier(0.2, 1, 0.3, 1)",
  spring: "cubic-bezier(0.2, 1.4, 0.3, 1)",
  in: "cubic-bezier(0.5, 0, 0.9, 0.5)",
} as const;
