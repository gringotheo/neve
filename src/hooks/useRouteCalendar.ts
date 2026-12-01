import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchRouteCalendar } from "../api/client";
import { noServiceCheck } from "../lib/serviceDays";

/** "Does this line not run that day?" from M's line calendar (1 kB, kept a day). */
export function useNoService(routeId: string | null): (date: string) => boolean {
  const cal = useQuery({
    queryKey: ["routeCalendar", routeId],
    queryFn: ({ signal }) => fetchRouteCalendar(routeId!, signal),
    enabled: !!routeId,
    staleTime: 24 * 60 * 60 * 1000,
  });
  return useMemo(() => noServiceCheck(cal.data), [cal.data]);
}
