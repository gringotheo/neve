import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/** "ven. 5 déc." (`day`), "5 nov. 2026" (`date`, purchases and documents) in the app's language. */
export function useDayFormat() {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const day = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short" });
    const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", year: "numeric" });
    const time = new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit" });
    return { day: (ms: number) => day.format(ms), date: (ms: number) => date.format(ms), time: (ms: number) => time.format(ms) };
  }, [i18n.language]);
}
