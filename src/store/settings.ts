import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "./safeStorage";

export type ThemeChoice = "system" | "light" | "dark";
export type Language = "fr" | "en";

export const LANGUAGES: Language[] = ["fr", "en"];

/** French unless the device is set to English. */
export function detectLanguage(): Language {
  try {
    return navigator.language?.toLowerCase().startsWith("en") ? "en" : "fr";
  } catch {
    return "fr";
  }
}

interface SettingsState {
  theme: ThemeChoice;
  language: Language;
  setTheme: (theme: ThemeChoice) => void;
  setLanguage: (language: Language) => void;
}



export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: "system",
      language: detectLanguage(),
      setTheme: (theme) => set({ theme }),
      setLanguage: (language) => set({ language }),
    }),
    { name: "m_alt_settings", storage: safeStorage }
  )
);
