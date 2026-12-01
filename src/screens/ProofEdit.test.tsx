import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { axe } from "../test/axe";
import { AppRoutes } from "../App";
import { ROUTES, apiFetch } from "../test/fixtures";
import { ACCOUNT_ME, AIRWEB_BENEFITS } from "../test/accountFixtures";
import type { PmgMe } from "../api/types";

// Discount proofs from "Mes réductions": the same
// calls as M's site. Writes are recorded, never sent.
vi.mock("../config", async (orig) => ({
  ...(await orig<typeof import("../config")>()),
  PMG: { baseUrl: "https://pmgback.mobilites-m.fr/passmobilite-engine", apiKey: "test-key" },
}));

interface Sent {
  method: string;
  path: string;
  body: unknown;
}

function signedIn(me: PmgMe = ACCOUNT_ME) {
  localStorage.setItem("m_tokens", JSON.stringify({ access_token: "A", refresh_token: "R", expires_at: Date.now() + 3_600_000 }));
  const sent: Sent[] = [];
  const api = apiFetch({ "/routers/default/index/routes": ROUTES, "/shop/benefit/statuses": AIRWEB_BENEFITS });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname === "pmgback.mobilites-m.fr") {
        const path = url.pathname.replace("/passmobilite-engine", "");
        if (path === "/v1/mobilityAccount/me") return new Response(JSON.stringify(me), { status: 200 });
        sent.push({ method: init?.method ?? "GET", path, body: init?.body });
        return new Response("", { status: 200 });
      }
      return api(input);
    })
  );
  return sent;
}

function renderReductions() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/titres/reductions"]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const pdf = (name: string) => new File(["%PDF-1.4 test"], name, { type: "application/pdf" });

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("Réductions: sending a proof", () => {
  it("student with an INE: type, INE, consent, then M's multipart form; the row says Envoyé", async () => {
    const sent = signedIn();
    const user = userEvent.setup();
    const { baseElement } = renderReductions();
    const mReso = within(await screen.findByRole("list", { name: "M réso" }));
    await user.click(mReso.getByRole("button", { name: /^Etudiant.*Justificatif étudiant/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Justificatif étudiant" }));
    const send = sheet.getByRole("button", { name: "Envoyer à M" });
    await user.click(sheet.getByRole("radio", { name: /boursier/ }));
    expect(sheet.getByRole("radio", { name: /boursier/ })).toHaveAttribute("aria-checked", "true");
    await user.type(sheet.getByLabelText("N° INE (Identifiant National Etudiant)"), "123456789ab");
    expect(send).toBeDisabled(); // consent not given yet
    await user.click(sheet.getByRole("switch", { name: /J'autorise M TAG/ }));
    expect(await axe(baseElement)).toHaveNoViolations();
    await user.click(send);
    expect(await screen.findByText("Envoyé")).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "POST", path: "/v1/profiles/mobilityAccount/100001/profileType/STUDENT/_add" });
    const form = sent[0].body as FormData;
    expect(JSON.parse(String(form.get("additionalData")))).toEqual({ type: "SCHOLARSHIP", ine: "123456789AB" });
    expect(form.getAll("files")).toEqual([]);
  });

  it("student without an INE: one document is enough, sent as M's « files »", async () => {
    const sent = signedIn();
    const user = userEvent.setup();
    renderReductions();
    const mReso = within(await screen.findByRole("list", { name: "M réso" }));
    await user.click(mReso.getByRole("button", { name: /^Etudiant/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Justificatif étudiant" }));
    await user.click(sheet.getByRole("button", { name: "Pas de n° INE ? Envoyer un justificatif" }));
    await user.upload(sheet.getByLabelText(/^Document 1/), pdf("contrat.pdf"));
    await sheet.findByRole("button", { name: "Retirer la photo document 1" });
    await user.click(sheet.getByRole("switch", { name: /J'autorise M TAG/ }));
    await user.click(sheet.getByRole("button", { name: "Envoyer à M" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const form = sent[0].body as FormData;
    expect(JSON.parse(String(form.get("additionalData")))).toEqual({ type: "NO_SCHOLARSHIP", ine: null });
    const files = form.getAll("files") as File[];
    expect(files.map((f) => [f.name, f.type])).toEqual([["justificatif-1.pdf", "application/pdf"]]);
  });

  it("M'Pro: M's message, the link to the M'Pro space, then the request (a GET, as on M's site)", async () => {
    const sent = signedIn();
    const user = userEvent.setup();
    renderReductions();
    const mReso = within(await screen.findByRole("list", { name: "M réso" }));
    await user.click(mReso.getByRole("button", { name: /^M'Pro/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Justificatif M'Pro" }));
    expect(sheet.getByRole("link", { name: /Créer mon espace M'Pro/ })).toHaveAttribute("href", "https://inscriptionpro.reso-m.fr/connexion");
    await user.click(sheet.getByRole("button", { name: "Faire ma demande" }));
    await vi.waitFor(() => expect(sent).toEqual([{ method: "GET", path: "/v1/mobilityAccount/documentaryProof/100001/mpro", body: undefined }]));
  });

  it("disability card (another network): both photos as data URLs; low-income fares open M's site", async () => {
    const sent = signedIn();
    const user = userEvent.setup();
    renderReductions();
    const mReso = within(await screen.findByRole("list", { name: "M réso" }));
    expect(mReso.getByRole("link", { name: /^QFA/ })).toHaveAttribute("href", "https://pass.mobilites-m.fr/mypass/account");
    await user.click(screen.getByRole("button", { name: /Autres réseaux/ }));
    const others = within(screen.getByRole("list", { name: "Autres réseaux" }));
    await user.click(others.getByRole("button", { name: /^GRESI_INVALIDE/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Carte mobilité inclusion" }));
    await user.upload(sheet.getByLabelText(/^Recto/), pdf("recto.pdf"));
    await user.upload(sheet.getByLabelText(/^Verso/), pdf("verso.pdf"));
    await sheet.findByRole("button", { name: "Retirer la photo verso" });
    await user.click(sheet.getByRole("button", { name: "Envoyer à M" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/v1/mobilityAccount/documentaryProof/100001/disability" });
    const body = JSON.parse(String(sent[0].body));
    expect(body.imgDataFront).toMatch(/^data:application\/pdf;base64,/);
    expect(body.imgDataBack).toMatch(/^data:application\/pdf;base64,/);
  });

  it("identity not validated yet: nothing to send here, M's site instead", async () => {
    const me: PmgMe = {
      mobilityAccount: { ...ACCOUNT_ME.mobilityAccount, mobilityAccountIdentity: { ...ACCOUNT_ME.mobilityAccount?.mobilityAccountIdentity, mobilityAccountIdentityStatus: "AWAITING_VALIDATION" } },
    };
    const sent = signedIn(me);
    const user = userEvent.setup();
    renderReductions();
    const mReso = within(await screen.findByRole("list", { name: "M réso" }));
    await user.click(mReso.getByRole("button", { name: /^M'Pro/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Justificatif M'Pro" }));
    expect(sheet.getByText(/Votre pièce d'identité doit d'abord être validée/)).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Faire ma demande" })).toBeNull();
    expect(sent).toEqual([]);
  });
});
