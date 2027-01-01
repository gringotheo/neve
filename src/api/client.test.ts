import { describe, expect, it, vi } from "vitest";
import { ApiError, fetchAllClusters, fetchRoutes, fetchDayEnd, fetchDayStart, fetchLater, fetchPlannedStopTimes, fetchStopTimes, fetchTimetable, REQUEST_TIMEOUT_MS, TimeoutError } from "./client";
import { savedAtOf } from "../lib/savedCopy";
import { apiFetch } from "../test/fixtures";
import { useConnection } from "../store/connection";

describe("fetchAllClusters", () => {
  it("reads each stop's position from the GeoJSON geometry", async () => {
    vi.stubGlobal("fetch", vi.fn(apiFetch()));
    const stops = await fetchAllClusters();
    expect(stops[0]).toMatchObject({ code: "SEM:GENVH", name: "Victor Hugo", lat: 45.1891, lon: 5.7252 });
  });

  it("skips stops without a usable position", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        apiFetch({
          "/points/json": {
            features: [
              { properties: { code: "A", name: "ok", city: "x", id: "A" }, geometry: { coordinates: [5.7, 45.1] } },
              { properties: { code: "B", name: "no geometry", city: "x", id: "B" } },
            ],
          },
        })
      )
    );
    expect((await fetchAllClusters()).map((s) => s.code)).toEqual(["A"]);
  });
});

describe("API errors", () => {
  it("turns an HTTP error into an ApiError with the status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 503 })));
    await expect(fetchRoutes()).rejects.toBeInstanceOf(ApiError);
    await expect(fetchRoutes()).rejects.toMatchObject({ status: 503 });
  });

  it("treats a 200 with only an error message as an error", async () => {
    // Real answer of /clusters/{code}/stoptimes without an Origin header.
    const body = {
      error: "Missing origin header: please add origin header and contact us for massive usage of the API.",
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status: 200 })));
    await expect(fetchStopTimes("SEM:GENVH")).rejects.toBeInstanceOf(ApiError);
    await expect(fetchStopTimes("SEM:GENVH")).rejects.toThrow(/Missing origin header/);
  });

  it("treats 204 (the API's 'no result') as an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await fetchRoutes()).toEqual([]);
  });

  it("gives up after the time limit, so a weak network ends on an error, not endless loading (M3)", async () => {
    vi.useFakeTimers();
    // A fetch that never answers, until aborted.
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))))
    );
    const pending = fetchRoutes();
    const check = expect(pending).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await check;
    vi.useRealTimers();
  });

  it("still cancels when the caller cancels (React Query), as an abort, not a timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))))
    );
    const ctrl = new AbortController();
    const pending = fetchRoutes(ctrl.signal);
    ctrl.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("names M sends all in capitals", () => {
  it("shows a stop and its town in normal case, words unchanged; mixed case stays as sent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        apiFetch({
          "/points/json": {
            type: "FeatureCollection",
            features: [
              { type: "Feature", properties: { id: "TRA:3918762", code: "TRA:3918762", name: "PALAIS DES SPORTS", city: "HUEZ", visible: true }, geometry: { type: "Point", coordinates: [6.06, 45.09] } },
              { type: "Feature", properties: { id: "C38:1103747", code: "C38:1103747", name: "AgorAlp", city: "Huez", visible: true }, geometry: { type: "Point", coordinates: [6.06, 45.09] } },
            ],
          },
        })
      )
    );
    const stops = await fetchAllClusters();
    expect(stops.map((s) => [s.name, s.city])).toEqual([
      ["Palais des Sports", "Huez"],
      ["AgorAlp", "Huez"],
    ]);
  });
});

describe("fetchTimetable after the day's last departure", () => {
  it("asks the next day when M sends only times before the one asked, and says which day", async () => {
    const page = (times: (number | string)[]) => ({ "0": { arrets: [{ stopId: "S", name: "A", trips: times, parentStation: { code: "SEM:A" } }], trips: [] } });
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        // The whole day kept for offline use is asked on the side: not part of this page.
        if (String(input).includes("nbTrips=500")) return Response.json(page([]));
        urls.push(String(input));
        // First the evening page with that morning's trips, then the next day's.
        return Response.json(urls.length === 1 ? page([21420]) : page([21780]));
      })
    );
    const asked = Date.UTC(2026, 10, 27, 21, 36); // M's "wall clock as UTC"
    const dirs = await fetchTimetable("SEM:15", asked, 3);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain(`time=${Date.UTC(2026, 10, 28, 4, 0)}`); // M serves the new day from ~04:00
    expect(dirs[0].date).toBe("2026-11-28");
    expect(dirs[0].arrets[0].trips).toEqual([21780]);
  });
});

