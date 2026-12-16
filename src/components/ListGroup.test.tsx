import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { axe } from "../test/axe";
import { ListGroup, ListRow } from "./ListGroup";
import { Switch } from "./Switch";

function renderList(onClick = vi.fn()) {
  return render(
    <MemoryRouter>
      <ListGroup label="Réglages">
        <ListRow
          title="Trams"
          subtitle="A, B, C, D, E"
          leading={<span>badges</span>}
          trailing={({ titleId, subtitleId }) => (
            <Switch checked onChange={() => {}} labelledBy={titleId} describedBy={subtitleId} />
          )}
        />
        <ListRow title="Sources des données" to="/reglages/sources" trailing="›" />
        <ListRow title="Français" onClick={onClick} buttonProps={{ role: "radio", "aria-checked": true, lang: "fr" }} />
        <ListRow title="Version" trailing="0.1.0" />
      </ListGroup>
    </MemoryRouter>
  );
}

describe("ListGroup / ListRow", () => {
  it("renders a list of rows", () => {
    renderList();
    expect(screen.getByRole("list", { name: "Réglages" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
  });

  it("lets a trailing control use the row's title and subtitle", () => {
    renderList();
    expect(screen.getByRole("switch", { name: "Trams" })).toHaveAccessibleDescription("A, B, C, D, E");
  });

  it("hides decorative leading content from screen readers", () => {
    renderList();
    expect(screen.getByText("badges").parentElement).toHaveAttribute("aria-hidden", "true");
  });

  it("makes a row a link or a button", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderList(onClick);
    expect(screen.getByRole("link", { name: /Sources des données/ })).toHaveAttribute("href", "/reglages/sources");
    await user.click(screen.getByRole("radio", { name: "Français" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("has no accessibility violations", async () => {
    const { container } = renderList();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("grouped list rows arriving", () => {
  it("cascade the first time the group shows on its page, not when coming back to it", () => {
    const group = () => (
      <MemoryRouter>
        <ListGroup label="Mon compte, une fois">
          <ListRow title="Profil" />
        </ListGroup>
      </MemoryRouter>
    );
    const first = render(group());
    expect(screen.getByRole("list")).toHaveAttribute("data-cascade");
    first.unmount();
    render(group());
    expect(screen.getByRole("list")).not.toHaveAttribute("data-cascade");
  });
});

describe("grouped list rows coming back", () => {
  it("don't cascade again when the heading's id changed on the way back (React gives new ids)", () => {
    const group = (id: string) => (
      <MemoryRouter>
        <h2 id={id}>Mon compte</h2>
        <ListGroup labelledBy={id}>
          <ListRow title="Profil" />
        </ListGroup>
      </MemoryRouter>
    );
    const first = render(group("_r_0_"));
    expect(screen.getByRole("list")).toHaveAttribute("data-cascade");
    first.unmount();
    render(group("_r_13_"));
    expect(screen.getByRole("list")).not.toHaveAttribute("data-cascade");
  });
});
