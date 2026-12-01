import { configureAxe } from "vitest-axe";

/**
 * axe for unit tests. jsdom cannot paint, so colour contrast can't be measured
 * here: that rule is off in unit tests and checked in a real browser instead
 * (Playwright end-to-end tests). Every other rule stays on.
 */
export const axe = configureAxe({
  rules: { "color-contrast": { enabled: false } },
});
