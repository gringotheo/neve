import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLongTitle } from "./useLongTitle";

function Title({ text }: { text: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLongTitle(ref, text);
  return <h2 ref={ref}>{text}</h2>;
}

// jsdom has no layout: the room is set by hand, and each letter is `letter` px wide.
let room = 160;
let letter = 10;
function stubLayout() {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => room);
  vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) {
    const longest = Math.max(...(this.textContent ?? "").split(" ").map((w) => w.length * letter));
    return Math.max(room, longest);
  });
}

const heading = () => screen.getByRole("heading");

describe("useLongTitle", () => {
  afterEach(() => {
    room = 160;
    letter = 10;
    Reflect.deleteProperty(document, "fonts");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("marks a word wider than the room, and unmarks it for the next text", () => {
    stubLayout();
    const { rerender } = render(<Title text="Victor Hugo" />);
    expect(heading()).not.toHaveAttribute("data-long");
    rerender(<Title text="STMicroelectronics Nord" />);
    expect(heading()).toHaveAttribute("data-long");
    rerender(<Title text="Victor Hugo" />);
    expect(heading()).not.toHaveAttribute("data-long");
  });

  it("measures again when the room's width changes, and only then", () => {
    stubLayout();
    let resized = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          resized = cb;
        }
        observe() {}
        disconnect = disconnect;
      }
    );
    const { unmount } = render(<Title text="STMicroelectronics" />);
    expect(heading()).toHaveAttribute("data-long");
    heading().removeAttribute("data-long");
    act(() => resized()); // height only
    expect(heading()).not.toHaveAttribute("data-long");
    room = 200;
    act(() => resized());
    expect(heading()).not.toHaveAttribute("data-long");
    room = 170;
    act(() => resized());
    expect(heading()).toHaveAttribute("data-long");
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it("still measures without ResizeObserver", () => {
    stubLayout();
    vi.stubGlobal("ResizeObserver", undefined);
    render(<Title text="STMicroelectronics" />);
    expect(heading()).toHaveAttribute("data-long");
  });

  it("measures again once the fonts are in, unless the title is gone", async () => {
    stubLayout();
    let load = () => {};
    const fonts = () => {
      const ready = new Promise<void>((resolve) => (load = resolve));
      Object.defineProperty(document, "fonts", { configurable: true, value: { ready } });
    };

    fonts();
    const first = render(<Title text="STMicroelectronics" />);
    room = 200;
    first.rerender(<Title text="Chamechaude" />);
    expect(heading()).not.toHaveAttribute("data-long");
    letter = 20; // the real font is wider than the one shown while it loads
    await act(async () => load());
    expect(heading()).toHaveAttribute("data-long");
    first.unmount();

    fonts();
    const second = render(<Title text="Chamechaude" />);
    second.unmount();
    const read = vi.spyOn(Element.prototype, "scrollWidth", "get").mockClear();
    await act(async () => load());
    expect(read).not.toHaveBeenCalled();
  });
});
