import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { BottomSheet } from "./BottomSheet";
import { AlertList } from "./StopAlerts";
import { sheetHeights } from "../lib/sheetSizes";
import { sharedSheetHeight } from "../store/sheetHeight";
import { DUR } from "../lib/motion";

const tree = (auto: { snap: number; key: string } | null = null, children: ReactNode = <p>Contenu</p>) => (
  <div style={{ height: 800 }}>
    <BottomSheet label="Panneau" expandLabel="Agrandir" collapseLabel="Réduire" auto={auto}>
      {children}
    </BottomSheet>
  </div>
);

function renderSheet(auto: { snap: number; key: string } | null = null) {
  return render(tree(auto));
}

const sheet = () => screen.getByRole("region", { name: "Panneau" });

describe("BottomSheet", () => {
  it("starts at the middle height", () => {
    renderSheet();
    expect(sheet()).toHaveAttribute("data-snap", "1");
    expect(screen.getByText("Contenu")).toBeInTheDocument();
  });

  it("grows with the handle button, then folds back to the smallest height", async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.click(screen.getByRole("button", { name: "Agrandir" }));
    expect(sheet()).toHaveAttribute("data-snap", "2");
    const handle = screen.getByRole("button", { name: "Réduire" });
    expect(handle).toHaveAttribute("aria-expanded", "true");
    await user.click(handle);
    expect(sheet()).toHaveAttribute("data-snap", "0");
  });

  it("moves one step with the arrow keys", async () => {
    const user = userEvent.setup();
    renderSheet();
    screen.getByRole("button", { name: "Agrandir" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(sheet()).toHaveAttribute("data-snap", "0");
    await user.keyboard("{ArrowDown}");
    expect(sheet()).toHaveAttribute("data-snap", "0");
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    expect(sheet()).toHaveAttribute("data-snap", "2");
  });

  it("keeps the same content at every height (one layout, revealed)", async () => {
    const user = userEvent.setup();
    renderSheet();
    expect(sheet()).toHaveAttribute("data-size", "medium");
    const content = screen.getByText("Contenu");
    screen.getByRole("button", { name: "Agrandir" }).focus();
    await user.keyboard("{ArrowUp}");
    expect(sheet()).toHaveAttribute("data-size", "large");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(sheet()).toHaveAttribute("data-size", "small");
    // Never swapped: the very same node, at every height.
    expect(screen.getByText("Contenu")).toBe(content);
  });

  it("one height for the whole app: a new sheet opens where the last was left", async () => {
    const user = userEvent.setup();
    const first = renderSheet();
    screen.getByRole("button", { name: "Agrandir" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(sheet()).toHaveAttribute("data-snap", "0");
    first.unmount();
    // Another tab's sheet: small too.
    renderSheet();
    expect(sheet()).toHaveAttribute("data-snap", "0");
  });

  it("a moment raises it for a while, then it comes back to the shared height", async () => {
    const { rerender } = renderSheet();
    expect(sheet()).toHaveAttribute("data-snap", "1");
    rerender(tree({ snap: 2, key: "trip" }));
    expect(sheet()).toHaveAttribute("data-snap", "2");
    rerender(tree(null));
    expect(sheet()).toHaveAttribute("data-snap", "1");
  });

  it("a drag during a moment becomes the shared height", async () => {
    const user = userEvent.setup();
    const { rerender } = renderSheet({ snap: 2, key: "search" });
    expect(sheet()).toHaveAttribute("data-snap", "2");
    screen.getByRole("button", { name: "Réduire" }).focus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(sheet()).toHaveAttribute("data-snap", "0");
    rerender(tree(null));
    expect(sheet()).toHaveAttribute("data-snap", "0");
  });
});

describe("BottomSheet with a disruption banner", () => {
  // No layout in jsdom: the area is a 390×844 phone's (heights 160 / 310 / 681) and each banner
  // ends this far under the sheet's top edge.
  const ENDS: Record<string, number> = { Courte: 250, Longue: 500 };
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(774);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const title = this.matches(".alert") ? this.querySelector(".alert-title")?.textContent : null;
      return { top: 0, bottom: title ? ENDS[title] : 0 } as DOMRect;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const banners = (titles: string[], auto: { snap: number; key: string } | null = null) => (
    <QueryClientProvider client={client}>
      {tree(auto, <AlertList routes={[]} alerts={titles.map((t) => ({ code: t, routeIds: [], title: t, body: "Message" }))} />)}
    </QueryClientProvider>
  );
  const size = (s: string) => waitFor(() => expect(sheet()).toHaveAttribute("data-size", s));
  // `toggle` comes after the click, as in a browser.
  const tap = async (title: string) => {
    const details = screen.getByText(title).closest("details")!;
    const toggled = new Promise((done) => details.addEventListener("toggle", done, { once: true }));
    await userEvent.click(screen.getByText(title));
    await toggled;
  };
  const press = async (keys: string) => {
    screen.getByRole("button", { name: /Agrandir|Réduire/ }).focus();
    await userEvent.keyboard(keys);
  };

  it("rises to the lowest height that shows the whole banner, and comes back when it closes", async () => {
    render(banners(["Courte"]));
    await press("{ArrowDown}");
    await tap("Courte");
    await size("medium");
    // For a while only: the app's height stays the user's.
    expect(sharedSheetHeight()).toBe(0);
    await tap("Courte");
    await size("small");
  });

  it("goes to large for a message medium can't hold", async () => {
    render(banners(["Longue"]));
    await tap("Longue");
    await size("large");
    expect(sharedSheetHeight()).toBe(1);
    await tap("Longue");
    await size("medium");
  });

  it("stays where the user put it meanwhile, and rises again from there", async () => {
    render(banners(["Courte", "Longue"]));
    await tap("Longue");
    await size("large");
    await press("{ArrowDown}{ArrowDown}");
    await size("small");
    await tap("Longue");
    await size("small");
    await tap("Courte");
    await size("medium");
  });

  it("stays raised while another banner is still open", async () => {
    render(banners(["Courte", "Longue"]));
    await press("{ArrowDown}");
    await tap("Courte");
    await size("medium");
    await tap("Longue");
    await size("large");
    await tap("Courte");
    await size("large");
    await tap("Longue");
    await size("small");
  });

  it("comes back when an open banner leaves the page", async () => {
    const { rerender } = render(banners(["Longue"]));
    await tap("Longue");
    await size("large");
    rerender(banners([]));
    await size("medium");
  });

  it("an open banner leaving with a new moment doesn't bring the moment's sheet down", async () => {
    const { rerender } = render(banners(["Longue"]));
    await press("{ArrowDown}");
    await tap("Longue");
    await size("large");
    rerender(banners([], { snap: 2, key: "fiche" }));
    await size("large");
    rerender(banners([]));
    await size("small");
  });

  it("a new moment takes its own height, with a banner still open", async () => {
    const { rerender } = render(banners(["Longue"]));
    await tap("Longue");
    await size("large");
    rerender(banners(["Longue"], { snap: 1, key: "follow" }));
    await size("medium");
  });

  it("forgets where the content was once it is back: a later resize doesn't scroll it", async () => {
    render(banners(["Longue"]));
    const scrollTo = vi.fn();
    sheet().querySelector(".sheet-body")!.scrollTo = scrollTo;
    const slid = () => new Promise((done) => setTimeout(done, DUR.sheet + 100));
    await tap("Longue");
    await size("large");
    await tap("Longue");
    await size("medium");
    await slid();
    expect(scrollTo).toHaveBeenCalled();
    scrollTo.mockClear();
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    fireEvent(window, new Event("resize"));
    await slid();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  describe("the scroll, on closing", () => {
    // jsdom doesn't scroll: the position is set by hand, the sheet's own scrolls are recorded.
    const scrollable = () => {
      const body = sheet().querySelector<HTMLElement>(".sheet-body")!;
      const scrollTo = vi.fn();
      Object.defineProperty(body, "scrollTop", { writable: true, value: 100 });
      body.scrollTo = scrollTo;
      return { body, scrollTo };
    };
    const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const slid = () => new Promise((done) => setTimeout(done, DUR.sheet + 100));
    const wentTo = (scrollTo: ReturnType<typeof vi.fn>) => scrollTo.mock.lastCall?.[0].top;
    // Opened from 100; the browser's own move (to 300) is over two frames later.
    const open = async (body: HTMLElement) => {
      await tap("Longue");
      body.scrollTop = 300;
      await frames();
    };
    const resize = async () => {
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
      fireEvent(window, new Event("resize"));
      await slid();
    };

    it("goes back to where it was before opening", async () => {
      render(banners(["Longue"]));
      const { body, scrollTo } = scrollable();
      await open(body);
      await tap("Longue");
      expect(wentTo(scrollTo)).toBe(100);
    });

    it("stays where the reader scrolled to while it was open", async () => {
      render(banners(["Longue"]));
      const { body, scrollTo } = scrollable();
      await open(body);
      body.scrollTop = 500;
      await tap("Longue");
      expect(wentTo(scrollTo)).toBe(500);
    });

    it("follows the reader back up after a tap elsewhere in the sheet", async () => {
      render(banners(["Longue"]));
      const { body, scrollTo } = scrollable();
      body.scrollTop = 0;
      await tap("Longue");
      await frames();
      body.scrollTop = 500;
      fireEvent.click(body);
      body.scrollTop = 0;
      await tap("Longue");
      expect(wentTo(scrollTo)).toBe(0);
    });

    it("isn't scrolled back once the reader has moved the sheet", async () => {
      render(banners(["Longue"]));
      const { body, scrollTo } = scrollable();
      await open(body);
      await press("{ArrowDown}");
      await tap("Longue");
      await resize();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it("isn't scrolled back when the banner leaves the page", async () => {
      const { rerender } = render(banners(["Longue"]));
      const { body, scrollTo } = scrollable();
      await open(body);
      rerender(banners([]));
      await size("medium");
      await slid();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it("doesn't scroll a new moment that starts while the sheet slides down", async () => {
      const { rerender } = render(banners(["Longue"]));
      const { body, scrollTo } = scrollable();
      await open(body);
      await tap("Longue");
      scrollTo.mockClear();
      rerender(banners(["Longue"], { snap: 2, key: "fiche" }));
      await slid();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it("keeps the first position when reopened while the sheet slides down", async () => {
      render(banners(["Longue"]));
      const { body, scrollTo } = scrollable();
      await open(body);
      await tap("Longue");
      // Cut short by the larger box, not yet put back.
      body.scrollTop = 40;
      await open(body);
      await tap("Longue");
      expect(wentTo(scrollTo)).toBe(100);
    });
  });

  it("keeps the raise through a refresh of the same alerts", async () => {
    const { rerender } = render(banners(["Longue"]));
    await tap("Longue");
    await size("large");
    rerender(banners(["Longue"]));
    await size("large");
  });
});

describe("sheetHeights", () => {
  it("is 160 / 310 / 681 px on a 390×844 phone, capped on short screens", () => {
    expect(sheetHeights(774)).toEqual([160, 310, 681]);
    // iPhone SE: medium ≤ 50 %, large ≤ 88 %.
    expect(sheetHeights(597)).toEqual([160, 298, 525]);
  });
});
