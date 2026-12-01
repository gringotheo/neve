import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchPlaces } from "../api/client";
import { rankPlaces, splitHouseNumber } from "../lib/places";
import { fold } from "../lib/search";

const DAY = 24 * 60 * 60 * 1000;

/** `value`, once it has stopped changing for `ms` (typing: one request per pause, not per key). */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** Streets and places from M for a typed query (3 letters or more), best first. */
export function usePlaces(query: string) {
  const settled = useSettled(query, 250);
  const { number, rest } = splitHouseNumber(settled);
  const key = fold(rest).replace(/\s+/g, " ").trim();
  const enabled = key.length >= 3;
  const q = useQuery({
    queryKey: ["places", key],
    queryFn: ({ signal }) => fetchPlaces(rest, signal),
    enabled,
    staleTime: DAY,
  });
  const places = useMemo(() => (q.data ? rankPlaces(q.data, number) : []), [q.data, number]);
  return { places: enabled ? places : [], loading: enabled && q.isPending, error: enabled && q.isError };
}
