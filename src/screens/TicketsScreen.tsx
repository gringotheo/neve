import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { SkeletonTicket } from "../components/Skeleton";
import { AccountRows, EditOnM, SignInScreen } from "./AccountScreens";
import { usePageSetup } from "../hooks/usePageSetup";
import { useSession } from "../hooks/useSession";
import { useTickets } from "../hooks/useTickets";
import { savedAtOf } from "../lib/savedCopy";
import { useConnection } from "../store/connection";
import { useNowSeconds } from "../hooks/useDepartures";
import { AuthError, handleCallback, login, logout } from "../auth/keycloak";
import { daysLeft, shareLeft, sortTickets, summarizeTicket, type TicketSummary } from "../lib/tickets";
import { Minutes, TicketLineBadge, TicketStatus } from "../components/TicketParts";
import { useDayFormat } from "../hooks/useDayFormat";
import { useFirstShow } from "../hooks/useFirstShow";
import { BackIcon, ExternalIcon, OfflineIcon } from "../components/Icons";
import { M_WALLET_URL } from "../config";


/**
 * The Compte tab (`/titres`, the address M's login returns to): sign in with the M account; signed
 * in, the tickets first (Valider stays one tap away), then the account rows.
 */
export function TicketsScreen() {
  const signedIn = useSession();
  const signingOut = useRef(false);

  // Signing out stays on the page, and its button is at the bottom: show the top of the new
  // content and focus its title, as after a navigation.
  useEffect(() => {
    if (signedIn || !signingOut.current) return;
    signingOut.current = false;
    const main = document.getElementById("main");
    if (!main) return;
    main.scrollTop = 0;
    main.querySelector<HTMLElement>("h1")?.focus();
  }, [signedIn]);

  if (!signedIn) return <SignInScreen />;
  return (
    <TicketList
      onSignOut={() => {
        signingOut.current = true;
        logout();
      }}
    />
  );
}

/** Tickets read from Airweb, summarised at `now` (ms), usable first. */
function useSummaries(): { list: TicketSummary[] | undefined; now: number; query: ReturnType<typeof useTickets> } {
  const query = useTickets();
  // The minutes of a trip in progress and the "riding" state follow the clock.
  const now = useNowSeconds(30_000) * 1000;
  const list = useMemo(
    () => (query.data ? sortTickets(query.data.map((tk) => summarizeTicket(tk, now))) : undefined),
    [query.data, now]
  );
  return { list, now, query };
}

