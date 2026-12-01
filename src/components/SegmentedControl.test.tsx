import { describe, expect, it } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "../test/axe";
import { SegmentedControl } from "./SegmentedControl";

type Theme = "system" | "light" | "dark";

function Themes() {
  const [value, setValue] = useState<Theme>("system");
  return (
    <SegmentedControl<Theme>
      label="Apparence"
      value={value}
      onChange={setValue}
      options={[
        { value: "system", label: "Auto" },
        { value: "light", label: "Clair" },
        { value: "dark", label: "Sombre" },
      ]}
    />
  );
}

describe("SegmentedControl", () => {
  it("is a radio group with the chosen segment checked", () => {
    render(<Themes />);
    expect(screen.getByRole("radiogroup", { name: "Apparence" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Auto" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Sombre" })).not.toBeChecked();
  });

  it("changes on click", async () => {
    const user = userEvent.setup();
    render(<Themes />);
    await user.click(screen.getByRole("radio", { name: "Sombre" }));
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Auto" })).not.toBeChecked();
  });

  it("is one Tab stop, and arrow keys move the choice (wrapping around)", async () => {
    const user = userEvent.setup();
    render(<Themes />);
    await user.tab();
    expect(screen.getByRole("radio", { name: "Auto" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Clair" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "Clair" })).toBeChecked();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<Themes />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
