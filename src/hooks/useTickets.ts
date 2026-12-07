import { useQuery } from "@tanstack/react-query";
import { airwebFetch, PmgError } from "../auth/pmg";
import { AuthError } from "../auth/keycloak";
import type { AirwebTicket } from "../api/types";
import { readSavedTickets, saveTickets } from "../lib/savedTickets";
import { noteNoNetwork } from "../store/connection";
import { useSession } from "./useSession";

const savedAts = new WeakMap<AirwebTicket[], number>();

/** When the list shown was saved, if it is the copy kept on the device (no network): else undefined. */
export function ticketsSavedAt(list: AirwebTicket[] | undefined): number | undefined {
  return list ? savedAts.get(list) : undefined;
}

/** No answer at all (offline, or the session couldn't be renewed for lack of network). */
function noNetwork(e: unknown): boolean {
  return (e instanceof PmgError && e.status === 0) || (e instanceof AuthError && e.kind === "failed");
}

/**
 * The signed-in user's tickets from Airweb (M's ticketing provider). The last list is kept on
 * the device (`lib/savedTickets`) and shown when there is no network.
 */
export function useTickets() {
  const signedIn = useSession();
  return useQuery({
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
        savedAts.set(saved.tickets, saved.at);
        return saved.tickets;
      }
    },
    enabled: signedIn,
    staleTime: 30_000,
  });
}

