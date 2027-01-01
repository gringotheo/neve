import { useQuery } from "@tanstack/react-query";
import { airwebFetch } from "../auth/pmg";
import type { AirwebTicket } from "../api/types";
import { markSaved, savedAtOf } from "../lib/savedCopy";
import { readSavedTickets, saveTickets } from "../lib/savedTickets";
import { noteNoNetwork } from "../store/connection";
import { useSession } from "./useSession";
import { noNetwork, useRetryWhenBack } from "./useRetryWhenBack";

/**
 * The signed-in user's tickets from Airweb (M's ticketing provider). The last list is kept on
 * the device (`lib/savedTickets`) and shown when there is no network.
 */
export function useTickets() {
  const signedIn = useSession();
  const query = useQuery({
    queryKey: ["airweb", "tickets"],
    queryFn: async () => {
      try {
        const answer = await airwebFetch<AirwebTicket[]>("/shop/customer/wallet/tickets");
        const list = Array.isArray(answer) ? answer : [];
        saveTickets(list);
        return list;
      } catch (e) {
        const saved = noNetwork(e) ? readSavedTickets() : null;
        if (!saved) throw e;
        noteNoNetwork();
        markSaved(saved.tickets, saved.at);
        return saved.tickets;
      }
    },
    enabled: signedIn,
    staleTime: 30_000,
  });
  // The kept copy (and its "Hors ligne" note) gives way to the live list once the network is back.
  useRetryWhenBack(savedAtOf(query.data) !== undefined, query.refetch);
  return query;
}

