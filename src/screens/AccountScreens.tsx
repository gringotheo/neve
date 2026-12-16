import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { SkeletonGroup, SkeletonText } from "../components/Skeleton";
import { PlaceholderScreen, TicketIllustration } from "./PlaceholderScreen";
import { usePageSetup } from "../hooks/usePageSetup";
import { useSession } from "../hooks/useSession";
import { useBenefits, useOrders, usePaymentMeans, useProfile, useServices, useSurMesure } from "../hooks/useAccount";
import { useDayFormat } from "../hooks/useDayFormat";
import { login } from "../auth/keycloak";
import {
  benefitGroups,
  M_ACCOUNT_SITE,
  orderDetailOf,
  ordersByYear,
  ordersOf,
  serviceCount,
  validatedProofs,
  type Benefit,
  type CheckState,
  type LicenceState,
} from "../lib/account";
import { ListGroup, ListRow } from "../components/ListGroup";
import { EditSheet, type EditTarget } from "./AccountEdit";
import { useAddresses } from "../hooks/useAccountEdit";
import { ADDRESS_TITLE, addressLine, plateLook, SENDABLE_PROOFS, type EditableAddress, type SendableProof } from "../lib/accountEdit";
import { useConnection } from "../store/connection";
import { noNetwork, useRetryWhenBack } from "../hooks/useRetryWhenBack";
import {
  BackIcon,
  CardIcon,
  ChartIcon,
  CheckIcon,
  ChevronIcon,
  CopyIcon,
  ExternalIcon,
  GridIcon,
  PersonIcon,
  ReceiptIcon,
  ReductionIcon,
} from "../components/Icons";

// "Compte": the tab shows the tickets first, then these rows; each opens a page.
// Phone, Oùra card, plate and billing / work address are changed on Profil (`AccountEdit.tsx`);
// everything else still on M's own site.

/** Signed out: the M login (same card as Titres had). */
export function SignInScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen
      title={t("account.title")}
      heading={t("tickets.heading")}
      body={t("tickets.body")}
      illustration={<TicketIllustration />}
      action={t("tickets.login")}
      onAction={login}
      note={t("tickets.buyNote")}
    />
  );
}

/** "Modifier mon compte sur le site M ↗": every change stays on M's site. */
export function EditOnM({ href = `${M_ACCOUNT_SITE}/account`, label }: { href?: string; label?: string }) {
  const { t } = useTranslation();
  const text = label ?? t("account.editOnM");
  return (
    <a className="account-external" href={href} target="_blank" rel="noopener noreferrer" aria-label={`${text} · ${t("account.opensSite")}`}>
      {text}
      <ExternalIcon size={16} />
    </a>
  );
}

const Tile = ({ children }: { children: ReactNode }) => <span className="account-tile">{children}</span>;

/** A row's grey line while its answer loads or fails. */
function useRowState(
  q: { isError: boolean; isPending: boolean; data?: unknown },
  ready: () => string,
  paused = false
): ReactNode {
  const { t } = useTranslation();
  // Offline the rows are greyed, not tappable: they keep the line they had (same height, nothing
  // moves). With nothing ever loaded the line is blank but still there (a non-breaking space), so
  // going offline while the rows load doesn't shrink them either.
  if (paused) return q.data !== undefined ? ready() : "\u00a0";
  if (q.isError) return t("account.error");
  if (q.isPending) return <SkeletonText label={t("account.loading")} />;
  return ready();
}

