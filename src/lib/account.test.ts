import { describe, expect, it } from "vitest";
import { ACCOUNT_ME, AIRWEB_BENEFITS, AIRWEB_ORDERS, SERVICE_FUNCTIONS } from "../test/accountFixtures";
import { benefitGroups, licenceOf, orderDetailOf, ordersByYear, ordersOf, profileOf, serviceCount, serviceSections, validatedProofs } from "./account";

const NOW = Date.parse("2026-11-20T10:00:00Z");

describe("profileOf (pmgback /me)", () => {
  it("reads name, e-mail, identity + photo status and the date the account became active", () => {
    const p = profileOf(ACCOUNT_ME)!;
    expect(p).toMatchObject({
      accountId: "100001",
      name: "Camille Martin",
      initials: "CM",
      email: "camille.martin@example.org",
      emailVerified: false,
      phone: null,
      identity: "validated", // VERIFIED
      photo: "validated", // VALIDATED
    });
    expect(new Date(p.activeSince!).toISOString().slice(0, 10)).toBe("2026-05-03");
  });

  it("shows a name M sends in capitals in normal case, and handles missing parts", () => {
    const me = structuredClone(ACCOUNT_ME);
    me.mobilityAccount!.mobilityAccountIdentity!.mobilityAccountLastName = "MARTIN";
    me.mobilityAccount!.mobilityAccountIdentity!.mobilityAccountFirstName = "CAMILLE";
    me.mobilityAccount!.mobilityAccountIdentity!.mobilityAccountIdentityStatus = "TO_VERIFY";
    me.mobilityAccount!.mobilityAccountPhotos = [];
    me.mobilityAccount!.status = "SUSPENDED";
    const p = profileOf(me)!;
    expect(p.name).toBe("Camille Martin");
    expect(p.identity).toBe("notValidated");
    expect(p.photo).toBe("none");
    expect(p.activeSince).toBeNull();
    expect(profileOf(null)).toBeNull();
    expect(profileOf({})).toBeNull();
  });
});

describe("benefitGroups (Airweb réductions)", () => {
  it("lists M réso's 10 first, Tout Public first and the quotient bands last, names as sent", () => {
    const { mReso, others } = benefitGroups(AIRWEB_BENEFITS, NOW);
    expect(mReso.map((b) => b.name)).toEqual([
      "Tout Public", "Etudiant", "M'Pro", "INVALIDE", "Ancien combattant", "QF1 TAG", "QFA", "QFB", "QFC", "QFD",
    ]);
    expect(others).toHaveLength(16);
    expect(mReso[0].extras).toEqual([]);
    expect(mReso[1].extras).toEqual([{ kind: "student", validated: false }]);
    expect(mReso[3].extras).toEqual([{ kind: "cmi", validated: false }]);
    expect(mReso[6].extras).toEqual([{ kind: "qf", validated: false }]);
  });

  it("drops reductions not valid today and garbage entries", () => {
    const past = { ...AIRWEB_BENEFITS[0], endDate: "2025-01-01T00:00:00.000Z" };
    const later = { ...AIRWEB_BENEFITS[0], startDate: "2027-01-01T00:00:00.000Z" };
    const total = benefitGroups(AIRWEB_BENEFITS, NOW);
    const g = benefitGroups([...AIRWEB_BENEFITS, past, later, null as never, { id: "x" } as never], NOW);
    expect(g.mReso.length + g.others.length).toBe(total.mReso.length + total.others.length);
    expect(benefitGroups(undefined, NOW)).toEqual({ mReso: [], others: [] });
  });

  it("counts validated extra proofs once each", () => {
    expect(validatedProofs(AIRWEB_BENEFITS)).toBe(0);
    const student = AIRWEB_BENEFITS.map((b) => (b.studentRequired ? { ...b, studentValidated: true } : b));
    expect(validatedProofs(student)).toBe(1);
  });
});

describe("ordersOf (Airweb orders)", () => {
  it("newest first, cents, paid or canceled, and the year's paid total leaves the canceled one out", () => {
    const orders = ordersOf(AIRWEB_ORDERS);
    expect(orders.map((o) => [o.label, o.cents, o.state])).toEqual([
      ["18-64 ans 30 Jours", 7030, "paid"],
      ["18-64 ans 30 Jours", 7030, "paid"],
      ["18-64 ans 30 Jours", 6980, "paid"],
      ["18-64 ans 30 Jours", 6980, "paid"],
      ["18-64 ans 30 Jours", 6980, "canceled"],
    ]);
    const years = ordersByYear(orders, (ms) => new Date(ms).getUTCFullYear());
    expect(years).toHaveLength(1);
    expect(years[0]).toMatchObject({ year: 2026, paidCents: 28020 });
  });

  it("keeps an unknown status apart and skips broken entries", () => {
    const odd = { ...AIRWEB_ORDERS[0], id: "z", status: "PENDING" };
    const o = ordersOf([odd, { id: "bad", price: 1, status: "COMPLETED", createdAt: "nope" }]);
    expect(o).toHaveLength(1);
    expect(o[0].state).toBe("other");
    expect(ordersByYear(o, () => 2026)[0].paidCents).toBe(0);
    expect(ordersOf(null)).toEqual([]);
  });
});

