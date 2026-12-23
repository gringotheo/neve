import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchRouteCalendar } from "../api/client";
import { noServiceCheck, serviceCheck, type ServiceDay } from "../lib/serviceDays";
import { wallAt } from "../lib/timetable";

/** M's line calendar (1 kB, kept a day). */
function useRouteCalendar(routeId: string | null) {
  return useQuery({
    queryKey: ["routeCalendar", routeId],
    queryFn: ({ signal }) => fetchRouteCalendar(routeId!, signal),
    enabled: !!routeId,
    staleTime: 24 * 60 * 60 * 1000,
  });
}

/** "Does this line not run that day?" from M's line calendar. */
export function useNoService(routeId: string | null): (date: string) => boolean {
  const cal = useRouteCalendar(routeId);
  return useMemo(() => noServiceCheck(cal.data), [cal.data]);
}

/** M's answer for today, or that there is none yet. */
export type ServiceToday = ServiceDay | "loading" | "failed";

/** Does the line run today, in Grenoble? "unknown" = M answered and says nothing about today. */
export function useServiceToday(routeId: string | null): { today: ServiceToday; retry: () => void } {
  const cal = useRouteCalendar(routeId);
  const check = useMemo(() => serviceCheck(cal.data), [cal.data]);
  const today = !routeId || cal.data ? check(wallAt(Date.now()).date) : cal.isError ? "failed" : "loading";
  return { today, retry: () => void cal.refetch() };
}
