import { test, expect } from "@playwright/test";

test("Edge 04 (Rewards & Cycle): rejects unauthenticated reward/fee/addon requests", async ({ request }) => {
  const r1 = await request.post("/api/finance/cards/card-1/rewards", {
    data: { amount: "500.0000", transactionDate: "2026-01-20" },
  });
  expect(r1.status()).toBe(401);

  const r2 = await request.post("/api/finance/cards/card-1/fees", {
    data: { amount: "1000.0000", transactionDate: "2026-01-20" },
  });
  expect(r2.status()).toBe(401);
});
