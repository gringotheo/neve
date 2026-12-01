import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/** Sets the browser tab title for the current screen. */
export function usePageSetup(title: string): void {
  const { t } = useTranslation();
  useEffect(() => {
    document.title = `${title} · ${t("app.name")}`;
  }, [title, t]);
}
