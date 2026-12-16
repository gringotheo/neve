import type { QueryClient } from "@tanstack/react-query";

/** M's answers the app asks for once a day: lines, logo shapes, map lines, stops. */
const DAY_KEYS = [["routes"], ["routeTypes"], ["lineShapes"], ["clusters"]] as const;

/**
 * On the very first visit the service worker takes over after the app has already asked M for
 * this data, so none of it is saved for offline use (offline, line logos lost their shape). Once
 * it takes over, ask again so it keeps a copy. Later visits are covered from the start.
 */
export function saveDayDataOnFirstInstall(
  queryClient: QueryClient,
  sw: Pick<ServiceWorkerContainer, "controller" | "addEventListener"> | undefined = navigator.serviceWorker
): void {
  if (!sw || sw.controller) return;
  sw.addEventListener(
    "controllerchange",
    () => {
      for (const queryKey of DAY_KEYS) void queryClient.refetchQueries({ queryKey, exact: true });
    },
    { once: true }
  );
}
