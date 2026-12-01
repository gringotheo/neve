import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { axe } from "../test/axe";
import { LineBadge } from "./LineBadge";

describe("LineBadge", () => {
  it("is announced as 'Ligne A' and drawn as a circle", () => {
    render(<LineBadge name="A" color="3376B8" textColor="FFFFFF" shape="circle" />);
    const badge = screen.getByRole("img", { name: "Ligne A" });
    expect(badge).toHaveAttribute("width", "40");
    expect(badge).toHaveStyle({ borderRadius: "20px" });
  });

  it("uses the line's own colours", () => {
    render(<LineBadge name="C3" color="F5D24D" textColor="000000" shape="circle" />);
    const badge = screen.getByRole("img", { name: "Ligne C3" });
    expect(badge.style.background).toContain("rgb(245, 210, 77)");
    expect(badge.querySelector("text")).toHaveAttribute("fill", "#000000");
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<LineBadge name="T40" color="009bdc" textColor="FFFFFF" shape="rectangle" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
