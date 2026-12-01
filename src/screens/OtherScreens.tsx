import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { usePageSetup } from "../hooks/usePageSetup";
import { ChevronIcon } from "../components/Icons";

export function NotFoundScreen() {
  const { t } = useTranslation();
  usePageSetup(t("notFound.title"));
  return (
    <div className="screen">
      <header className="screen-header">
        <h1 tabIndex={-1}>
          {t("notFound.title")}
        </h1>
      </header>
      <Link to="/" className="list-row">
        <span className="list-row-label">{t("notFound.back")}</span>
        <ChevronIcon size={18} />
      </Link>
    </div>
  );
}
