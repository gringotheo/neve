import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { apiFetch } from "../test/fixtures";
import { useFavorites } from "../store/favorites";
import { useWidgetBridge } from "./useWidgetBridge";

const app = window as Window & { Capacitor?: unknown };
let fetched: ReturnType<typeof vi.fn>;
/** What the fake app holds for the next `takeStop`, given once like the real one. */
let pending: string | undefined;

const nativePromise = vi.fn((...[, method]: [string, string, Record<string, string>]): Promise<unknown> => {
  if (method !== "takeStop") return Promise.resolve();
  const stop = pending;
  pending = undefined;
  return Promise.resolve(stop ? { stop } : {});
});

const saved = () =>
  nativePromise.mock.calls
    .filter(([plugin, method]) => plugin === "NeveWidget" && method === "save")
    .map(([, , options]) => JSON.parse(options.data) as { stops: { id: string }[]; routes: Record<string, unknown> });
const ids = (n: number) => saved()[n].stops.map((s) => s.id);

function render(path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(
    () => {
      useWidgetBridge();
      const { pathname, search } = useLocation();
      return { url: pathname + search, how: useNavigationType() };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <StrictMode>
          <QueryClientProvider client={client}>
            <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
          </QueryClientProvider>
        </StrictMode>
      ),
    }
  );
}

const tap = (stop: string) =>
  act(async () => {
    pending = stop;
    window.dispatchEvent(new Event("neve:widget"));
  });

beforeEach(() => {
  fetched = vi.fn(apiFetch());
  vi.stubGlobal("fetch", fetched);
  pending = undefined;
  nativePromise.mockClear();
  app.Capacitor = { nativePromise };
  useFavorites.setState({ stops: ["SEM:GENVH"] });
});

afterEach(() => {
  delete app.Capacitor;
  useFavorites.setState({ stops: [] });
});

describe("the widget's snapshot", () => {
  it("is sent once, then again when a favourite is added or moved", async () => {
    const { rerender } = render();
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(ids(0)).toEqual(["SEM:GENVH"]);
    expect(saved()[0].routes).toHaveProperty("SEM:A");
    rerender();
    expect(saved()).toHaveLength(1);
    act(() => useFavorites.getState().toggleStop("SEM:GENCHAV"));
    expect(ids(1)).toEqual(["SEM:GENVH", "SEM:GENCHAV"]);
    act(() => useFavorites.getState().moveStop(1, 0));
    expect(ids(2)).toEqual(["SEM:GENCHAV", "SEM:GENVH"]);
    expect(saved()).toHaveLength(3);
  });

  it("does not ask for the stop list without a favourite", async () => {
    useFavorites.setState({ stops: [] });
    render();
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0].stops).toEqual([]);
    expect(fetched.mock.calls.filter(([url]) => String(url).includes("clusters"))).toEqual([]);
  });

  it("stays silent on an app without the widget", async () => {
    const old = vi.fn(() => Promise.reject(new Error("not implemented")));
    app.Capacitor = { nativePromise: old };
    const { result } = render();
    await waitFor(() => expect(old).toHaveBeenCalledWith("NeveWidget", "save", expect.anything()));
    expect(result.current.url).toBe("/");
  });

  it("does nothing and asks M nothing in a browser", async () => {
    delete app.Capacitor;
    pending = "SEM:GENCHAV";
    const { result } = render();
    await tap("SEM:GENCHAV");
    expect(fetched).not.toHaveBeenCalled();
    expect(nativePromise).not.toHaveBeenCalled();
    expect(result.current.url).toBe("/");
  });
});

describe("a tap on the widget", () => {
  it("opens the stop held at start", async () => {
    pending = "SEM:GENCHAV";
    const { result } = render("/reglages");
    await waitFor(() => expect(result.current.url).toBe("/?arret=SEM%3AGENCHAV"));
    expect(result.current.how).toBe("PUSH");
  });

  it("opens a stop tapped while the app runs, one stop replacing another", async () => {
    const { result } = render();
    await tap("SEM:GENCHAV");
    expect(result.current).toEqual({ url: "/?arret=SEM%3AGENCHAV", how: "PUSH" });
    await tap("SEM:GENVH");
    expect(result.current).toEqual({ url: "/?arret=SEM%3AGENVH", how: "REPLACE" });
  });

  it("ignores a bad code", async () => {
    const { result } = render("/reglages");
    await tap("not a stop");
    expect(result.current.url).toBe("/reglages");
  });

  it("stops listening when the page goes", async () => {
    const { unmount } = render();
    unmount();
    nativePromise.mockClear();
    await tap("SEM:GENCHAV");
    expect(nativePromise).not.toHaveBeenCalled();
  });
});
