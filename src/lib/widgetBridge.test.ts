import { afterEach, describe, expect, it } from "vitest";
import { CLUSTERS, ROUTE_TYPES, ROUTES } from "../test/fixtures";
import { shapeRulesFromConfig } from "./lineGroups";
import { buildSnapshot, takeStop } from "./widgetBridge";

const app = window as Window & { Capacitor?: unknown };
const rules = shapeRulesFromConfig(ROUTE_TYPES);
const train = { ...ROUTES.find((r) => r.id === "SNC:C1")!, id: "SNC:TER", mode: "RAIL" as const };

afterEach(() => {
  delete app.Capacitor;
});

describe("buildSnapshot", () => {
  const snapshot = buildSnapshot(["SEM:GENCHAV", "SEM:GONE", "SEM:GENVH"], CLUSTERS, [...ROUTES, train], rules);

  it("keeps the favourites in their order, leaving out one M no longer lists", () => {
    expect(snapshot.v).toBe(1);
    expect(snapshot.stops).toEqual([
      { id: "SEM:GENCHAV", name: "Chavant" },
      { id: "SEM:GENVH", name: "Victor Hugo" },
    ]);
  });

  it("describes a round, a rectangle and a TER badge as shares of the height", () => {
    expect(snapshot.routes["SEM:A"]).toEqual({ name: "A", color: "3376B8", text: "FFFFFF", w: 1, r: 0.5, f: 0.616 });
    expect(snapshot.routes["C38:T40"]).toEqual({ name: "T40", color: "009bdc", text: "FFFFFF", w: 1.5, r: 0.2, f: 0.616 });
    expect(snapshot.routes["SNC:TER"]).toMatchObject({ name: "TER", w: 1, r: 0.2 });
  });
});

describe("takeStop", () => {
  const answering = (answer: Promise<unknown>) => {
    app.Capacitor = { nativePromise: () => answer };
  };

  it("gives the stop the app holds", async () => {
    answering(Promise.resolve({ stop: "SEM:GENVH" }));
    expect(await takeStop([])).toBe("SEM:GENVH");
  });

  it.each([{}, { stop: "" }, { stop: "SEM:GENVH&ligne=SEM:A" }, { stop: "//example.org" }, { stop: 3 }])("ignores %o", async (answer) => {
    answering(Promise.resolve(answer));
    expect(await takeStop([])).toBeNull();
  });

  it("is silent on an app without the widget, and in a browser", async () => {
    answering(Promise.reject(new Error("not implemented")));
    expect(await takeStop([])).toBeNull();
    delete app.Capacitor;
    expect(await takeStop([])).toBeNull();
  });
});
