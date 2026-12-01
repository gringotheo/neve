import { useQuery } from "@tanstack/react-query";
import { airwebFetch } from "../auth/pmg";
import type { AirwebTicket } from "../api/types";
import { useSession } from "./useSession";

/**
 * The signed-in user's tickets from Airweb (M's ticketing provider). Kept in memory only (they
 * are personal data): nothing is written to the device. Refreshed when Titres opens again.
 */
export function useTickets() {
  const signedIn = useSession();
  return useQuery({
    queryKey: ["airweb", "tickets"],
    queryFn: () => airwebFetch<AirwebTicket[]>("/shop/customer/wallet/tickets"),
    enabled: signedIn,
    staleTime: 30_000,
    select: (list) => (Array.isArray(list) ? list : []),
  });
}
