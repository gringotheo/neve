import { useQuery } from "@tanstack/react-query";
import { fetchAirQuality } from "../api/client";
import { AIR_INSEE, summarizeAir } from "../lib/air";

/** Grenoble's air quality (10 kB; Atmo publishes once a day): kept an hour. */
export function useAir() {
  return useQuery({
    queryKey: ["air", AIR_INSEE],
    queryFn: async ({ signal }) => summarizeAir(await fetchAirQuality(AIR_INSEE, signal)),
    staleTime: 60 * 60 * 1000,
  });
}