/** The "Mon compte" rows under the tickets on the Compte tab. */
export function AccountRows() {
  const { t } = useTranslation();
  const profile = useProfile();
  const benefits = useBenefits();
  const orders = useOrders();
  const services = useServices();
  const pay = usePaymentMeans();
  const { upcoming } = useSurMesure(profile.data?.accountId);
  const headingId = useId();
  const offline = useConnection((st) => st.offline);
  const p = profile.data;
  // A row that failed for lack of network loads again once the network is back.
  const queryClient = useQueryClient();
  const missed = [profile, benefits, orders, services, pay, upcoming].some((q) => q.isError && noNetwork(q.error));
  const retryMissed = useCallback(() => {
    void queryClient.refetchQueries({
      queryKey: ["account"],
      type: "active",
      predicate: (q) => q.state.status === "error" && noNetwork(q.state.error),
    });
  }, [queryClient]);
  useRetryWhenBack(missed, retryMissed);

  // What the page holds, not a status (nothing after a " · " on these rows).
  const paused = offline;
  const profileLine = useRowState(profile, () => t("account.profileLine"), paused);
  const benefitLine = useRowState(benefits, () => {
    const n = validatedProofs(benefits.data);
    return n === 0 ? t("account.reductionsNone") : t("account.reductionsSome", { count: n });
  }, paused);
  const orderLine = useRowState(orders, () => {
    const list = ordersOf(orders.data);
    return list.length === 0
      ? t("account.ordersNone")
      : t("account.ordersSummary", { count: list.length });
  }, paused);
  // The bill needs the account number from the profile: loading until both are in.
  const surLine = useRowState(
    { isError: profile.isError || upcoming.isError, isPending: upcoming.data === undefined, data: upcoming.data },
    () => t(upcoming.data ? "account.billDue" : "account.nothingDue"),
    paused
  );
  const serviceLine = useRowState(services, () => t("account.servicesCount", { count: serviceCount(services.data ?? []) }), paused);
  const payLine = useRowState(pay, () =>
    pay.data ? t("account.paymentCount", { count: pay.data }) : t("account.paymentNone")
  , paused);

  const chevron = <ChevronIcon size={16} />;
  // No network: every row stays, greyed and not tappable (instead of an error on each, or a page
  // where a change can't be saved). Same whether loaded before or not. "Hors ligne" is said once,
  // beside "Mes titres" above. The line under each name and the chevron's slot stay, so going
  // offline never changes a row's height or where its text wraps.
  const row = (to: string, subtitle: ReactNode) => (paused ? { subtitle, trailing: chevron } : { to, subtitle, trailing: chevron });
  return (
    <section className="settings-section" aria-labelledby={headingId} data-offline={paused || undefined}>
      <div className="section-title-row">
        <h2 id={headingId} className="section-title">
          {t("account.section")}
        </h2>
      </div>
      <ListGroup labelledBy={headingId}>
        <ListRow
          leading={<span className="account-avatar">{p?.initials || (paused ? <PersonIcon size={20} /> : <PersonInitialsFallback />)}</span>}
          title={p?.name || t("account.profile")}
          {...row("/titres/profil", profileLine)}
        />
        <ListRow leading={<Tile><ReceiptIcon size={20} /></Tile>} title={t("account.orders")} {...row("/titres/achats", orderLine)} />
        <ListRow leading={<Tile><ReductionIcon size={20} /></Tile>} title={t("account.reductions")} {...row("/titres/reductions", benefitLine)} />
        <ListRow leading={<Tile><ChartIcon size={20} /></Tile>} title={t("account.surMesure")} {...row("/titres/sur-mesure", surLine)} />
        <ListRow leading={<Tile><GridIcon size={20} /></Tile>} title={t("account.services")} {...row("/titres/services", serviceLine)} />
        <ListRow leading={<Tile><CardIcon size={20} /></Tile>} title={t("account.payment")} {...row("/titres/paiement", payLine)} />
      </ListGroup>
    </section>
  );
}

/** Before the name loads: an empty soft disc (no letter invented). */
const PersonInitialsFallback = () => <span aria-hidden="true" />;

// ---------- Sub-pages ----------

function AccountPage({ title, children, back }: { title: string; children: ReactNode; back?: { to: string; label: string } }) {
  const { t } = useTranslation();
  usePageSetup(title);
  const signedIn = useSession();
  if (!signedIn) return <SignInScreen />;
  return (
    <div className="screen settings account">
      <header className="settings-header">
        <Link to={back?.to ?? "/titres"} className="icon-button" aria-label={back?.label ?? t("account.back")}>
          <BackIcon size={20} />
        </Link>
        <h1 tabIndex={-1}>{title}</h1>
      </header>
      {children}
    </div>
  );
}

