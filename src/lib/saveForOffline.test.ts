import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { saveDayDataOnFirstInstall } from "./saveForOffline";

function fakeWorker(controller: object | null) {
  const target = new EventTarget();
  return Object.assign(target, { controller: controller as ServiceWorker | null });
}

async function clientWithDayData() {
  const client = new QueryClient();
  const calls: string[] = [];
  for (const key of ["routes", "routeTypes", "lineShapes", "clusters", "disruptions"]) {
    await client.fetchQuery({ queryKey: [key], queryFn: () => (calls.push(key), []) });
  }
  calls.length = 0;
  return { client, calls };
}

describe("saving the day's data on the first visit", () => {
  it("asks M again for the day's data once the service worker takes over", async () => {
    const { client, calls } = await clientWithDayData();
    const sw = fakeWorker(null);
    saveDayDataOnFirstInstall(client, sw);
    sw.dispatchEvent(new Event("controllerchange"));
    await vi.waitFor(() => expect(calls.sort()).toEqual(["clusters", "lineShapes", "routeTypes", "routes"]));
  });

  it("does it only once", async () => {
    const { client, calls } = await clientWithDayData();
    const sw = fakeWorker(null);
    saveDayDataOnFirstInstall(client, sw);
    sw.dispatchEvent(new Event("controllerchange"));
    await vi.waitFor(() => expect(calls).toHaveLength(4));
    sw.dispatchEvent(new Event("controllerchange"));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(4);
  });

  it("does nothing when a worker already ran the page (a later visit, or an app update)", async () => {
    const { client, calls } = await clientWithDayData();
    const sw = fakeWorker({});
    saveDayDataOnFirstInstall(client, sw);
    sw.dispatchEvent(new Event("controllerchange"));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([]);
  });
});
