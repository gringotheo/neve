import { useEffect } from "react";
import { setClockStyle } from "../lib/clockStyle";
import { useSettings } from "../store/settings";

// Névé `--bg` of each theme (the dark one was the pre-Névé #17212a).
const THEME_COLOR = { light: "#f3f6f6", dark: "#0e1819" } as const;

/** Applies the stored theme and language to <html> and the browser UI colour. */
export function useApplySettings(): void {
  const theme = useSettings((s) => s.theme);
  const language = useSettings((s) => s.language);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);

    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const update = () => {
      const dark = theme === "dark" || (theme === "system" && !!media?.matches);
      let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!meta) {
        meta = document.createElement("meta");
        meta.name = "theme-color";
        document.head.appendChild(meta);
      }
      meta.content = dark ? THEME_COLOR.dark : THEME_COLOR.light;
      setClockStyle(dark);
    };
    update();
    media?.addEventListener?.("change", update);
    return () => media?.removeEventListener?.("change", update);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
}
