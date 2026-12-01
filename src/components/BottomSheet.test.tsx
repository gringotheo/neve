import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BottomSheet } from "./BottomSheet";
import { sheetHeights } from "../lib/sheetSizes";

const tree = (auto: { snap: number; key: string } | null = null) => (
  <div style={{ height: 800 }}>
    <BottomSheet label="Panneau" expandLabel="Agrandir" collapseLabel="Réduire" auto={auto}>
      <p>Contenu</p>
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

describe("sheetHeights", () => {
  it("is 160 / 310 / 681 px on a 390×844 phone, capped on short screens", () => {
    expect(sheetHeights(774)).toEqual([160, 310, 681]);
    // iPhone SE: medium ≤ 50 %, large ≤ 88 %.
    expect(sheetHeights(597)).toEqual([160, 298, 525]);
  });
});
