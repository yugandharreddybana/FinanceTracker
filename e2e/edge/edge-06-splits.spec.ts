import { test, expect } from "@playwright/test";

test("Edge 06: splits endpoint rejects unauthenticated requests", async ({ request }) => {
  const res = await request.post("/api/finance/splits", {
    data: {
      accountId: "a1",
      merchant: "Dinner",
      counterparty: "Alex",
      transactionDate: "2026-01-01",
      totalAmount: "100.0000",
      payerShare: "50.0000",
      receivableAmount: "50.0000",
    },
  });
  expect(res.status()).toBe(401);
});
