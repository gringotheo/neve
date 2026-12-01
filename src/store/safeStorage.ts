import { createJSONStorage } from "zustand/middleware";

// Stored on the device only (privacy-first: nothing leaves the phone).
// Storage can be unavailable (private mode); the app then just uses defaults.
export const safeStorage = createJSONStorage(() => {
  try {
    const probe = "__m_alt_probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
  }
});
