import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import { AppRoutes } from "../App";
import { ROUTES, apiFetch } from "../test/fixtures";
import { ACCOUNT_ME } from "../test/accountFixtures";
import type { PmgMe } from "../api/types";

// The Profil page sends the same calls as M's site.
vi.mock("../config", async (orig) => ({
  ...(await orig<typeof import("../config")>()),
  PMG: { baseUrl: "https://pmgback.mobilites-m.fr/passmobilite-engine", apiKey: "test-key" },
}));

const BASE = "https://pmgback.mobilites-m.fr/passmobilite-engine";

interface Sent {
  method: string;
  path: string;
  params: Record<string, string>;
  body: unknown;
}

/** Signed in; GETs answer from fixtures, writes are recorded and answered by `reply`. */
function signedIn(opts: { me?: PmgMe; addresses?: unknown[]; partners?: Record<string, string>; reply?: (s: Sent) => Response | undefined } = {}) {
  localStorage.setItem("m_tokens", JSON.stringify({ access_token: "A", refresh_token: "R", expires_at: Date.now() + 3_600_000 }));
  const sent: Sent[] = [];
  let me = opts.me ?? ACCOUNT_ME;
  const api = apiFetch({ "/routers/default/index/routes": ROUTES });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.origin === new URL(BASE).origin) {
      const path = url.pathname.replace("/passmobilite-engine", "");
      const s: Sent = {
        method,
        path,
        params: Object.fromEntries(url.searchParams),
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      if (method !== "GET" || path.includes("/check")) {
        sent.push(s);
        const r = opts.reply?.(s);
        if (r) return r;
        // After a save, M answers the profile with the new value.
        if (path.endsWith("/ouraCard") && method === "PUT") {
          me = { mobilityAccount: { ...me.mobilityAccount, mobilityAccountIdentity: { ...me.mobilityAccount?.mobilityAccountIdentity, mobilityAccountMiddleNames: s.params.ouraCardNumber } } };
        }
        return new Response("", { status: 200 });
      }
      if (path === "/v1/mobilityAccount/me") return new Response(JSON.stringify(me), { status: 200 });
      if (path === "/v1/partners/me") return new Response(JSON.stringify(opts.partners ?? {}), { status: 200 });
      if (path === "/v1/mobilityaccounts/me/addresses") return new Response(JSON.stringify(opts.addresses ?? []), { status: 200 });
      return new Response(JSON.stringify({ message: "not found" }), { status: 404 });
    }
    return api(input);
  });
  vi.stubGlobal("fetch", fetchMock);
  return sent;
}

