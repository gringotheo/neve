import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useSettings } from "../store/settings";
import { useApplySettings } from "./useApplySettings";

const app = window as Window & { Capacitor?: unknown };

afterEach(() => {
  delete app.Capacitor;
  useSettings.setState({ theme: "system" });
});

describe("clock colour in the iPhone app", () => {
  it("follows the app's theme", () => {
    const nativePromise = vi.fn(() => Promise.resolve());
    app.Capacitor = { nativePromise };
    useSettings.setState({ theme: "dark" });
    renderHook(() => useApplySettings());
    expect(nativePromise).toHaveBeenLastCalledWith("SystemBars", "setStyle", { style: "DARK" });
    act(() => useSettings.setState({ theme: "light" }));
    expect(nativePromise).toHaveBeenLastCalledWith("SystemBars", "setStyle", { style: "LIGHT" });
  });

  it("stays silent when the app refuses", async () => {
    const nativePromise = vi.fn(() => Promise.reject(new Error("no plugin")));
    app.Capacitor = { nativePromise };
    renderHook(() => useApplySettings());
    await act(async () => undefined);
    expect(nativePromise).toHaveBeenCalled();
  });
});
