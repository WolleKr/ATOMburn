import { expect, it } from "vitest";

it("intentional reporter failure", () => {
  expect(true).toBe(false);
});