/** Loading / failed card with Réessayer, the same as the tickets'. */
function LoadState({ q }: { q: { isError: boolean; refetch: () => unknown } }) {
  const { t } = useTranslation();
  if (!q.isError) return <SkeletonGroup label={t("account.loading")} />;
  return (
    <section className="empty-card" aria-live="polite">
      {q.isError ? (
        <>
          <p>{t("account.error")}</p>
          <button type="button" className="text-button" onClick={() => void q.refetch()}>
            {t("account.retry")}
          </button>
        </>
      ) : (
        <p>{t("account.loading")}</p>
      )}
    </section>
  );
}

function Section({ title, children, aside }: { title: string; children: (id: string) => ReactNode; aside?: string }) {
  const id = useId();
  return (
    <section className="settings-section" aria-labelledby={id}>
      <div className="account-section-head">
        <h2 id={id} className="settings-section-title">
          {title}
        </h2>
        {aside && (
          <span className="account-section-aside" aria-hidden="true">
            {aside}
          </span>
        )}
      </div>
      {children(id)}
    </section>
  );
}

function Check({ state }: { state: CheckState }) {
  const { t } = useTranslation();
  if (state === "none") return null;
  return (
    <span className="account-chip" data-tone={state === "validated" ? "ok" : "warn"}>
      {t(state === "validated" ? "account.validated" : "account.notValidated")}
    </span>
  );
}

/** The licence's state on its Profil row; "sent" = just the chevron. */
function LicenceChip({ state }: { state: LicenceState }) {
  const { t } = useTranslation();
  if (state === "sent") return <ChevronIcon size={18} />;
  const key = state === "checking" ? "checking" : state === "validated" ? "licenceValidated" : "licenceExpired";
  return (
    <span className="account-chip" data-tone={state === "expired" ? "warn" : "ok"}>
      {t(`account.edit.${key}`)}
    </span>
  );
}

