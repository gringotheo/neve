import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "../test/axe";
import { Switch } from "./Switch";

function Controlled({ onChange = () => {} }: { onChange?: (v: boolean) => void }) {
  const [on, setOn] = useState(false);
  return (
    <>
      <span id="t">Trams</span>
      <span id="d">A, B, C</span>
      <Switch
        checked={on}
        labelledBy="t"
        describedBy="d"
        onChange={(v) => {
          setOn(v);
          onChange(v);
        }}
      />
    </>
  );
}

describe("Switch", () => {
  it("is a switch named and described by the row text", () => {
    render(<Controlled />);
    const sw = screen.getByRole("switch", { name: "Trams" });
    expect(sw).toHaveAccessibleDescription("A, B, C");
    expect(sw).not.toBeChecked();
  });

  it("toggles with a click, Space and Enter", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    const sw = screen.getByRole("switch", { name: "Trams" });
    await user.click(sw);
    expect(sw).toBeChecked();
    await user.keyboard(" ");
    expect(sw).not.toBeChecked();
    await user.keyboard("{Enter}");
    expect(sw).toBeChecked();
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([true, false, true]);
  });

  it("can be named directly", () => {
    render(<Switch checked label="Mode sombre" onChange={() => {}} />);
    expect(screen.getByRole("switch", { name: "Mode sombre" })).toBeChecked();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<Controlled />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
