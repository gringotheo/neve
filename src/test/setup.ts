import "@testing-library/jest-dom/vitest";
import * as axeMatchers from "vitest-axe/matchers";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import i18n from "../i18n";
import { useSettings } from "../store/settings";
import { forgetSheetHeight } from "../store/sheetHeight";
import { useConnection } from "../store/connection";

expect.extend(axeMatchers);

// jsdom has no matchMedia; the theme hook listens to prefers-color-scheme.
if (!window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

// Every test starts in French, system theme, with nothing left over on <html>.
// No real network in unit tests: a test that needs data stubs fetch itself.
beforeEach(async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("network disabled in unit tests")))
  );
  localStorage.clear();
  forgetSheetHeight();
  useSettings.setState({ theme: "system", language: "fr" });
  useConnection.setState({ offline: false, liveAt: null });
  await i18n.changeLanguage("fr");
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.lang = "fr";
});

afterEach(() => cleanup());
