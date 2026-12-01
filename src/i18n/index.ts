import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { fr } from "./fr";
import { en } from "./en";
import { useSettings } from "../store/settings";

void i18n.use(initReactI18next).init({
  resources: {
    fr: { translation: fr },
    en: { translation: en },
  },
  lng: useSettings.getState().language,
  fallbackLng: "fr",
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});

// Keep i18n in sync with the stored setting.
useSettings.subscribe((state, prev) => {
  if (state.language !== prev.language) void i18n.changeLanguage(state.language);
});

export default i18n;
