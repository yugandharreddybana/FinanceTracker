import { test, expect } from "@playwright/test";

test("Edge 11 (FX Subscription): rejects unauthenticated FX charge requests", async ({ request }) => {
  const res = await request.post("/api/finance/subscriptions/sub-1/fx-charge", {
    data: { accountId: "a1", fxAmount: "20.0000", fxRate: "85.500000", chargeDate: "2026-01-20" },
  });
  expect(res.status()).toBe(401);
});
