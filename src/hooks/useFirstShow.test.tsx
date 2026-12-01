import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { useFirstShow } from "./useFirstShow";

function List({ id }: { id: string }) {
  return <p data-testid="list">{String(useFirstShow(id))}</p>;
}

describe("useFirstShow (motion rule 3: animate arrivals, not swaps)", () => {
  it("is true the first time a list shows, false when coming back to it", () => {
    const first = render(<List id="test-home" />);
    expect(screen.getByTestId("list")).toHaveTextContent("true");
    first.unmount();
    render(<List id="test-home" />);
    expect(screen.getByTestId("list")).toHaveTextContent("false");
  });
  it("is true again for a different list in the same place (another stop)", () => {
    const view = render(<List id="test-stop:A" />);
    view.rerender(<List id="test-stop:B" />);
    expect(screen.getByTestId("list")).toHaveTextContent("true");
  });
});
