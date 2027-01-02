import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import TransitMap, { type TransitMapProps } from "./TransitMap";

// Only what a turn needs: the events, whether it moves, and the camera calls.
const fake = vi.hoisted(() => {
  const listeners = new Map<string, Set<() => void>>();
  const calls = { setPadding: 0, cameraForBounds: 0 };
  const state = { moving: false, zooming: false };
  const on = (type: string, fn: unknown) => {
    if (typeof fn !== "function") return; // per-layer listeners
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(fn as () => void);
  };
  const fire = (type: string) => [...(listeners.get(type) ?? [])].forEach((fn) => fn());
  const known: Record<string, unknown> = {
    on,
    once: (type: string, fn: () => void) => {
      const one = () => {
        listeners.get(type)!.delete(one);
        fn();
      };
      on(type, one);
    },
    isMoving: () => state.moving,
    isZooming: () => state.zooming,
    setPadding: () => (calls.setPadding += 1),
    cameraForBounds: () => void (calls.cameraForBounds += 1),
    getCanvas: () => document.createElement("canvas"),
    getStyle: () => ({ layers: [] }),
    getSource: () => ({ setData: () => {} }),
    getPadding: () => ({ top: 0, left: 0, right: 0, bottom: 0 }),
    getZoom: () => 12,
    unproject: () => [0, 0],
    touchZoomRotate: { disableRotation: () => {} },
  };
  const map = new Proxy(known, { get: (t, key: string) => (key in t ? t[key] : () => undefined) });
  return { listeners, calls, state, fire, map };
});

vi.mock("maplibre-gl", () => ({
  Map: function FakeMap() {
    return fake.map;
  },
  AttributionControl: function () {},
  LngLatBounds: class {
    extend() {}
    isEmpty() {
      return false;
    }
  },
  setWorkerUrl: () => {},
}));
vi.mock("./poiImages", async (original) => ({ ...(await original<object>()), addPoiImages: () => {}, addLivePin: () => {} }));

const props = {
  visible: { tram: true },
  selectedStop: null,
  selectedLine: "SEM:A",
  lines: { type: "FeatureCollection", features: [{ type: "Feature", properties: { id: "SEM:A" }, geometry: { type: "MultiLineString", coordinates: [[[5.7, 45.1]]] } }] },
  onSelectStop: () => {},
  position: null,
  positionRequest: 0,
  theme: "light",
  label: "Carte",
  attribution: "",
  unavailableText: "",
} as unknown as TransitMapProps;
const phone = <TransitMap {...props} frame={{ bottom: 300, size: "medium" }} wide={false} />;
const wide = <TransitMap {...props} frame={null} wide />;

async function made() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 8, sources: {}, layers: [] }))));
  const view = render(phone);
  await waitFor(() => expect(fake.listeners.has("resize")).toBe(true));
  return view;
}

afterEach(() => {
  fake.listeners.clear();
  fake.state.moving = false;
  fake.state.zooming = false;
  fake.calls.setPadding = 0;
  fake.calls.cameraForBounds = 0;
  vi.unstubAllGlobals();
});

describe("a turned phone", () => {
  it("still frames an open line when turned before the map was ready", async () => {
    const view = await made();
    view.rerender(wide);
    view.rerender(phone);
    act(() => fake.fire("style.load"));
    expect(fake.calls.cameraForBounds).toBe(1);
  });

  it("lets a move end before setting the padding, once for several turns", async () => {
    await made();
    const before = fake.calls.setPadding;
    fake.state.moving = true;
    for (let i = 0; i < 3; i++) fake.fire("resize");
    expect(fake.calls.setPadding).toBe(before);
    expect(fake.listeners.get("moveend")?.size).toBe(1);
    fake.state.moving = false;
    fake.fire("moveend");
    expect(fake.calls.setPadding).toBe(before + 1);
  });

  it("does not wait for a follow slide, only for a flight that zooms", async () => {
    const view = await made();
    view.rerender(<TransitMap {...props} frame={{ bottom: 300, size: "medium" }} wide={false} followMe />);
    fake.state.moving = true;
    let before = fake.calls.setPadding;
    fake.fire("resize");
    expect(fake.calls.setPadding).toBe(before + 1);
    fake.state.zooming = true;
    before = fake.calls.setPadding;
    fake.fire("resize");
    expect(fake.calls.setPadding).toBe(before);
  });
});
