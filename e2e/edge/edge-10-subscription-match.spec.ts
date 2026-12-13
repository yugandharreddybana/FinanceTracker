import { test, expect } from "@playwright/test";

test("Edge 10 (Subscription Match): rejects unauthenticated match-charges requests", async ({ request }) => {
  const res = await request.post("/api/finance/subscriptions/match-charges");
  expect(res.status()).toBe(401);
});
