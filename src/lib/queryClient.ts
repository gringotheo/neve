import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      // Always try, even when the phone says it's offline: the service worker may answer from
      // its saved copy (map, timetables, the line's saved day).
      networkMode: "always",
      refetchOnWindowFocus: false,
    },
  },
});
