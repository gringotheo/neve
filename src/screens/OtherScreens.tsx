import { useTranslation } from "react-i18next";
import { usePageSetup } from "../hooks/usePageSetup";
import { ChevronIcon } from "../components/Icons";
import { ListGroup, ListRow } from "../components/ListGroup";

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
      <ListGroup>
        <ListRow title={t("notFound.back")} to="/" trailing={<ChevronIcon size={16} />} />
      </ListGroup>
    </div>
  );
}
