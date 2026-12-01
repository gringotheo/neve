import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { usePageSetup } from "../hooks/usePageSetup";
import { BackIcon, CheckIcon, ChevronIcon, MoonIcon, PhoneIcon, SunIcon } from "../components/Icons";
import { ListGroup, ListRow } from "../components/ListGroup";
import { SegmentedControl } from "../components/SegmentedControl";
import { useSettings, type Language, type ThemeChoice } from "../store/settings";

// Language names are written in their own language, so anyone can find theirs.
const LANGUAGE_NAMES: { value: Language; label: string }[] = [
  { value: "fr", label: "Français" },
  { value: "en", label: "English" },
];

/**
 * ‹ + title on one row, the same ‹ as a stop's or a line's header (the title sat under a round arrow of its own style). Shared by the sub-pages.
 */
function SettingsHeader({ title, back, backLabel }: { title: string; back: string; backLabel: string }) {
  return (
    <header className="settings-header">
      <Link to={back} className="icon-button" aria-label={backLabel}>
        <BackIcon size={20} />
      </Link>
      <h1 tabIndex={-1}>{title}</h1>
    </header>
  );
}

function Section({ title, children }: { title: string; children: (headingId: string) => ReactNode }) {
  const id = useId();
  return (
    <section className="settings-section" aria-labelledby={id}>
      <h2 id={id} className="settings-section-title">
        {title}
      </h2>
      {children(id)}
    </section>
  );
}

export function SettingsScreen() {
  const { t } = useTranslation();
  usePageSetup(t("settings.title"));
  const { theme, language, setTheme, setLanguage } = useSettings();
  const noteId = useId();

  return (
    <div className="screen settings">
      <SettingsHeader title={t("settings.title")} back="/" backLabel={t("settings.back")} />

      <Section title={t("settings.theme")}>
        {(headingId) => (
          <>
            <SegmentedControl<ThemeChoice>
              label={t("settings.theme")}
              labelledBy={headingId}
              describedBy={noteId}
              value={theme}
              onChange={setTheme}
              options={[
                { value: "system", label: t("settings.themeSystem"), icon: <PhoneIcon size={20} /> },
                { value: "light", label: t("settings.themeLight"), icon: <SunIcon size={20} /> },
                { value: "dark", label: t("settings.themeDark"), icon: <MoonIcon size={20} /> },
              ]}
            />
            <p id={noteId} className="settings-note">
              {t("settings.themeNote")}
            </p>
          </>
        )}
      </Section>

      <Section title={t("settings.language")}>
        {(headingId) => (
          <ListGroup role="radiogroup" labelledBy={headingId}>
            {LANGUAGE_NAMES.map(({ value, label }) => (
              <ListRow
                key={value}
                title={<span lang={value}>{label}</span>}
                onClick={() => setLanguage(value)}
                buttonProps={{ role: "radio", "aria-checked": language === value }}
                trailing={language === value ? <CheckIcon size={20} /> : undefined}
              />
            ))}
          </ListGroup>
        )}
      </Section>

      <Section title={t("settings.about")}>
        {() => (
          <ListGroup>
            <ListRow
              title={t("settings.privacy")}
              to="/reglages/confidentialite"
              trailing={
                <>
                  {t("settings.privacyValue")}
                  <ChevronIcon size={16} />
                </>
              }
            />
            <ListRow title={t("settings.sources")} to="/reglages/sources" trailing={<ChevronIcon size={16} />} />
            <ListRow title={t("settings.version")} trailing={__APP_VERSION__} />
          </ListGroup>
        )}
      </Section>
    </div>
  );
}

export function PrivacyScreen() {
  const { t } = useTranslation();
  usePageSetup(t("privacy.title"));
  const points = ["noAccount", "noTracking", "onDevice", "location", "network"] as const;
  return (
    <div className="screen settings">
      <SettingsHeader title={t("privacy.title")} back="/reglages" backLabel={t("settings.back")} />
      <ul className="info-card">
        {points.map((key) => (
          <li key={key}>{t(`privacy.${key}`)}</li>
        ))}
      </ul>
    </div>
  );
}

export function SourcesScreen() {
  const { t } = useTranslation();
  usePageSetup(t("sources.title"));
  return (
    <div className="screen settings">
      <SettingsHeader title={t("sources.title")} back="/reglages" backLabel={t("settings.back")} />
      <div className="info-card">
        <h2>{t("sources.transit")}</h2>
        <p>{t("sources.transitBody")}</p>
        <h2>{t("sources.map")}</h2>
        <p>{t("sources.mapBody")}</p>
      </div>
      <p className="settings-note">{t("sources.note")}</p>
    </div>
  );
}
