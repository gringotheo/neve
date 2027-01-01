import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { noteLiveAnswer, noteNoNetwork, useConnection } from "../store/connection";
import { PmgError } from "../auth/pmg";
import { fetchRoutes } from "../api/client";
import { noNetwork, useCheckWhenOffline, useRetryWhenBack } from "./useRetryWhenBack";
import { savedAtOf } from "../lib/savedCopy";
import { queryDefaults } from "../lib/queryClient";

describe("retry when the network is back", () => {
  it("retries once any request answers live again", () => {
    noteNoNetwork();
    const retry = vi.fn();
    renderHook(() => useRetryWhenBack(true, retry));
    expect(retry).not.toHaveBeenCalled();
    act(() => noteLiveAnswer(Date.now()));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("retries when the phone says it is online, while nothing has answered yet", () => {
    noteNoNetwork();
    const retry = vi.fn();
    renderHook(() => useRetryWhenBack(true, retry));
    act(() => void window.dispatchEvent(new Event("online")));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("does nothing when nothing kept from offline is on screen", () => {
    noteNoNetwork();
    const retry = vi.fn();
    renderHook(() => useRetryWhenBack(false, retry));
    act(() => void window.dispatchEvent(new Event("online")));
    act(() => noteLiveAnswer(Date.now()));
    expect(retry).not.toHaveBeenCalled();
  });

  it("waits 10 s before a second retry, so a server that stays down isn't hammered", () => {
    vi.useFakeTimers();
    noteNoNetwork();
    const retry = vi.fn();
    renderHook(() => useRetryWhenBack(true, retry));
    act(() => noteLiveAnswer(Date.now()));
    expect(retry).toHaveBeenCalledTimes(1);
    act(() => noteNoNetwork());
    act(() => noteLiveAnswer(Date.now()));
    expect(retry).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(10_000));
    expect(retry).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("counts only a missing answer as no network, not an error M sent", () => {
    expect(noNetwork(new PmgError(0, "network"))).toBe(true);
    expect(noNetwork(new PmgError(500, "HTTP 500"))).toBe(false);
  });
});

describe("checking whether M answers again, while the app says \"Hors ligne\"", () => {
  const wrapper = (client = new QueryClient()) =>
    function Wrapper({ children }: { children: ReactNode }) {
      return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    };

  it("asks M when the phone says it is online, even on a screen that shows saved data fine", () => {
    noteNoNetwork();
    const check = vi.fn();
    renderHook(() => useCheckWhenOffline(check), { wrapper: wrapper() });
    expect(check).not.toHaveBeenCalled();
    act(() => void window.dispatchEvent(new Event("online")));
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("asks every 30 s while offline (a tunnel never says online), and stops once M answers", () => {
    vi.useFakeTimers();
    noteNoNetwork();
    const check = vi.fn();
    renderHook(() => useCheckWhenOffline(check), { wrapper: wrapper() });
    act(() => void vi.advanceTimersByTime(30_000));
    expect(check).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(30_000));
    expect(check).toHaveBeenCalledTimes(2);
    act(() => noteLiveAnswer(Date.now()));
    act(() => void vi.advanceTimersByTime(90_000));
    expect(check).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("asks nothing while online", () => {
    vi.useFakeTimers();
    const check = vi.fn();
    renderHook(() => useCheckWhenOffline(check), { wrapper: wrapper() });
    act(() => void window.dispatchEvent(new Event("online")));
    act(() => void vi.advanceTimersByTime(90_000));
    expect(check).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("waits 10 s between two checks", () => {
    vi.useFakeTimers();
    noteNoNetwork();
    const check = vi.fn();
    renderHook(() => useCheckWhenOffline(check), { wrapper: wrapper() });
    act(() => void window.dispatchEvent(new Event("online")));
    act(() => void window.dispatchEvent(new Event("online")));
    expect(check).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(10_000));
    expect(check).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("once M answers, asks again for what is on screen from the saved copy", async () => {
    const savedAt = String(Date.now() - 60_000);
    const fetchMock = vi.fn(async () => new Response("[]", { status: 200, headers: { "x-saved-at": savedAt } }));
    vi.stubGlobal("fetch", fetchMock);
    const client = new QueryClient();
    renderHook(
      () => {
        useCheckWhenOffline(() => undefined);
        return useQuery({ queryKey: ["routes"], queryFn: ({ signal }) => fetchRoutes(signal) });
      },
      { wrapper: wrapper(client) }
    );
    await waitFor(() => expect(useConnection.getState().offline).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockImplementation(async () => new Response("[]", { status: 200 }));
    act(() => noteLiveAnswer(Date.now()));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("follows the latest answer's origin, even when live and saved copy hold the same data", async () => {
    const savedAt = String(Date.now() - 60_000);
    const saved = async () => Response.json([{ id: "SEM:A" }], { headers: { "x-saved-at": savedAt } });
    const live = async () => Response.json([{ id: "SEM:A" }]);
    const fetchMock = vi.fn(live);
    vi.stubGlobal("fetch", fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: queryDefaults } });
    const { result } = renderHook(() => useQuery({ queryKey: ["routes"], queryFn: ({ signal }) => fetchRoutes(signal) }), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.data).toBeDefined());
    const first = result.current.data;

    fetchMock.mockImplementation(saved);
    // The query's own data: what every reader of the mark gets.
    const ask = async () => (await act(() => result.current.refetch())).data;
    const copy = await ask();
    expect(savedAtOf(copy)).toBe(Number(savedAt));
    // The same saved copy again is the same data: nothing to redraw.
    expect(await ask()).toBe(copy);

    fetchMock.mockImplementation(live);
    const again = await ask();
    expect(savedAtOf(again)).toBeUndefined();
    expect(again).toEqual(first);
  });
});
