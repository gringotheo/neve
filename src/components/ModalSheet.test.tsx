import { describe, expect, it } from "vitest";
import { useState } from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "../test/axe";
import { ModalSheet } from "./ModalSheet";

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ouvrir
      </button>
      <ModalSheet open={open} onClose={() => setOpen(false)} title="Sur la carte" closeLabel="Fermer">
        <button type="button">Premier</button>
        <button type="button">Dernier</button>
      </ModalSheet>
    </>
  );
}

const dialog = () => screen.queryByRole("dialog", { name: "Sur la carte" });

async function openIt() {
  const user = userEvent.setup();
  render(<Harness />);
  await user.click(screen.getByRole("button", { name: "Ouvrir" }));
  return user;
}

describe("ModalSheet", () => {
  it("opens as a modal dialog named by its title, focus inside", async () => {
    await openIt();
    expect(dialog()).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus();
  });

  it("closes with Escape and gives focus back to the opener", async () => {
    const user = await openIt();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Ouvrir" })).toHaveFocus();
  });

  it("closes with the × button", async () => {
    const user = await openIt();
    await user.click(screen.getByRole("button", { name: "Fermer" }));
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
  });

  it("closes on a tap on the dimmed backdrop", async () => {
    const user = await openIt();
    await user.click(document.querySelector(".modal-backdrop")!);
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
  });

  it("keeps Tab inside the sheet", async () => {
    const user = await openIt();
    await user.tab(); // × → Premier
    await user.tab(); // → Dernier
    expect(screen.getByRole("button", { name: "Dernier" })).toHaveFocus();
    await user.tab(); // wraps to ×
    expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus();
    await user.tab({ shift: true }); // wraps back to Dernier
    expect(screen.getByRole("button", { name: "Dernier" })).toHaveFocus();
  });

  it("closes when dragged down far enough", async () => {
    await openIt();
    const grab = document.querySelector(".modal-grab")!;
    fireEvent.pointerDown(grab, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(grab, { clientY: 400, pointerId: 1 });
    fireEvent.pointerUp(grab, { clientY: 400, pointerId: 1 });
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
  });

  it("has no accessibility violations", async () => {
    await openIt();
    expect(await axe(document.body)).toHaveNoViolations();
  });
});
