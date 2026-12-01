// The M account, read only. Pure parsing of the answers of pmgback (M's account server)
// and Airweb (M's ticketing provider). Shapes: fixtures in
// `src/test/accountFixtures.ts`. M's data as sent: labels are ordered and trimmed, never renamed.

import type { AirwebBenefit, AirwebOrder, PmgMe, PmgServiceFunction } from "../api/types";
import { displayCase } from "./displayCase";

/** A checked document: validated by M, sent but not validated (any other status), or none. */
export type CheckState = "validated" | "notValidated" | "none";

const checkState = (status: string | null | undefined): CheckState =>
  !status ? "none" : status === "VALIDATED" || status === "VERIFIED" ? "validated" : "notValidated";

/** Text M sends, with its double spaces and outer spaces removed (the only cleanup kept). */
const clean = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();

export interface Profile {
  /** M's internal account number, for the `{id}` paths (`/v1/bill/payments/{id}/upcoming`). */
  accountId: string | null;
  name: string;
  initials: string;
  email: string | null;
  emailVerified: boolean;
  phone: string | null;
  /** Oùra card number, as M keeps it (in the identity's middle names). */
  oura: string | null;
  /** First vehicle's number plate, as sent. */
  plate: string | null;
  /** Driving licence as M reports it; null = none (or M cancelled it, as M's site treats it). */
  licence: Licence | null;
  /** Identity and photo as pmgback reports them (not Airweb's flags). */
  identity: CheckState;
  photo: CheckState;
  /** When the account last became ACTIVE (epoch ms), while it is active. */
  activeSince: number | null;
}

/**
 * A driving licence's state (batch 2): M checks the photos, then validates it. An
 * expired one says so (M's site compares `expirationDate` with today).
 */
export type LicenceState = "checking" | "validated" | "expired" | "sent";

export interface Licence {
  state: LicenceState;
  reference: string | null;
}

/** M's dates arrive as epoch ms, ISO text or [y, m, d] (M's site handles all three). */
export function dateOf(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((n) => typeof n === "number")) {
    const [y, m, d] = v as number[];
    return new Date(y, m - 1, d).getTime();
  }
  return null;
}

export function licenceOf(me: PmgMe | null | undefined, now = Date.now()): Licence | null {
  const l = me?.mobilityAccount?.mobilityAccountDriver?.drivingLicence;
  const status = clean(l?.status);
  if (!l || !status || status === "CANCELLED") return null;
  const expires = dateOf(l.expirationDate);
  const state: LicenceState =
    status === "AWAITING_VALIDATION"
      ? "checking"
      : expires !== null && expires < now
        ? "expired"
        : status === "VALIDATED" || status === "VERIFIED"
          ? "validated"
          : "sent";
  return { state, reference: clean(l.reference) || null };
}

export function profileOf(me: PmgMe | null | undefined): Profile | null {
  const a = me?.mobilityAccount;
  if (!a) return null;
  const id = a.mobilityAccountIdentity;
  const first = clean(id?.mobilityAccountFirstName);
  const last = clean(id?.mobilityAccountLastName);
  const name = displayCase([first, last].filter(Boolean).join(" "));
  const initials = [first, last]
    .filter(Boolean)
    .map((w) => w.charAt(0).toLocaleUpperCase("fr"))
    .join("");
  const contact = a.mobilityAccountContactDetails;
  const active = a.status === "ACTIVE"
    ? (a.mobilityAccountStatusesHistory ?? [])
        .filter((h) => h.status === "ACTIVE" && typeof h.creationDate === "number")
        .map((h) => h.creationDate as number)
        .sort((x, y) => y - x)[0] ?? null
    : null;
  const accountId = a.mobilityAccountId;
  return {
    accountId: typeof accountId === "number" || typeof accountId === "string" ? String(accountId) : null,
    name,
    initials,
    email: clean(contact?.mobilityAccountEmailAddress) || null,
    emailVerified: contact?.mobilityAccountEmailAddressVerified === true,
    // The number M's site shows and edits (`PUT /me/phone` writes `mobilityAccountPhoneNumber`).
    phone: clean(contact?.mobilityAccountPhoneNumber) || clean(contact?.mobilityAccountMobileNumber) || null,
    oura: clean(id?.mobilityAccountMiddleNames) || null,
    plate: clean(a.mobilityAccountDriver?.vehicles?.[0]?.numberPlate) || null,
    licence: licenceOf(me),
    identity: checkState(id?.mobilityAccountIdentityStatus),
    photo: checkState(a.mobilityAccountPhotos?.[0]?.status),
    activeSince: active,
  };
}

