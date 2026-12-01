import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TabBar } from "./TabBar";
import { useTrip } from "../store/trip";

afterEach(() => useTrip.setState({ lastSearch: "" }));

describe("TabBar", () => {
  it("reopens Itinéraire where it was left (a followed trip)", () => {
    useTrip.setState({ lastSearch: "?trajet=0&suivi=1" });
    render(
      <MemoryRouter initialEntries={["/horaires"]}>
        <TabBar />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /itinéraire/i })).toHaveAttribute("href", "/itineraire?trajet=0&suivi=1");
  });

  it("opens the list when nothing was open", () => {
    render(
      <MemoryRouter>
        <TabBar />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /itinéraire/i })).toHaveAttribute("href", "/itineraire");
  });
});
