import type { Page } from "@playwright/test";
import { ACCOUNT_ME, AIRWEB_BENEFITS, AIRWEB_ORDERS, SERVICE_FUNCTIONS } from "../src/test/accountFixtures";

// Signed in with a fake token; Airweb + pmgback answer with the real shapes (personal values
// replaced). A test must never read a real account. The open M API stays live.
export async function mockAccount(page: Page, tickets: unknown[]) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "m_tokens",
      JSON.stringify({ access_token: "A", refresh_token: "R", expires_at: Date.now() + 3_600_000 })
    );
  });
  const airweb: Record<string, unknown> = {
    "/shop/customer/wallet/tickets": tickets,
    "/shop/benefit/statuses": AIRWEB_BENEFITS,
    "/shop/customer/orders": AIRWEB_ORDERS,
  };
  await page.route("https://api.grenoble.run.airweb.fr/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = airweb[path];
    return body === undefined
      ? route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  const pmg: Record<string, unknown> = {
    "/v1/mobilityAccount/me": ACCOUNT_ME,
    "/v1/cms/servicefunctions": SERVICE_FUNCTIONS,
    "/v1/mobilityAccount/invoices/me/month/paid": [],
    "/v1/payment/me/list": [],
    "/v1/mobilityaccounts/me/addresses": [],
    "/v1/partners/me": {},
  };
  await page.route("https://pmgback.mobilites-m.fr/**", (route) => {
    // A change never reaches M from a test; it is answered "done" here.
    // The SMS code check and the plate check are GETs: answered "ok" / "not taken".
    if (route.request().method() !== "GET") return route.fulfill({ status: 200, body: "" });
    if (/\/check(\?|$)/.test(new URL(route.request().url()).pathname + "?")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: "false" });
    }
    const path = new URL(route.request().url()).pathname.replace("/passmobilite-engine", "");
    const body = pmg[path];
    // Like pmgback: 404 "Bills not found" when nothing is due.
    return body === undefined
      ? route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ message: "Bills not found" }) })
      : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
}