function TicketList({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useTranslation();
  usePageSetup(t("account.title"));
  const { list, now, query } = useSummaries();
  // Offline, "Hors ligne" beside the title, whether the list was read back from the device or is
  // still in memory from before the network went. Once on the page: the account rows below say
  // nothing more, they are greyed.
  const offline = useConnection((st) => st.offline);
  // Cards cascade in the first time only; back from a ticket, they're just there.
  const cascade = useFirstShow("tickets");

  return (
    <div className="screen">
      <header className="screen-header">
        <h1 tabIndex={-1}>{t("account.title")}</h1>
      </header>
      <section className="settings-section" aria-labelledby="tickets-title">
        <div className="section-title-row">
          <h2 id="tickets-title" className="section-title">
            {t("tickets.title")}
          </h2>
          {(offline || savedAtOf(query.data) !== undefined) && <OfflineNote />}
        </div>
        {list === undefined ? (
          <TicketsLoadState error={query.isError} retry={() => void query.refetch()} />
        ) : list.length === 0 ? (
          <section className="empty-card">
            <p>{t("tickets.empty")}</p>
          </section>
        ) : (
          <ul className="ticket-list" data-cascade={cascade || undefined}>
            {list.map((s) => (
              <li key={s.id}>
                <TicketCard summary={s} now={now} />
              </li>
            ))}
          </ul>
        )}
        <p className="ticket-note">{t("tickets.buyNote")}</p>
      </section>
      <AccountRows />
      <EditOnM />
      <button type="button" className="text-button ticket-logout" onClick={onSignOut}>
        {t("tickets.logout")}
      </button>
    </div>
  );
}

/** "Hors ligne" beside "Mes titres", the one offline note of the page. */
function OfflineNote() {
  const { t } = useTranslation();
  return (
    <p className="offline-note saved-note" role="status">
      <OfflineIcon size={16} />
      <strong>{t("map.offline")}</strong>
    </p>
  );
}

function TicketsLoadState({ error, retry }: { error: boolean; retry: () => void }) {
  const { t } = useTranslation();
  if (!error) return <SkeletonTicket label={t("tickets.loading")} />;
  return (
    <section className="empty-card" aria-live="polite">
      <p>{t("tickets.error")}</p>
      <button type="button" className="text-button" onClick={retry}>
        {t("tickets.retry")}
      </button>
    </section>
  );
}

const ticketPath = (id: string) => `/titres/${encodeURIComponent(id)}`;

/** One ticket in the list: the whole card opens it; Valider / Contrôle sit above that link. */
function TicketCard({ summary: s, now }: { summary: TicketSummary; now: number }) {
  return (
    <article className="ticket-card" data-status={s.status}>
      <div className="ticket-head">
        <div className="ticket-title">
          <h3>
            <Link to={ticketPath(s.id)} className="ticket-link">
              {s.label}
            </Link>
          </h3>
          {s.network && <p className="ticket-sub">{s.network}</p>}
        </div>
        <TicketStatus summary={s} />
      </div>
      <TicketValidity summary={s} now={now} />
      {s.status === "riding" && s.rideEndsAt !== null ? (
        <RideLine rideEndsAt={s.rideEndsAt} now={now} />
      ) : (
        <LastValidation summary={s} />
      )}
      {s.status !== "expired" && <TicketActions riding={s.status === "riding"} label={s.label} />}
    </article>
  );
}

/** "Jusqu'au ven. 5 déc. · 16 jours" + bar, or "30 jours dès la première validation", or trips left. */
function TicketValidity({ summary: s, now }: { summary: TicketSummary; now: number }) {
  const { t } = useTranslation();
  const fmt = useDayFormat();
  const share = s.status === "expired" ? null : shareLeft(s, now);
  return (
    <>
      {s.endsAt !== null && (
        <div className="ticket-validity">
          <div className="ticket-row">
            <span className="ticket-row-label">{t("tickets.until")}</span>
            <span className="ticket-row-value">
              {fmt.day(s.endsAt)}
              {s.status !== "expired" && ` · ${t("tickets.daysLeft", { count: daysLeft(s.endsAt, now) })}`}
            </span>
          </div>
          {share !== null && (
            <div className="ticket-progress" aria-hidden="true">
              <span style={{ transform: `scaleX(${share})` }} />
            </div>
          )}
        </div>
      )}
      {s.status === "notStarted" && s.durationDays !== null && (
        <p className="ticket-sub">{t("tickets.startsOnFirst", { count: s.durationDays })}</p>
      )}
      {s.remainingPunches !== null && (
        <p className="ticket-sub">{t("tickets.tripsLeft", { count: s.remainingPunches })}</p>
      )}
    </>
  );
}

function LastValidation({ summary: s }: { summary: TicketSummary }) {
  const { t } = useTranslation();
  const fmt = useDayFormat();
  if (s.lastValidationAt === null) return null;
  return (
    <div className="ticket-last">
      <TicketLineBadge gtfsId={s.lastLineGtfsId} />
      <span>
        <span className="ticket-row-label">{t("tickets.lastValidation")}</span>
        <br />
        <strong>
          {t("tickets.dateAtTime", { date: fmt.day(s.lastValidationAt), time: fmt.time(s.lastValidationAt) })}
        </strong>
      </span>
    </div>
  );
}

/** Small line of a trip in progress in the list: "52′ restantes". */
function RideLine({ rideEndsAt, now }: { rideEndsAt: number; now: number }) {
  const { t } = useTranslation();
  return (
    <p className="ticket-ride-line">
      <Minutes value={Math.max(1, Math.ceil((rideEndsAt - now) / 60_000))} /> {t("tickets.minutesLeft")}
    </p>
  );
}

/**
 * Valider / Contrôle. Both actions are cryptographically signed by Airweb's own algorithm, which
 * we don't rebuild from compiled code (a wrong signature = a fine for the rider). Until Airweb
 * ships their real package, both open the official M wallet.
 */
function TicketActions({ riding, label, stacked = false }: { riding: boolean; label: string; stacked?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="ticket-actions-wrap">
      <div className="ticket-actions" data-stacked={stacked || undefined}>
        <OfficialAppLink className="primary-button" label={label}>
          {riding && stacked ? t("tickets.showControl") : t("tickets.validate")}
        </OfficialAppLink>
        <OfficialAppLink className="primary-button soft" label={label}>
          {riding && stacked ? t("tickets.validateTransfer") : t("tickets.control")}
        </OfficialAppLink>
      </div>
    </div>
  );
}

/** A ticket action that opens the official M wallet in a new tab (honest external-link styling). */
function OfficialAppLink({ className, label, children }: { className: string; label: string; children: string }) {
  const { t } = useTranslation();
  return (
    <a
      className={className}
      href={M_WALLET_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${children} · ${label} · ${t("tickets.opensApp")}`}
    >
      {children}
      <ExternalIcon size={16} />
    </a>
  );
}

/** `/titres/:id`: one ticket; a trip in progress on top, then its details. */
export function TicketDetailScreen() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const signedIn = useSession();
  const { list, now, query } = useSummaries();
  const s = list?.find((x) => x.id === id);
  usePageSetup(s?.label ?? t("tickets.title"));
  const fmt = useDayFormat();

  if (!signedIn) return <TicketsScreen />;

  return (
    <div className="screen">
      <header className="settings-header">
        <Link to="/titres" className="icon-button" aria-label={t("tickets.back")}>
          <BackIcon size={20} />
        </Link>
        <h1 tabIndex={-1}>{s?.label ?? t("tickets.title")}</h1>
      </header>
      {list === undefined ? (
        <TicketsLoadState error={query.isError} retry={() => void query.refetch()} />
      ) : !s ? (
        <section className="empty-card">
          <p>{t("tickets.gone")}</p>
        </section>
      ) : (
        <>
          {s.status === "riding" && s.rideEndsAt !== null && s.lastValidationAt !== null && (
            <section className="ticket-ride" aria-labelledby="ticket-ride-title">
              <div className="ticket-ride-head">
                <TicketLineBadge gtfsId={s.lastLineGtfsId} />
                <h2 id="ticket-ride-title">{t("tickets.status.riding")}</h2>
              </div>
              <p className="ticket-ride-left">
                <span className="ticket-ride-min">
                  <Minutes value={Math.max(1, Math.ceil((s.rideEndsAt - now) / 60_000))} />
                </span>{" "}
                {t("tickets.minutesLeft")}
              </p>
              <p className="ticket-ride-times">
                <span>{t("tickets.validatedAt", { time: fmt.time(s.lastValidationAt) })}</span>
                <span>{t("tickets.transfersUntil", { time: fmt.time(s.rideEndsAt) })}</span>
              </p>
            </section>
          )}
          {s.status !== "expired" && <TicketActions riding={s.status === "riding"} label={s.label} stacked />}
          <section className="ticket-card">
            {s.status !== "riding" && (
              <div className="ticket-head">
                <TicketStatus summary={s} />
              </div>
            )}
            <TicketValidity summary={s} now={now} />
            {s.status !== "riding" && <LastValidation summary={s} />}
            <dl className="ticket-facts">
              {s.network && (
                <div>
                  <dt>{t("tickets.network")}</dt>
                  <dd>{s.network}</dd>
                </div>
              )}
              {s.orderNumber && (
                <div>
                  <dt>{t("tickets.order")}</dt>
                  <dd className="tabular">{s.orderNumber}</dd>
                </div>
              )}
            </dl>
          </section>
        </>
      )}
    </div>
  );
}

/** `/titres/connexion`: M's login page sends the user back here with `?code=`. */
export function AuthCallbackScreen() {
  const { t } = useTranslation();
  usePageSetup(t("account.title"));
  const { search } = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState<"denied" | "failed" | null>(null);

  useEffect(() => {
    let live = true;
    handleCallback(search).then(
      () => live && navigate("/titres", { replace: true }),
      (e: unknown) => live && setError(e instanceof AuthError ? e.kind : "failed")
    );
    return () => {
      live = false;
    };
  }, [search, navigate]);

  return (
    <div className="screen">
      <header className="screen-header">
        <h1 tabIndex={-1}>{t("account.title")}</h1>
      </header>
      <section className="empty-card" aria-live="polite">
        {error === null ? (
          <p>{t("tickets.signingIn")}</p>
        ) : (
          <>
            <h2>{t(error === "denied" ? "tickets.denied" : "tickets.failed")}</h2>
            <button type="button" className="primary-button" onClick={login}>
              {t("tickets.retry")}
            </button>
            <Link to="/titres" replace className="text-button">
              {t("tickets.back")}
            </Link>
          </>
        )}
      </section>
    </div>
  );
}
