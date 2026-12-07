import { useTranslation } from "react-i18next";
import { useConnection } from "../store/connection";
import { savedWhen } from "../lib/savedAt";
import { OfflineIcon } from "./Icons";

/** Over the map, between ⚙ and the map buttons: no network, and how old the data shown is. */
export function OfflinePill() {
  const { t, i18n } = useTranslation();
  const offline = useConnection((s) => s.offline);
  const liveAt = useConnection((s) => s.liveAt);
  if (!offline) return null;
  const when = liveAt === null ? null : savedWhen(liveAt, Date.now(), i18n.language);
  return (
    <div className="offline-pill" role="status">
      <OfflineIcon size={20} />
      <span className="offline-pill-text">
        <strong>{t("map.offline")}</strong>
        {when && <span>{when.date ? t("map.offlineSinceDay", when) : t("map.offlineSince", when)}</span>}
      </span>
    </div>
  );
}