/** `/titres/profil`: who M has on file, and what it has checked. */
export function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const q = useProfile();
  const addresses = useAddresses();
  const p = q.data;
  const long = useMemo(() => new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" }), [i18n.language]);
  const [editing, setEditing] = useState<EditTarget | null>(null);
  // The row just saved says "Enregistrée ✓" for 2 s, like "Copiée".
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    if (!saved) return;
    const id = window.setTimeout(() => setSaved(null), 2000);
    return () => window.clearTimeout(id);
  }, [saved]);
  const keyOf = (x: EditTarget) => (x.kind === "address" ? x.which : x.kind);
  // A licence goes to M to be checked: "✓ Envoyé", not "Enregistré".
  const done = (ok: boolean) => {
    if (editing && ok) setSaved(keyOf(editing));
    setEditing(null);
  };
  const add = <span className="account-add">{t("account.edit.add")}</span>;
  // For 2 s the grey line says "✓ Enregistrée" instead of the value (moved under
  // the title so a long title never wraps).
  const masculine = (key: string) => key === "phone";
  const savedWord = (key: string) =>
    t(key === "licence" ? "account.edit.sent" : masculine(key) ? "account.edit.savedM" : "account.edit.savedF");
  const sub = (key: string, value: ReactNode) =>
    saved === key ? (
      <span className="account-copied account-saved">
        <CheckIcon size={16} />
        {savedWord(key)}
      </span>
    ) : (
      value
    );
  const titles: Record<string, string> = {
    phone: t("account.phone"),
    oura: t("account.edit.oura"),
    plate: t("account.edit.plate"),
    licence: t("account.edit.licence"),
    HOME: t("account.edit.home"),
    INVOICING: t("account.edit.invoicing"),
    WORK: t("account.edit.work"),
  };
  const a = addresses.data;
  const addressRow = (which: EditableAddress) => {
    const line = addresses.isError ? t("account.error") : addresses.isPending ? <SkeletonText label={t("account.loading")} /> : addressLine(a?.[which] ?? null);
    return (
      <ListRow
        title={t(`account.edit.${ADDRESS_TITLE[which]}`)}
        subtitle={sub(which, line ?? add)}
        onClick={a ? () => setEditing({ kind: "address", which, current: a[which] }) : undefined}
        trailing={a ? <ChevronIcon size={18} /> : undefined}
      />
    );
  };
  return (
    <AccountPage title={t("account.profile")}>
      {!p ? (
        <LoadState q={q} />
      ) : (
        <>
          <section className="account-card" aria-label={t("account.profile")}>
            <span className="account-avatar large" aria-hidden="true">
              {p.initials}
            </span>
            <span className="account-card-text">
              <span className="account-name">{p.name}</span>
              {p.activeSince !== null && (
                <span className="account-sub">{t("account.activeSince", { date: long.format(p.activeSince) })}</span>
              )}
            </span>
          </section>
          <ListGroup label={t("account.profile")}>
            {p.identity !== "none" && <ListRow title={t("account.identity")} trailing={<Check state={p.identity} />} />}
            {p.photo !== "none" && <ListRow title={t("account.photo")} trailing={<Check state={p.photo} />} />}
            {p.email && (
              <ListRow
                title={t("account.email")}
                subtitle={p.email}
                trailing={
                  <span className="account-chip" data-tone={p.emailVerified ? "ok" : "warn"}>
                    {t(p.emailVerified ? "account.emailVerified" : "account.emailUnverified")}
                  </span>
                }
              />
            )}
            <ListRow
              title={t("account.phone")}
              subtitle={sub("phone", p.phone ?? add)}
              onClick={() => setEditing({ kind: "phone", current: p.phone })}
              trailing={<ChevronIcon size={18} />}
            />
          </ListGroup>
          <Section title={t("account.edit.myData")}>
            {(headingId) => (
              <ListGroup labelledBy={headingId}>
                <ListRow
                  title={t("account.edit.oura")}
                  subtitle={sub("oura", p.oura ?? add)}
                  onClick={() => setEditing({ kind: "oura", current: p.oura })}
                  trailing={<ChevronIcon size={18} />}
                />
                <ListRow
                  title={t("account.edit.plate")}
                  subtitle={sub("plate", p.plate ? plateLook(p.plate) : add)}
                  onClick={() => setEditing({ kind: "plate", current: p.plate })}
                  trailing={<ChevronIcon size={18} />}
                />
                <ListRow
                  title={t("account.edit.licence")}
                  subtitle={sub("licence", p.licence ? (p.licence.reference ?? undefined) : add)}
                  onClick={() => setEditing({ kind: "licence", current: p.licence })}
                  trailing={p.licence ? <LicenceChip state={p.licence.state} /> : <ChevronIcon size={18} />}
                />
                {addressRow("HOME")}
                {addressRow("INVOICING")}
                {addressRow("WORK")}
              </ListGroup>
            )}
          </Section>
          <p className="sr-only" aria-live="polite">
            {saved ? t("account.edit.savedAnnounce", { what: titles[saved], saved: savedWord(saved) }) : ""}
          </p>
          <EditOnM />
          <EditSheet target={editing} onClose={() => setEditing(null)} onDone={done} />
        </>
      )}
    </AccountPage>
  );
}

/**
 * A reduction's row. A proof still to send opens its sheet (student, disability card, M'Pro); low-income fares open M's site; the rest is read only.
 */
function BenefitList({
  items,
  labelledBy,
  label,
  onSend,
  sent,
}: {
  items: Benefit[];
  labelledBy?: string;
  label?: string;
  onSend?: (proof: SendableProof) => void;
  /** The proof just sent: "✓ Envoyé" for 2 s on its rows. */
  sent?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <ListGroup labelledBy={labelledBy} label={label}>
      {items.map((b) => {
        const todo = b.extras.find((x) => !x.validated && SENDABLE_PROOFS.includes(x.kind));
        const qf = b.extras.find((x) => !x.validated && x.kind === "qf");
        const action = todo && onSend ? () => onSend(todo.kind as SendableProof) : undefined;
        return (
        <ListRow
          key={b.id}
          title={b.name}
          onClick={action}
          href={!action && qf ? `${M_ACCOUNT_SITE}/account` : undefined}
          hrefLabel={!action && qf ? `${b.name} · ${t("account.proof.qf")} · ${t("account.onMSite")} · ${t("account.opensSite")}` : undefined}
          trailing={
            b.extras.length === 0 ? (
              t("account.nothingMore")
            ) : (
              <span className="account-extras">
                {b.extras.map((x) =>
                  x.validated ? (
                    <span key={x.kind} className="account-extra-ok">
                      <CheckIcon size={14} />
                      {t("account.proofValidated", { proof: t(`account.proof.${x.kind}`) })}
                    </span>
                  ) : sent === x.kind ? (
                    <span key={x.kind} className="account-copied account-saved">
                      <CheckIcon size={14} />
                      {t("account.edit.sent")}
                    </span>
                  ) : action && x === todo ? (
                    <span key={x.kind} className="account-extra-todo">
                      {t(`account.proof.${x.kind}`)}
                      <ChevronIcon size={16} />
                    </span>
                  ) : x.kind === "qf" && !action ? (
                    <span key={x.kind} className="account-extra-site">
                      {t("account.onMSite")}
                      <ExternalIcon size={14} />
                    </span>
                  ) : (
                    <span key={x.kind}>{t(`account.proof.${x.kind}`)}</span>
                  )
                )}
              </span>
            )
          }
        />
        );
      })}
    </ListGroup>
  );
}