// ---------- Réductions ----------

/** A proof a reduction asks for besides the identity document and photo every one needs. */
export type ExtraProof = "student" | "mpro" | "cmi" | "qf";

export interface Benefit {
  id: string;
  name: string;
  extras: { kind: ExtraProof; validated: boolean }[];
}

/** M réso: the only network M names (on tickets: `network: { id: 1, name: "M réso" }`). */
export const M_RESO_NETWORK = 1;

const live = (b: AirwebBenefit, now: number) =>
  (!b.startDate || Date.parse(b.startDate) <= now) && (!b.endDate || Date.parse(b.endDate) > now);

function toBenefit(b: AirwebBenefit): Benefit {
  const extras: Benefit["extras"] = [];
  if (b.studentRequired) extras.push({ kind: "student", validated: b.studentValidated === true });
  if (b.mproRequired) extras.push({ kind: "mpro", validated: false });
  if (b.cmiRequired) extras.push({ kind: "cmi", validated: b.cmiValidated === true });
  if ((b.qfRequired ?? 0) > 0) extras.push({ kind: "qf", validated: false });
  // As sent, capitals kept: these are codes ("QFA", "MPRO_GRESI"), not place names, and
  // displayCase would turn "QFA" into "Qfa".
  return { id: b.id, name: clean(b.name), extras };
}

/**
 * M réso's reductions, then every other network's in one group (M sends no name for networks
 * 2–6: Q2 A). Only those valid today. Order: "Tout Public", then the ones with
 * nothing or a proof to add, then the quotient familial bands from the lowest.
 */
export function benefitGroups(list: AirwebBenefit[] | null | undefined, now: number): { mReso: Benefit[]; others: Benefit[] } {
  const rank = (b: AirwebBenefit) => (clean(b.name).toLowerCase() === "tout public" ? -1 : b.qfRequired ?? 0);
  const ok = (Array.isArray(list) ? list : [])
    .filter((b) => b && typeof b.name === "string" && typeof b.networkId === "number" && live(b, now))
    .map((b, i) => ({ b, i }))
    .sort((x, y) => x.b.networkId - y.b.networkId || rank(x.b) - rank(y.b) || x.i - y.i)
    .map(({ b }) => b);
  return {
    mReso: ok.filter((b) => b.networkId === M_RESO_NETWORK).map(toBenefit),
    others: ok.filter((b) => b.networkId !== M_RESO_NETWORK).map(toBenefit),
  };
}

/** How many extra proofs Airweb reports as validated (student, CMI), each counted once. */
export function validatedProofs(list: AirwebBenefit[] | null | undefined): number {
  const kinds = new Set<string>();
  for (const b of Array.isArray(list) ? list : []) {
    if (b?.studentRequired && b.studentValidated) kinds.add("student");
    if (b?.cmiRequired && b.cmiValidated) kinds.add("cmi");
  }
  return kinds.size;
}

// ---------- Mes achats ----------

export interface Order {
  id: string;
  label: string;
  at: number;
  cents: number;
  state: "paid" | "canceled" | "other";
}

export function ordersOf(list: AirwebOrder[] | null | undefined): Order[] {
  return (Array.isArray(list) ? list : [])
    .filter((o) => o && typeof o.id === "string" && Number.isFinite(Date.parse(o.createdAt)) && typeof o.price === "number")
    .map((o) => ({
      id: o.id,
      label: (o.articles ?? []).map((a) => clean(a.productLabel)).filter(Boolean).join(" + "),
      at: Date.parse(o.createdAt),
      cents: o.price,
      state: o.status === "COMPLETED" ? ("paid" as const) : o.status === "CANCELED" ? ("canceled" as const) : ("other" as const),
    }))
    .sort((a, b) => b.at - a.at);
}

/** One order's page (`/titres/achats/:id`), all from the Airweb list answer (no other call). */
export interface OrderDetail extends Order {
  reference: string | null;
  /** Airweb's `paymentMethod` is "CARD": the only value seen, the only one we name. */
  card: boolean;
  articles: { label: string; mReso: boolean; quantity: number; unitCents: number | null }[];
  /** VAT included in a paid order, when every article gives the same rate and nothing was discounted. */
  vat: { percent: number; cents: number } | null;
}

