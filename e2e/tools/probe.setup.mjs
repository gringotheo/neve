// This file belongs to the project (seeded once, never overwritten by the kit).
// probe.mjs calls setup() before opening the page. Put here, once, what every browser check needs:
// seeded storage, a mocked sign-in, routes to stub. Agents never write their own.
export async function setup({ context, page, signedIn, options }) {
  // Example: seed localStorage before the app starts.
  // await context.addInitScript(() => localStorage.setItem("onboarding-done", "1"));
  //
  // Example: a mocked sign-in when called with --signed-in.
  // if (signedIn) {
  //   await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "Test" } }));
  // }
}
