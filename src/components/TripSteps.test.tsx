import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PLAN, ROUTES, TRAM_B } from "../test/fixtures";
import { routesByGtfs, summarise } from "../lib/trips";
import { TripSteps } from "./TripDetail";

const trip = summarise(PLAN[1], routesByGtfs([...ROUTES, TRAM_B]));

function steps(passed: number | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TripSteps trip={trip} fromLabel="Ma position" toLabel="BU" follow={{ current: "ride-1", passed }} />
    </QueryClientProvider>
  );
}

describe("TripSteps in follow mode", () => {
  it("the ride you're on folds too; folded, only its next stop stays", async () => {
    steps(3);
    const toggle = screen.getByRole("button", { expanded: true });
    const list = () => screen.getByRole("list", { name: /arrêts/i });
    expect(within(list()).getAllByRole("listitem")).toHaveLength(9);
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const left = within(list()).getAllByRole("listitem");
    expect(left).toHaveLength(1);
    expect(left[0]).toHaveTextContent("Ile Verte");
    expect(left[0]).toHaveTextContent(/prochain/);
  });
  it("waiting for it (no stop passed yet), folded hides them all", async () => {
    steps(null);
    await userEvent.click(screen.getByRole("button", { expanded: true }));
    expect(screen.queryByRole("list", { name: /arrêts/i })).toBeNull();
  });
});
