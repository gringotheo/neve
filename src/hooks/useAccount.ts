import { useQuery } from "@tanstack/react-query";
import { airwebFetch, PmgError, pmgFetch } from "../auth/pmg";
import type { AirwebBenefit, AirwebOrder, PmgMe, PmgServiceFunction } from "../api/types";
import { profileOf, serviceSections } from "../lib/account";
import { useSession } from "./useSession";

// The M account, read only. Every answer is personal data: kept in memory only (React
// Query), never written to the device, gone at "Se déconnecter" (the page leaves for M's logout).
// Paths and shapes seen live.

const list = <T,>(x: T[] | null | undefined): T[] => (Array.isArray(x) ? x : []);

/** pmgback `/v1/mobilityAccount/me`: name, e-mail, identity + photo status. */
export function useProfile() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ["account", "me"],
    queryFn: () => pmgFetch<PmgMe>("/v1/mobilityAccount/me"),
    enabled: signedIn,
    staleTime: 60_000,
    select: profileOf,
  });
}

/** Airweb `/shop/benefit/statuses`: the reductions and the proofs each one asks for. */
export function useBenefits() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ["account", "benefits"],
    queryFn: () => airwebFetch<AirwebBenefit[]>("/shop/benefit/statuses"),
    enabled: signedIn,
    staleTime: 60_000,
    select: list,
  });
}

/** Airweb `/shop/customer/orders`: tickets bought in the M app. */
export function useOrders() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ["account", "orders"],
    queryFn: () => airwebFetch<AirwebOrder[]>("/shop/customer/orders"),
    enabled: signedIn,
    staleTime: 60_000,
    select: list,
  });
}

/**
 * pmgback `/v1/cms/servicefunctions`: M's catalogue of service links. The same for everyone and
 * big (≈ 1.7 MB: base64 icons), so fetched once per visit.
 */
export function useServices() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ["account", "services"],
    queryFn: () => pmgFetch<PmgServiceFunction[]>("/v1/cms/servicefunctions"),
    enabled: signedIn,
    staleTime: Infinity,
    select: (x) => serviceSections(list(x)),
  });
}

/**
 * pmgback `/v1/partners/me`: the partner services the account is in, `{serviceId: status}`
 * (`{}` when none, seen live). Read for the home proof (Citiz needs it).
 */
export function usePartners() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ["account", "partners"],
    queryFn: () => pmgFetch<Record<string, string>>("/v1/partners/me"),
    enabled: signedIn,
    staleTime: 60_000,
  });
}

/**
 * Sur-Mesure: the bill to come and the monthly invoices paid. pmgback answers the bill with 404
 * "Bills not found" when nothing is due; a bill's own shape is not seen yet, so
 * only "one is due" is read from it.
 */
export function useSurMesure(accountId: string | null | undefined) {
  const signedIn = useSession();
  const upcoming = useQuery({
    queryKey: ["account", "upcoming", accountId],
    queryFn: async () => {
      try {
        const bill = await pmgFetch<unknown>(`/v1/bill/payments/${encodeURIComponent(accountId ?? "")}/upcoming`);
        return bill !== null && !(Array.isArray(bill) && bill.length === 0);
      } catch (e) {
        if (e instanceof PmgError && e.status === 404) return false;
        throw e;
      }
    },
    enabled: signedIn && !!accountId,
    staleTime: 60_000,
  });
  const invoices = useQuery({
    queryKey: ["account", "invoices"],
    queryFn: () => pmgFetch<unknown[]>("/v1/mobilityAccount/invoices/me/month/paid"),
    enabled: signedIn,
    staleTime: 60_000,
    select: (x) => list(x).length,
  });
  return { upcoming, invoices };
}

/** pmgback `/v1/payment/me/list`: saved means of payment (`[]` seen; an entry's shape not yet). */
export function usePaymentMeans() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ["account", "payment"],
    queryFn: () => pmgFetch<unknown[]>("/v1/payment/me/list"),
    enabled: signedIn,
    staleTime: 60_000,
    select: (x) => list(x).length,
  });
}
