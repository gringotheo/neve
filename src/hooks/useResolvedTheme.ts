import { useEffect, useState } from "react";
import { useSettings } from "../store/settings";

const query = "(prefers-color-scheme: dark)";

/** The theme actually on screen: the user's choice, or the device's when "system". */
export function useResolvedTheme(): "light" | "dark" {
  const choice = useSettings((s) => s.theme);
  const [systemDark, setSystemDark] = useState(() => !!window.matchMedia?.(query).matches);

  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  if (choice === "system") return systemDark ? "dark" : "light";
  return choice;
}