/** `/titres/reductions`: every reduced fare and the proof each one asks for (names as M sends them). */
export function ReductionsScreen() {
  const { t } = useTranslation();
  const q = useBenefits();
  const profile = useProfile().data;
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  useEffect(() => {
    if (!sent) return;
    const id = window.setTimeout(() => setSent(null), 2000);
    return () => window.clearTimeout(id);
  }, [sent]);
  const onSend = (proof: SendableProof) =>
    setEditing({ kind: "proof", proof, accountId: profile?.accountId ?? null, identityOk: profile?.identity === "validated" });
  const [now] = useState(() => Date.now());
  const groups = useMemo(() => (q.data ? benefitGroups(q.data, now) : null), [q.data, now]);
  const [open, setOpen] = useState(false);
  const othersId = useId();
  return (
    <AccountPage title={t("account.reductions")}>
      {!groups ? (
        <LoadState q={q} />
      ) : groups.mReso.length + groups.others.length === 0 ? (
        <section className="empty-card">
          <p>{t("account.reductionsEmpty")}</p>
        </section>
      ) : (
        <>
          <p className="settings-note">{t("account.reductionsIntro")}</p>
          {groups.mReso.length > 0 && (
            <Section title={t("account.mReso")} aside={t("account.extra")}>
              {(id) => <BenefitList items={groups.mReso} labelledBy={id} onSend={onSend} sent={sent} />}
            </Section>
          )}
          {groups.others.length > 0 && (
            <section className="settings-section">
              <ul className="list-group">
                <li>
                  <button
                    type="button"
                    className="list-row-inner interactive"
                    aria-expanded={open}
                    aria-controls={othersId}
                    onClick={() => setOpen((o) => !o)}
                  >
                    <span className="list-row-text">
                      <span className="list-row-title">{t("account.others")}</span>
                      <span className="list-row-subtitle">{t("account.othersCount", { count: groups.others.length })}</span>
                    </span>
                    <span className="list-row-trailing account-disclosure" data-open={open || undefined}>
                      <ChevronIcon size={16} />
                    </span>
                  </button>
                </li>
              </ul>
              <div id={othersId} hidden={!open}>
                {open && <BenefitList items={groups.others} label={t("account.others")} onSend={onSend} sent={sent} />}
              </div>
            </section>
          )}
          <p className="sr-only" aria-live="polite">
            {sent ? t("account.edit.savedAnnounce", { what: t(`account.proof.${sent}`), saved: t("account.edit.sent") }) : ""}
          </p>
          <EditOnM />
          <EditSheet
            target={editing}
            onClose={() => setEditing(null)}
            onDone={(ok) => {
              if (ok && editing?.kind === "proof") setSent(editing.proof);
              setEditing(null);
            }}
          />
        </>
      )}
    </AccountPage>
  );
}

