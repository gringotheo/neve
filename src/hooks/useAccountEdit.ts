import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PmgError, pmgFetch, pmgSend } from "../auth/pmg";
import type { PmgAddress, PmgDrivingLicenceBody } from "../api/types";
import { addressesOf, type EditableAddress } from "../lib/accountEdit";
import { useSession } from "./useSession";

// The same calls M's own site
// makes, with the same values. After each change the profile is read
// again from M, so the page shows what M kept, never what we guessed.

const ME = ["account", "me"] as const;
const ADDRESSES = ["account", "addresses"] as const;

/** pmgback `GET /v1/mobilityaccounts/me/addresses` → the billing and work address. */
export function useAddresses() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ADDRESSES,
    queryFn: () => pmgFetch<PmgAddress[]>("/v1/mobilityaccounts/me/addresses"),
    enabled: signedIn,
    staleTime: 60_000,
    select: addressesOf,
  });
}

function useEdit<V>(run: (v: V) => Promise<unknown>, reread: readonly (readonly string[])[] = [ME]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => Promise.all(reread.map((k) => qc.invalidateQueries({ queryKey: k }))),
  });
}

/** Phone, step 1: M texts a 6-digit code to the number. */
export const useSendSms = () =>
  useMutation({ mutationFn: (phone: string) => pmgSend("POST", "/v1/mobilityaccounts/me/sms", { phoneNumber: phone }) });

/**
 * Phone, step 2: check the code, then save the number with it (M's site does both, in this
 * order). M's site encodes the number once more for the save (`encodeURIComponent`): kept, so a
 * "+33…" number reaches pmgback exactly as it does from M.
 */
export const useSavePhone = () =>
  useEdit(async ({ phone, code }: { phone: string; code: string }) => {
    await pmgSend("GET", "/v1/mobilityaccounts/me/sms/check", { phoneNumber: phone, code });
    await pmgSend("PUT", "/v1/mobilityAccounts/me/phone", { phoneNumber: encodeURIComponent(phone), code });
  });

export const useDeletePhone = () => useEdit(() => pmgSend("DELETE", "/v1/mobilityAccounts/me/phone"));

/** 412 + 9001: M keeps the number (a service needs it). */
export const phoneLocked = (e: unknown) => e instanceof PmgError && e.status === 412 && String(e.code) === "9001";

export const useSaveOura = () =>
  useEdit((n: string) => pmgSend("PUT", "/v1/mobilityAccounts/me/ouraCard", { ouraCardNumber: n }));
export const useDeleteOura = () => useEdit(() => pmgSend("DELETE", "/v1/mobilityAccounts/me/ouraCard"));

/** Thrown when M says another account already has this plate. */
export class PlateTaken extends Error {}

/**
 * Plate: M's site first asks whether another account has it (a truthy answer = taken; a failed
 * check doesn't block, as on M's site), then saves.
 */
export const useSavePlate = () =>
  useEdit(async (plate: string) => {
    const taken = await pmgSend<unknown>("GET", "/v1/mobilityAccounts/me/registrationPlate/check", { registrationPlate: plate }).catch(
      () => false
    );
    if (taken) throw new PlateTaken();
    await pmgSend("PUT", "/v1/mobilityAccounts/me/registrationPlate", { registrationPlate: plate });
  });
export const useDeletePlate = () =>
  useEdit((plate: string) => pmgSend("DELETE", "/v1/mobilityAccounts/me/registrationPlate", { registrationPlate: plate }));

export const useSaveAddress = () =>
  useEdit(
    ({ kind, address }: { kind: EditableAddress; address: PmgAddress }) =>
      pmgSend("PUT", "/v1/mobilityaccounts/me/addresses", { addressName: kind }, address),
    [ME, ADDRESSES]
  );
export const useDeleteAddress = () =>
  useEdit((id: string) => pmgSend("DELETE", `/v1/mobilityaccounts/me/addresses/${encodeURIComponent(id)}`), [ME, ADDRESSES]);

/** Driving licence (batch 2): the two photos, as M's site sends them (`licenceToSend`). */
export const useSaveLicence = () =>
  useEdit((body: PmgDrivingLicenceBody) => pmgSend("PUT", "/v1/mobilityAccounts/me/drivingLicense", {}, body));

// ---------- Discount proofs ----------
// After a send, the benefits are read again (Airweb reports what M validated).
const BENEFITS = ["account", "benefits"] as const;

/** Disability card: both photos as data URLs, as M's site sends them. */
export const useSendDisability = () =>
  useEdit(
    ({ accountId, front, back }: { accountId: string; front: string; back: string }) =>
      pmgSend("POST", `/v1/mobilityAccount/documentaryProof/${encodeURIComponent(accountId)}/disability`, {}, { imgDataFront: front, imgDataBack: back }),
    [ME, BENEFITS]
  );

/** M'Pro: M's site files the request with a GET (nothing to upload). */
export const useRequestMpro = () =>
  useEdit(
    (accountId: string) => pmgSend("GET", `/v1/mobilityAccount/documentaryProof/${encodeURIComponent(accountId)}/mpro`),
    [ME, BENEFITS]
  );

/** Student: M's multipart form (`additionalData` JSON, plus `files` when there is no INE). */
export const useSendStudent = () =>
  useEdit(
    ({ accountId, form }: { accountId: string; form: FormData }) =>
      pmgSend("POST", `/v1/profiles/mobilityAccount/${encodeURIComponent(accountId)}/profileType/STUDENT/_add`, {}, form),
    [ME, BENEFITS]
  );
