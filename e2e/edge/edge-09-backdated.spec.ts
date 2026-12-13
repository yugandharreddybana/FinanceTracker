import { test, expect } from "@playwright/test";

test("Edge 09: snapshots endpoint rejects unauthenticated requests", async ({ request }) => {
  const res = await request.get("/api/finance/snapshots");
  expect(res.status()).toBe(401);
});