export function orderDetailOf(list: AirwebOrder[] | null | undefined, id: string): OrderDetail | null {
  const raw = (Array.isArray(list) ? list : []).find((o) => o?.id === id);
  const base = raw ? ordersOf([raw])[0] : undefined;
  if (!raw || !base) return null;
  const arts = Array.isArray(raw.articles) ? raw.articles : [];
  const articles = arts.map((a) => ({
    label: clean(a.productLabel),
    mReso: a.networkId === M_RESO_NETWORK,
    quantity: typeof a.quantity === "number" && a.quantity > 0 ? a.quantity : 1,
    unitCents: typeof a.productPrice === "number" ? a.productPrice : null,
  }));
  const rates = new Set(arts.map((a) => a.productTaxRatio));
  const rate = rates.size === 1 ? [...rates][0] : undefined;
  const priced = articles.every((a) => a.unitCents !== null);
  const vat =
    base.state === "paid" && !raw.discountAmount && typeof rate === "number" && rate > 0 && priced && articles.length > 0
      ? {
          percent: Math.round(rate * 1000) / 10,
          cents: Math.round(articles.reduce((sum, a) => sum + (a.unitCents ?? 0) * a.quantity, 0) * (rate / (1 + rate))),
        }
      : null;
  return {
    ...base,
    reference: clean(raw.identifier) || null,
    card: raw.paymentMethod === "CARD",
    articles,
    vat,
  };
}

/** Orders by calendar year (newest first), with the total actually paid that year. */
export function ordersByYear(orders: Order[], year: (ms: number) => number): { year: number; paidCents: number; orders: Order[] }[] {
  const out: { year: number; paidCents: number; orders: Order[] }[] = [];
  for (const o of orders) {
    const y = year(o.at);
    let g = out.find((x) => x.year === y);
    if (!g) out.push((g = { year: y, paidCents: 0, orders: [] }));
    g.orders.push(o);
    if (o.state === "paid") g.paidCents += o.cents;
  }
  return out;
}

// ---------- Services ----------

/** M's account site, where its own pages ("PAGE" links) and every change to the account live. */
export const M_ACCOUNT_SITE = "https://pass.mobilites-m.fr/mypass";

/** A generic "opens a site" sentence: hidden, the ↗ already says it. */
const GENERIC_DESCRIPTION = /^lien vers (le site|l['’]application)\b/i;

export interface Service {
  id: number;
  title: string;
  description: string | null;
  /** A PNG data URL M sends (no request), or null. */
  icon: string | null;
  href: string;
}

export interface ServiceSection {
  label: string;
  services: Service[];
}

function hrefOf(s: PmgServiceFunction): string | null {
  const u = s.url ?? {};
  const web = clean(u.urlWeb) || clean(u.urlIos) || clean(u.urlAndroid);
  if (/^https:\/\//.test(web)) return web;
  const rel = clean(u.relativeUrl);
  return rel.startsWith("/") ? `${M_ACCOUNT_SITE}${rel}` : null;
}

/** M's catalogue under M's own sections (`faveSections`), each in M's `order`. */
export function serviceSections(list: PmgServiceFunction[] | null | undefined): ServiceSection[] {
  const sections = new Map<string, { order: number; services: (Service & { order: number })[] }>();
  for (const s of Array.isArray(list) ? list : []) {
    const href = s && typeof s.title === "string" ? hrefOf(s) : null;
    if (!href) continue;
    const description = clean(s.description);
    const icon = typeof s.icon === "string" && s.icon.startsWith("data:image/") ? s.icon : null;
    const item = {
      id: s.id,
      title: clean(s.title),
      description: description && !GENERIC_DESCRIPTION.test(description) ? description : null,
      icon,
      href,
      order: s.order ?? 0,
    };
    for (const f of s.faveSections ?? []) {
      const label = clean(f.label);
      if (!label) continue;
      const sec = sections.get(label) ?? { order: f.order ?? 0, services: [] };
      sec.services.push(item);
      sections.set(label, sec);
    }
  }
  return [...sections.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([label, sec]) => ({
      label,
      services: sec.services
        .map((x, i) => ({ x, i }))
        .sort((a, b) => a.x.order - b.x.order || a.i - b.i)
        .map(({ x }) => ({ id: x.id, title: x.title, description: x.description, icon: x.icon, href: x.href })),
    }));
}

/** How many distinct services the catalogue links to. */
export const serviceCount = (sections: ServiceSection[]): number =>
  new Set(sections.flatMap((s) => s.services.map((x) => x.id))).size;