describe("answers from the service worker's saved copy", () => {
  it("marks the app offline and keeps when the copy was saved; a live answer marks it online", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ id: "SEM:A" }], { headers: { "x-saved-at": "1700000000000" } })));
    const routes = await fetchRoutes();
    expect(savedAtOf(routes)).toBe(1_700_000_000_000);
    expect(useConnection.getState().offline).toBe(true);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ id: "SEM:A" }])));
    expect(savedAtOf(await fetchRoutes())).toBeUndefined();
    expect(useConnection.getState().offline).toBe(false);
  });

  it("a request with no answer marks the app offline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(fetchRoutes()).rejects.toThrow();
    expect(useConnection.getState().offline).toBe(true);
  });
});

describe("without network: the line's saved day stands in", () => {
  const day = {
    "0": {
      arrets: [
        { stopId: "S1", name: "Alpha", city: "Grenoble", trips: [6 * 3600, 7 * 3600, 8 * 3600], parentStation: { code: "SEM:A" } },
        { stopId: "S2", name: "Zeta", city: "Grenoble", trips: [6 * 3600 + 600, 7 * 3600 + 600, 8 * 3600 + 600], parentStation: { code: "SEM:Z" } },
      ],
      trips: [{ tripId: "t6" }, { tripId: "t7" }, { tripId: "t8" }],
    },
  };

  it("cuts the asked page from the saved day when the page itself can't be had", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input));
        // Offline: only the saved day answers (the service worker's copy).
        if (String(input).includes("nbTrips=500")) return Response.json(day);
        throw new TypeError("Failed to fetch");
      })
    );
    const dirs = await fetchTimetable("SEM:OFF1", Date.UTC(2026, 11, 7, 6, 30), 1);
    expect(urls[urls.length - 1]).toContain(`time=${Date.UTC(2026, 11, 7, 4, 0)}`);
    expect(dirs[0].trips).toEqual([{ tripId: "t7" }]);
    expect(dirs[0].arrets[0].trips).toEqual([7 * 3600]);
  });

  it("keeps the real error when no day was saved", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(fetchTimetable("SEM:OFF2", Date.UTC(2026, 11, 7, 6, 30), 1)).rejects.toThrow("Failed to fetch");
  });

  it("never stands in for an answer M gave (an error page stays an error)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 503 })));
    await expect(fetchTimetable("SEM:OFF3", Date.UTC(2026, 11, 7, 6, 30), 1)).rejects.toBeInstanceOf(ApiError);
  });

  it("builds a stop's planned departures from its lines' saved days", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("/clusters/SEM%3AA/routes")) return Response.json([{ id: "SEM:OFF4" }]);
        if (u.includes("nbTrips=500")) return Response.json(day);
        throw new TypeError("Failed to fetch");
      })
    );
    const patterns = await fetchPlannedStopTimes("SEM:A");
    expect(patterns).toHaveLength(1);
    expect(patterns[0].pattern.lastStopName).toBe("Grenoble, Zeta");
    expect(patterns[0].times.every((t) => !t.realtime)).toBe(true);
  });
});

describe("a day's first and last departures (‹ › across days)", () => {
  const page = (times: number[], nextTime?: number) => ({ "0": { arrets: [{ stopId: "S", name: "A", trips: times, parentStation: { code: "SEM:A" } }], trips: [], nextTime } });
  const at = (h: number, m = 0) => Date.UTC(2026, 10, 27, h, m);

  it("the first: asked from 04:00, its earliest time", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => (urls.push(String(input)), Response.json(page([21780, 19980])))));
    expect(await fetchDayStart("SEM:15", "2026-11-28", 0, 3)).toEqual({ date: "2026-11-28", minutes: 5 * 60 + 33 });
    expect(urls[0]).toContain(`time=${Date.UTC(2026, 10, 28, 4, 0)}`);
  });

  it("the last: follows M's later pages from 20:00 until the next one is the day's start again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const time = Number(new URL(String(input)).searchParams.get("time"));
        if (time === at(20)) return Response.json(page([72600, 73800], at(21, 31)));
        if (time === at(21, 31)) return Response.json(page([77580], at(22, 0)));
        return Response.json(page([21420])); // past the last one: M's page of that morning
      })
    );
    expect(await fetchDayEnd("SEM:15", "2026-11-27", 0, 3)).toEqual({ date: "2026-11-27", minutes: 21 * 60 + 31 });
  });

  it("later: M's next page when it has times", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(page([79740]))));
    expect(await fetchLater("SEM:A", at(22, 5), "2026-11-27", 0, 3)).toEqual({ date: "2026-11-27", minutes: 22 * 60 + 5 });
  });

  it("later: the next day's first departure when M answers 204 (a past day from ~23:00)", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input));
        return urls.length === 1 ? new Response(null, { status: 204 }) : Response.json(page([19980]));
      })
    );
    expect(await fetchLater("SEM:A", at(23, 5), "2026-11-27", 0, 3)).toEqual({ date: "2026-11-28", minutes: 5 * 60 + 33 });
    expect(urls[1]).toContain(`time=${Date.UTC(2026, 10, 28, 4, 0)}`);
  });
});