function renderProfil() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/titres/profil"]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const WORK = { addressId: 7, addressName: "WORK", addressStatus: "VERIFIED", addressNumber: "12", addressStreet: "rue Félix Poulat", addressComplement: "", addressPostalCode: "38000", addressCity: "Grenoble", addressCountry: "France" };

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("Profil: changing the account", () => {
  it("shows Téléphone and Mes données, empty ones as « Ajouter »", async () => {
    signedIn({ addresses: [WORK] });
    const { container } = renderProfil();
    const data = within(await screen.findByRole("list", { name: "Mes données" }));
    expect(data.getByRole("button", { name: /Carte Oùra.*Ajouter/ })).toBeInTheDocument();
    expect(data.getByRole("button", { name: /Plaque d'immatriculation.*Ajouter/ })).toBeInTheDocument();
    expect(await data.findByRole("button", { name: /Adresse de travail.*12 rue Félix Poulat, 38000 Grenoble/ })).toBeInTheDocument();
    expect(data.getByRole("button", { name: /Adresse de facturation.*Ajouter/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Téléphone.*Ajouter/ })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("Oùra card: 8 or 10 digits, saved with M's call, then the row says Enregistrée", async () => {
    const sent = signedIn();
    const user = userEvent.setup();
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Carte Oùra/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Carte Oùra" }));
    const save = sheet.getByRole("button", { name: "Enregistrer" });
    await user.type(sheet.getByLabelText("Numéro de la carte"), "1234 567");
    expect(save).toBeDisabled();
    await user.type(sheet.getByLabelText("Numéro de la carte"), "8");
    expect(save).toBeEnabled();
    expect(await axe(screen.getByRole("dialog"))).toHaveNoViolations();
    await user.click(save);
    expect(await screen.findByText("Enregistrée")).toBeInTheDocument();
    expect(sent).toEqual([{ method: "PUT", path: "/v1/mobilityAccounts/me/ouraCard", params: { ouraCardNumber: "12345678" }, body: undefined }]);
    // The grey line says it for 2 s, then shows the number M sent back.
    expect(screen.getByRole("button", { name: /Carte Oùra.*Enregistrée/ })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Carte Oùra.*12345678/ }, { timeout: 3000 })).toBeInTheDocument();
  });

  it("plate: M's clean-up, the check first, then the save; a taken plate is refused", async () => {
    let taken = true;
    const sent = signedIn({
      reply: (s) => (s.path.endsWith("/check") ? new Response(JSON.stringify(taken), { status: 200 }) : undefined),
    });
    const user = userEvent.setup();
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Plaque d'immatriculation/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Plaque d'immatriculation" }));
    await user.type(sheet.getByLabelText("Plaque"), "ab-123-cd");
    await user.click(sheet.getByRole("button", { name: "Enregistrer" }));
    expect(await sheet.findByText("Cette plaque est déjà sur un autre compte M.")).toBeInTheDocument();
    expect(sent.map((s) => s.method)).toEqual(["GET"]);
    taken = false;
    await user.click(sheet.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Enregistrée")).toBeInTheDocument();
    expect(sent.slice(1)).toEqual([
      { method: "GET", path: "/v1/mobilityAccounts/me/registrationPlate/check", params: { registrationPlate: "AB123CD" }, body: undefined },
      { method: "PUT", path: "/v1/mobilityAccounts/me/registrationPlate", params: { registrationPlate: "AB123CD" }, body: undefined },
    ]);
  });

  it("phone: SMS, then code checked and saved; a wrong code says so; Renvoyer waits 30 s", async () => {
    let codeOk = false;
    const sent = signedIn({
      reply: (s) => (s.path.endsWith("/sms/check") && !codeOk ? new Response(JSON.stringify({ message: "bad" }), { status: 400 }) : undefined),
    });
    const user = userEvent.setup();
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Téléphone/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Téléphone" }));
    await user.type(sheet.getByLabelText("Numéro de portable"), "+33 6 12 34 56 78");
    await user.click(sheet.getByRole("button", { name: "Recevoir le code" }));
    expect(await sheet.findByText("+33 6 12 34 56 78")).toBeInTheDocument();
    expect(sent[0]).toEqual({ method: "POST", path: "/v1/mobilityaccounts/me/sms", params: { phoneNumber: "+33612345678" }, body: undefined });
    expect(sheet.getByRole("button", { name: /Renvoyer le code dans 30 s/ })).toBeDisabled();
    // "Changer de numéro" goes back with the keyboard on the number, then forward again.
    await user.click(sheet.getByRole("button", { name: "Changer de numéro" }));
    expect(sheet.getByLabelText("Numéro de portable")).toHaveFocus();
    await user.click(sheet.getByRole("button", { name: "Recevoir le code" }));
    await sheet.findByLabelText("Code à 6 chiffres");
    const code = sheet.getByLabelText("Code à 6 chiffres");
    expect(code).toHaveFocus();
    await user.type(code, "482913");
    await user.click(sheet.getByRole("button", { name: "Valider" }));
    expect(await sheet.findByText("Code incorrect ou expiré")).toBeInTheDocument();
    codeOk = true;
    await user.click(sheet.getByRole("button", { name: "Valider" }));
    expect(await screen.findByText("Enregistré")).toBeInTheDocument();
    // Like M's site: the save carries the number encoded once more.
    expect(sent.slice(-2)).toEqual([
      { method: "GET", path: "/v1/mobilityaccounts/me/sms/check", params: { phoneNumber: "+33612345678", code: "482913" }, body: undefined },
      { method: "PUT", path: "/v1/mobilityAccounts/me/phone", params: { phoneNumber: "%2B33612345678", code: "482913" }, body: undefined },
    ]);
  });

  it("phone removal: asked again inside the sheet; M keeping it (412 / 9001) is explained", async () => {
    const me: PmgMe = { mobilityAccount: { ...ACCOUNT_ME.mobilityAccount, mobilityAccountContactDetails: { ...ACCOUNT_ME.mobilityAccount?.mobilityAccountContactDetails, mobilityAccountPhoneNumber: "0612345678" } } };
    const sent = signedIn({ me, reply: (s) => (s.method === "DELETE" ? new Response(JSON.stringify({ code: 9001 }), { status: 412 }) : undefined) });
    const user = userEvent.setup();
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Téléphone.*0612345678/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Téléphone" }));
    await user.click(sheet.getByRole("button", { name: "Retirer ce numéro" }));
    const ask = within(sheet.getByRole("group", { name: "Retirer le numéro 0612345678 ?" }));
    expect(ask.getByRole("button", { name: "Annuler" })).toHaveFocus();
    expect(sent).toHaveLength(0);
    await user.click(ask.getByRole("button", { name: "Retirer" }));
    expect(await sheet.findByText("M garde ce numéro : un de vos services en a besoin.")).toBeInTheDocument();
    expect(sent).toEqual([{ method: "DELETE", path: "/v1/mobilityAccounts/me/phone", params: {}, body: undefined }]);
  });

  it("work address: M's body with the id it replaces; postcode must have 5 digits; removal by id", async () => {
    const sent = signedIn({ addresses: [WORK] });
    const user = userEvent.setup();
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Adresse de travail.*Félix Poulat/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Adresse de travail" }));
    expect(sheet.getByLabelText("Rue")).toHaveValue("rue Félix Poulat");
    const cp = sheet.getByLabelText("Code postal");
    await user.clear(cp);
    await user.type(cp, "3810");
    expect(sheet.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
    await user.type(cp, "0");
    await user.click(sheet.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Enregistrée")).toBeInTheDocument();
    expect(sent).toEqual([
      {
        method: "PUT",
        path: "/v1/mobilityaccounts/me/addresses",
        params: { addressName: "WORK" },
        body: { addressId: 7, addressNumber: "12", addressStreet: "rue Félix Poulat", addressComplement: "", addressPostalCode: "38100", addressCity: "Grenoble", addressCountry: "France" },
      },
    ]);
    await user.click(screen.getByRole("button", { name: /Adresse de travail/ }));
    const again = within(screen.getByRole("dialog", { name: "Adresse de travail" }));
    await user.click(again.getByRole("button", { name: "Retirer l'adresse" }));
    await user.click(within(again.getByRole("group")).getByRole("button", { name: "Retirer" }));
    await vi.waitFor(() => expect(sent[sent.length - 1]).toMatchObject({ method: "DELETE", path: "/v1/mobilityaccounts/me/addresses/7" }));
  });

  // Batch 2 (photos only, like M).
  const pdf = (name: string) => new File(["%PDF-1.4 test"], name, { type: "application/pdf" });

  it("licence: Envoyer à M waits for both photos, sends M's body, then the row says Envoyé", async () => {
    const sent = signedIn();
    const user = userEvent.setup();
    const { baseElement } = renderProfil();
    await user.click(await screen.findByRole("button", { name: /Permis de conduire.*Ajouter/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Permis de conduire" }));
    const send = sheet.getByRole("button", { name: "Envoyer à M" });
    expect(send).toBeDisabled();
    await user.upload(sheet.getByLabelText(/^Recto/), pdf("recto.pdf"));
    expect(await sheet.findByRole("button", { name: "Retirer la photo recto" })).toBeInTheDocument();
    expect(send).toBeDisabled();
    await user.upload(sheet.getByLabelText(/^Verso/), pdf("verso.pdf"));
    await sheet.findByRole("button", { name: "Retirer la photo verso" });
    expect(await axe(baseElement)).toHaveNoViolations();
    // ✕ takes a photo away again.
    await user.click(sheet.getByRole("button", { name: "Retirer la photo verso" }));
    expect(send).toBeDisabled();
    await user.upload(sheet.getByLabelText(/^Verso/), pdf("verso.pdf"));
    await vi.waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    expect(await screen.findByText("Envoyé")).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "PUT", path: "/v1/mobilityAccounts/me/drivingLicense", params: {} });
    expect(sent[0].body).toEqual({
      licenseNumber: "",
      issueDate: "",
      issueLocation: "",
      hasUploadedScans: true,
      frontSideScan: expect.stringMatching(/^data:application\/pdf;base64,/),
      backSideScan: expect.stringMatching(/^data:application\/pdf;base64,/),
      status: "",
    });
  });

  it("licence: one being checked can't be changed (M refuses a new one meanwhile)", async () => {
    const me: PmgMe = { mobilityAccount: { ...ACCOUNT_ME.mobilityAccount, mobilityAccountDriver: { drivingLicence: { status: "AWAITING_VALIDATION" } } } };
    const sent = signedIn({ me });
    const user = userEvent.setup();
    renderProfil();
    const row = await screen.findByRole("button", { name: /Permis de conduire.*En vérification/ });
    await user.click(row);
    const sheet = within(screen.getByRole("dialog", { name: "Permis de conduire" }));
    expect(sheet.getByText(/Votre permis est en cours de vérification/)).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Envoyer à M" })).toBeNull();
    expect(sent).toEqual([]);
  });

  it("licence: a text file is refused before anything is sent", async () => {
    const sent = signedIn();
    const user = userEvent.setup({ applyAccept: false });
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Permis de conduire/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Permis de conduire" }));
    await user.upload(sheet.getByLabelText(/^Recto/), new File(["hi"], "a.txt", { type: "text/plain" }));
    expect(await sheet.findByRole("alert")).toHaveTextContent("Une photo (JPEG, PNG…) ou un PDF uniquement.");
    expect(sent).toEqual([]);
  });

  it("home address: optional proof sent with it; while M checks the proof it can't be changed", async () => {
    const sent = signedIn();
    const user = userEvent.setup();
    const { unmount } = renderProfil();
    await user.click(await screen.findByRole("button", { name: /Adresse de domicile.*Ajouter/ }));
    let sheet = within(screen.getByRole("dialog", { name: "Adresse de domicile" }));
    await user.type(sheet.getByLabelText("Rue"), "rue Lesdiguières");
    await user.type(sheet.getByLabelText("Code postal"), "38000");
    await user.type(sheet.getByLabelText("Ville"), "Grenoble");
    expect(sheet.getByText("(facultatif)")).toBeInTheDocument();
    await user.upload(sheet.getByLabelText(/^Ajouter/), pdf("facture.pdf"));
    await sheet.findByRole("button", { name: "Retirer la photo justificatif de domicile" });
    await user.click(sheet.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Enregistrée")).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ method: "PUT", path: "/v1/mobilityaccounts/me/addresses", params: { addressName: "HOME" } });
    expect(sent[0].body).toMatchObject({ addressStreet: "rue Lesdiguières", addressPostalCode: "38000", hasUploadedScans: true, frontSideScan: expect.stringMatching(/^data:application\/pdf/) });
    unmount();

    signedIn({ addresses: [{ addressId: 3, addressName: "HOME", addressStatus: "AWAITING_VALIDATION", addressStreet: "rue Lesdiguières", addressPostalCode: "38000", addressCity: "Grenoble", documentaryProof: { documentaryProofFiles: [{}] } }] });
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Adresse de domicile.*Lesdiguières/ }));
    sheet = within(screen.getByRole("dialog", { name: "Adresse de domicile" }));
    expect(sheet.getByText(/Votre justificatif de domicile est en cours de vérification/)).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Enregistrer" })).toBeNull();
  });
  it("home address: proof required for a Citiz member (any status), save waits for it", async () => {
    const sent = signedIn({ partners: { Citiz: "AWAITING" } });
    const user = userEvent.setup();
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Adresse de domicile.*Ajouter/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Adresse de domicile" }));
    expect(await sheet.findByText("(obligatoire pour Citiz)")).toBeInTheDocument();
    expect(sheet.queryByText("(facultatif)")).toBeNull();
    await user.type(sheet.getByLabelText("Rue"), "rue Lesdiguières");
    await user.type(sheet.getByLabelText("Code postal"), "38000");
    await user.type(sheet.getByLabelText("Ville"), "Grenoble");
    expect(sheet.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
    await user.upload(sheet.getByLabelText(/^Ajouter/), pdf("facture.pdf"));
    await sheet.findByRole("button", { name: "Retirer la photo justificatif de domicile" });
    expect(sheet.getByRole("button", { name: "Enregistrer" })).toBeEnabled();
    await user.click(sheet.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Enregistrée")).toBeInTheDocument();
    expect(sent[0].body).toMatchObject({ hasUploadedScans: true, frontSideScan: expect.stringMatching(/^data:application\/pdf/) });
  });
  it("home address: changing a VERIFIED one needs a new proof; unchanged stays optional", async () => {
    const sent = signedIn({ addresses: [{ addressId: 3, addressName: "HOME", addressStatus: "VERIFIED", addressStreet: "rue Lesdiguières", addressPostalCode: "38000", addressCity: "Grenoble" }] });
    const user = userEvent.setup();
    renderProfil();
    await user.click(await screen.findByRole("button", { name: /Adresse de domicile.*Lesdiguières/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Adresse de domicile" }));
    expect(sheet.getByText("(facultatif)")).toBeInTheDocument();
    await user.type(sheet.getByLabelText("N°"), "14");
    expect(sheet.getByText("(obligatoire pour changer une adresse vérifiée)")).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
    await user.upload(sheet.getByLabelText(/^Ajouter/), pdf("facture.pdf"));
    await sheet.findByRole("button", { name: "Retirer la photo justificatif de domicile" });
    await user.click(sheet.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Enregistrée")).toBeInTheDocument();
    expect(sent[0].body).toMatchObject({ addressNumber: "14", hasUploadedScans: true });
  });
});