/** `/titres/achats`: tickets bought in the M app, by year, with what was actually paid. */
export function OrdersScreen() {
  const { t, i18n } = useTranslation();
  const fmt = useDayFormat();
  const q = useOrders();
  const money = useMemo(() => new Intl.NumberFormat(i18n.language, { style: "currency", currency: "EUR" }), [i18n.language]);
  const years = useMemo(
    () => (q.data ? ordersByYear(ordersOf(q.data), (ms) => new Date(ms).getFullYear()) : null),
    [q.data]
  );
  return (
    <AccountPage title={t("account.orders")}>
      {!years ? (
        <LoadState q={q} />
      ) : years.length === 0 ? (
        <section className="empty-card">
          <p>{t("account.ordersEmpty")}</p>
        </section>
      ) : (
        <>
          <p className="settings-note">{t("account.ordersNote")}</p>
          {years.map((y) => (
            <Section key={y.year} title={t("account.yearPaid", { year: y.year, amount: money.format(y.paidCents / 100) })}>
              {(id) => (
                <ListGroup labelledBy={id}>
                  {y.orders.map((o) => (
                    <ListRow
                      key={o.id}
                      to={`/titres/achats/${encodeURIComponent(o.id)}`}
                      title={o.label || t("account.order")}
                      subtitle={`${fmt.date(o.at)} · ${fmt.time(o.at)}`}
                      trailing={
                        <>
                          {o.state !== "paid" && (
                            <span className="account-chip" data-tone="plain">
                              {t(o.state === "canceled" ? "account.canceled" : "account.pending")}
                            </span>
                          )}
                          <span className="account-price" data-off={o.state !== "paid" || undefined}>
                            {money.format(o.cents / 100)}
                          </span>
                          <ChevronIcon size={16} />
                        </>
                      }
                    />
                  ))}
                </ListGroup>
              )}
            </Section>
          ))}
        </>
      )}
    </AccountPage>
  );
}

/** Tap to copy the order reference; the row itself says "Copiée ✓" for 2 s (the app has no toast). */
function CopyReference({ value }: { value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);
  const copy = () => {
    navigator.clipboard?.writeText(value).then(
      () => setCopied(true),
      () => undefined
    );
  };
  return (
    <ListRow
      title={t("account.reference")}
      onClick={copy}
      buttonProps={{ "aria-label": `${t("account.reference")} ${value}, ${t("account.copy")}` }}
      trailing={
        <>
          <span className="account-ref" aria-live="polite">
            {copied ? <span className="account-copied">{t("account.copied")}</span> : value}
          </span>
          {copied ? (
            <span className="account-copied">
              <CheckIcon size={18} />
            </span>
          ) : (
            <CopyIcon size={18} />
          )}
        </>
      }
    />
  );
}

/** `/titres/achats/:id`: one purchase, from the orders list answer.
 *  The invoice PDF stays on M's site: Airweb refuses its receipt for signed-in purchases. */
export function OrderScreen() {
  const { t, i18n } = useTranslation();
  const { id = "" } = useParams();
  const fmt = useDayFormat();
  const q = useOrders();
  const money = useMemo(() => new Intl.NumberFormat(i18n.language, { style: "currency", currency: "EUR" }), [i18n.language]);
  const o = useMemo(() => (q.data ? orderDetailOf(q.data, id) : null), [q.data, id]);
  const back = { to: "/titres/achats", label: t("account.backToOrders") };
  return (
    <AccountPage title={t("account.order")} back={back}>
      {!q.data ? (
        <LoadState q={q} />
      ) : !o ? (
        <section className="empty-card">
          <p>{t("account.orderMissing")}</p>
        </section>
      ) : (
        <>
          <section className="account-card" aria-label={t("account.order")}>
            <span className="account-tile large" aria-hidden="true">
              <ReceiptIcon size={24} />
            </span>
            <span className="account-card-text">
              <span className="account-amount" data-off={o.state !== "paid" || undefined}>
                {money.format(o.cents / 100)}
              </span>
              <span className="account-sub">{`${fmt.date(o.at)} · ${fmt.time(o.at)}`}</span>
            </span>
            <span className="account-chip" data-tone={o.state === "paid" ? "ok" : "plain"}>
              {t(o.state === "paid" ? "account.paid" : o.state === "canceled" ? "account.canceled" : "account.pending")}
            </span>
          </section>
          <Section title={t("account.tickets")}>
            {(headingId) => (
              <ListGroup labelledBy={headingId}>
                {o.articles.map((a, i) => (
                  <ListRow
                    key={i}
                    title={a.label || t("account.order")}
                    subtitle={a.mReso ? t("account.mReso") : undefined}
                    trailing={
                      a.unitCents !== null && (
                        <>
                          <span>{`${a.quantity} ×`}</span>
                          <span className="account-value">{money.format(a.unitCents / 100)}</span>
                        </>
                      )
                    }
                  />
                ))}
                {(o.card || o.vat) && (
                  <li className="account-payline">
                    <span>{o.card ? t("account.card") : ""}</span>
                    {o.vat && <span>{t("account.vatIncluded", { percent: o.vat.percent, amount: money.format(o.vat.cents / 100) })}</span>}
                  </li>
                )}
              </ListGroup>
            )}
          </Section>
          {o.reference && (
            <ListGroup label={t("account.reference")}>
              <CopyReference value={o.reference} />
            </ListGroup>
          )}
          <EditOnM href={`${M_ACCOUNT_SITE}/services/my-purchases`} label={t("account.invoiceOnM")} />
        </>
      )}
    </AccountPage>
  );
}

