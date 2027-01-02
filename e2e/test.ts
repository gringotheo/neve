// The `test` every spec imports: the base map comes from saved files, never from its server.
import { test as base } from "@playwright/test";
import { mockBasemap } from "./mocks";

export const test = base.extend({
  context: async ({ context }, provide) => {
    await mockBasemap(context);
    await provide(context);
  },
});

export { expect } from "@playwright/test";
