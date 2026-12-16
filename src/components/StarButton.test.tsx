import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StarButton } from "./StarButton";
import { DUR } from "../lib/motion";

describe("favourite star", () => {
  it("bursts when a favourite is added, then settles", () => {
    vi.useFakeTimers();
    const onToggle = vi.fn();
    render(<StarButton label="Favori" on={false} onToggle={onToggle} />);
    const star = screen.getByRole("button", { name: "Favori" });
    fireEvent.click(star);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(star).toHaveAttribute("data-burst");
    act(() => void vi.advanceTimersByTime(DUR.normal));
    expect(star).not.toHaveAttribute("data-burst");
    vi.useRealTimers();
  });

  it("does not burst when the favourite is removed", () => {
    const onToggle = vi.fn();
    render(<StarButton label="Favori" on onToggle={onToggle} />);
    const star = screen.getByRole("button", { name: "Favori", pressed: true });
    fireEvent.click(star);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(star).not.toHaveAttribute("data-burst");
  });
});