describe("serviceSections (pmgback catalogue)", () => {
  const sections = serviceSections(SERVICE_FUNCTIONS);

  it("groups the 27 links under M's 4 sections in M's order", () => {
    expect(sections.map((s) => [s.label, s.services.length])).toEqual([
      ["Vélo / trottinette", 5],
      ["Transport en commun", 8],
      ["Voiture", 9],
      ["Covoiturage", 5],
    ].sort((a, b) => order(a[0] as string) - order(b[0] as string)));
    expect(serviceCount(sections)).toBe(27);
  });

  it("hides the generic 'Lien vers…' sentence, keeps M's real descriptions", () => {
    const tc = sections.find((s) => s.label === "Transport en commun")!.services;
    expect(tc.find((s) => s.title === "Voyager avec les bus FlixBus")!.description).toBeNull();
    expect(tc.find((s) => s.title === "Lignes Destinations Nature")!.description).toBe("Réservation fortement recommandée");
    const all = sections.flatMap((s) => s.services);
    expect(all.some((s) => /^Lien vers/.test(s.description ?? ""))).toBe(false);
  });

  it("links: the web address, else M's own page on its account site; M's app icon names give no image", () => {
    const all = sections.flatMap((s) => s.services);
    expect(all.find((s) => s.title === "Acheter mon ticket de bus / tram")).toMatchObject({
      href: "https://pass.mobilites-m.fr/mypass/services/public-transport",
      icon: null,
    });
    expect(all.find((s) => s.title === "Louer un véhicule Voi")!.href).toBe("https://www.voi.com/fr");
    expect(all.find((s) => s.title === "Voyager avec les bus FlixBus")!.icon).toMatch(/^data:image\/png;base64,/);
    expect(all.find((s) => s.title.startsWith("Payer mon stationnement"))!.title).toBe("Payer mon stationnement");
  });
});

/** Sort helper: the section order M sends (`faveSections[].order`). */
function order(label: string): number {
  return SERVICE_FUNCTIONS.flatMap((s) => s.faveSections ?? []).find((f) => f.label === label)?.order ?? 0;
}

describe("orderDetailOf (one order, from the list answer)", () => {
  it("the paid order: reference, card, M réso article, VAT 10 % included (70,30 € → 6,39 €)", () => {
    const o = orderDetailOf(AIRWEB_ORDERS, AIRWEB_ORDERS[0].id)!;
    expect(o.reference).toBe("0000-0000-0001");
    expect(o.card).toBe(true);
    expect(o.articles).toEqual([{ label: "18-64 ans 30 Jours", mReso: true, quantity: 1, unitCents: 7030 }]);
    expect(o.vat).toEqual({ percent: 10, cents: 639 });
  });

  it("no VAT line for a canceled order, a discount, or mixed rates; unknown id → null", () => {
    const canceled = AIRWEB_ORDERS.find((o) => o.status === "CANCELED")!;
    expect(orderDetailOf(AIRWEB_ORDERS, canceled.id)!.vat).toBeNull();
    const first = AIRWEB_ORDERS[0];
    expect(orderDetailOf([{ ...first, discountAmount: 500 }], first.id)!.vat).toBeNull();
    const mixed = { ...first, articles: [...first.articles!, { ...first.articles![0], productTaxRatio: 0.2 }] };
    expect(orderDetailOf([mixed], first.id)!.vat).toBeNull();
    expect(orderDetailOf(AIRWEB_ORDERS, "nope")).toBeNull();
    expect(orderDetailOf(null, "x")).toBeNull();
  });

  it("another payment method is not named", () => {
    const first = AIRWEB_ORDERS[0];
    expect(orderDetailOf([{ ...first, paymentMethod: "SEPA" }], first.id)!.card).toBe(false);
  });
});

describe("licence (batch 2)", () => {
  const me = (drivingLicence: unknown) => ({ mobilityAccount: { mobilityAccountDriver: { drivingLicence } } }) as never;
  const now = Date.UTC(2026, 10, 24);
  it("none, or cancelled by M, = no licence", () => {
    expect(licenceOf(me(null), now)).toBeNull();
    expect(licenceOf(me({ status: "CANCELLED", reference: "X" }), now)).toBeNull();
  });
  it("being checked, validated, expired (any date shape M sends), or just sent", () => {
    expect(licenceOf(me({ status: "AWAITING_VALIDATION" }), now)).toEqual({ state: "checking", reference: null });
    expect(licenceOf(me({ status: "VALIDATED", reference: " 19AB12345 ", expirationDate: "2030-01-01" }), now)).toEqual({ state: "validated", reference: "19AB12345" });
    expect(licenceOf(me({ status: "VALIDATED", expirationDate: Date.UTC(2025, 0, 1) }), now)?.state).toBe("expired");
    expect(licenceOf(me({ status: "VALIDATED", expirationDate: [2025, 1, 1] }), now)?.state).toBe("expired");
    expect(licenceOf(me({ status: "REFUSED" }), now)?.state).toBe("sent");
  });
});