/** `/titres/sur-mesure`: the monthly bill to come and the invoices paid. */
export function SurMesureScreen() {
  const { t } = useTranslation();
  const profile = useProfile();
  const { upcoming, invoices } = useSurMesure(profile.data?.accountId);
  const ready = upcoming.data !== undefined && invoices.data !== undefined;
  const failed = profile.isError || upcoming.isError || invoices.isError;
  return (
    <AccountPage title={t("account.surMesure")}>
      {!ready ? (
        <LoadState
          q={{
            isError: failed,
            refetch: () => {
              void profile.refetch();
              void upcoming.refetch();
              void invoices.refetch();
            },
          }}
        />
      ) : (
        <>
          <ListGroup label={t("account.surMesure")}>
            <ListRow title={t(upcoming.data ? "account.billDue" : "account.nothingDue")} />
            <ListRow
              title={t("account.invoices")}
              trailing={invoices.data ? t("account.invoicesCount", { count: invoices.data }) : t("account.invoicesNone")}
            />
          </ListGroup>
          {(upcoming.data || (invoices.data ?? 0) > 0) && <EditOnM href={`${M_ACCOUNT_SITE}/consumptions`} label={t("account.seeOnM")} />}
        </>
      )}
    </AccountPage>
  );
}

/** `/titres/services`: M's catalogue of partner links, one titled list per M section, as on
 *  Réductions (the 4-way switch was too cramped on a phone). */
export function ServicesScreen() {
  const { t } = useTranslation();
  const q = useServices();
  const sections = q.data;
  return (
    <AccountPage title={t("account.services")}>
      {!sections ? (
        <LoadState q={q} />
      ) : sections.length === 0 ? (
        <section className="empty-card">
          <p>{t("account.servicesEmpty")}</p>
        </section>
      ) : (
        sections.map((sec) => (
          <Section key={sec.label} title={sec.label}>
            {(id) => (
              <ul className="list-group" aria-labelledby={id}>
                {sec.services.map((s) => (
                  <li key={s.id}>
                    <a
                      className="list-row-inner interactive"
                      href={s.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${s.title}${s.description ? ` · ${s.description}` : ""} · ${t("account.opensSite")}`}
                    >
                      <span className="list-row-leading" aria-hidden="true">
                        {s.icon ? <img className="service-logo" src={s.icon} alt="" /> : <span className="service-logo empty" />}
                      </span>
                      <span className="list-row-text">
                        <span className="list-row-title">{s.title}</span>
                        {s.description && <span className="list-row-subtitle">{s.description}</span>}
                      </span>
                      <span className="list-row-trailing">
                        <ExternalIcon size={16} />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        ))
      )}
    </AccountPage>
  );
}

/** `/titres/paiement`: saved means of payment. A card is only ever typed on the bank's page. */
export function PaymentScreen() {
  const { t } = useTranslation();
  const q = usePaymentMeans();
  return (
    <AccountPage title={t("account.payment")}>
      {q.data === undefined ? (
        <LoadState q={q} />
      ) : (
        <>
          <ListGroup label={t("account.payment")}>
            <ListRow
              leading={<Tile><CardIcon size={20} /></Tile>}
              title={q.data ? t("account.paymentCount", { count: q.data }) : t("account.paymentNone")}
            />
          </ListGroup>
          <p className="settings-note">{t("account.paymentNote")}</p>
          <EditOnM href={`${M_ACCOUNT_SITE}/payments`} />
        </>
      )}
    </AccountPage>
  );
}
