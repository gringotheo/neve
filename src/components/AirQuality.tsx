import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAir } from "../hooks/useAir";
import { textOn, type AirDay } from "../lib/air";
import { ChevronIcon } from "./Icons";
import { ModalSheet } from "./ModalSheet";

/**
 * Air quality on the home sheet: one row with today's
 * level for Grenoble, opening a sheet with the next days, Atmo's comment, the main pollutants and
 * its advice. Atmo's words are French only: French shows them as sent, English names the level by
 * its number (Atmo's 1–7 scale). Nothing shown while M has no answer (no empty box on home).
 */
export function AirRow() {
  const { t, i18n } = useTranslation();
  const air = useAir();
  const [open, setOpen] = useState(false);
  const a = air.data;
  if (!a) return null;
  const en = i18n.language.startsWith("en");
  const level = (d: AirDay) => (en ? t(`air.level.${d.index}`, { defaultValue: d.label }) : d.label);
  const [today, tomorrow] = a.days;
  const town = a.town ?? t("air.defaultTown");

  return (
    <>
      <button type="button" className="air-row" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span className="air-dot" style={{ background: today.color, color: textOn(today.color) }} aria-hidden="true">
          {today.index}
        </span>
        <span className="air-row-text">
          <strong>{t("air.row", { level: level(today) })}</strong>
          {/* Tomorrow's level: the town is always Grenoble, so it isn't repeated here. */}
          {tomorrow && <span className="muted">{t("air.rowSub", { level: level(tomorrow) })}</span>}
        </span>
        <ChevronIcon size={18} />
      </button>
      <ModalSheet open={open} onClose={() => setOpen(false)} title={t("air.title")} closeLabel={t("air.close")} focusableBody>
        {/* Canvas AqSheet: equal days, the forecast folded, the same grey
            titles + white lists as Réglages, the source at the bottom. */}
        <div className="air-sheet">
          <ul className="air-days">
            {a.days.map((d, i) => (
              <li key={d.date} style={{ background: d.color, color: textOn(d.color) }}>
                <span className="air-day-name">{dayName(d.date, i)}</span>
                <strong>{level(d)}</strong>
              </li>
            ))}
          </ul>
          {a.comment && <Forecast text={a.comment} />}
          {a.pollutants.length > 0 && (
            <AirSection title={t("air.pollutants")}>
              <li className="air-item">{a.pollutants.join(", ")}</li>
            </AirSection>
          )}
          {a.advice.length > 0 && (
            <AirSection title={t("air.advice")}>
              {a.advice.map((r) => (
                <li key={r.category} className="air-item" lang="fr">
                  <span className="air-item-label">{r.category}</span>
                  {r.text}
                </li>
              ))}
            </AirSection>
          )}
          <p className="settings-note air-source">{t("air.source", { town })}</p>
        </div>
      </ModalSheet>
    </>
  );

  /** "Aujourd'hui", "Demain", then the weekday. */
  function dayName(date: string, i: number) {
    if (i === 0) return t("air.today");
    if (i === 1) return t("air.tomorrow");
    const name = new Intl.DateTimeFormat(en ? "en-GB" : "fr-FR", { weekday: "long", timeZone: "Europe/Paris" }).format(
      new Date(`${date}T12:00:00Z`)
    );
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
}

/** A grey title over a white list (the Réglages look). */
function AirSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="air-section" aria-labelledby={id}>
      <h3 className="settings-section-title" id={id}>
        {title}
      </h3>
      <ul className="list-group air-list">{children}</ul>
    </section>
  );
}

/** Atmo's forecast, folded to 3 lines with "Lire plus" when it is longer. */
function Forecast({ text }: { text: string }) {
  const { t } = useTranslation();
  const id = useId();
  const textId = useId();
  const p = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = p.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);
  return (
    <section className="air-section" aria-labelledby={id}>
      <h3 className="settings-section-title" id={id}>
        {t("air.forecast")}
      </h3>
      <div className="air-card">
        <p ref={p} id={textId} className="air-comment" lang="fr" data-folded={!open || undefined}>
          {text}
        </p>
        {(long || open) && (
          <button type="button" className="air-more" aria-expanded={open} aria-controls={textId} onClick={() => setOpen((o) => !o)}>
            {t(open ? "air.less" : "air.more")}
          </button>
        )}
      </div>
    </section>
  );
}
