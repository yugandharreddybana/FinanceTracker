import { test, expect } from "@playwright/test";

test("Edge 02 (Card Refunds): rejects unauthenticated refund requests", async ({ request }) => {
  const res = await request.post("/api/finance/cards/card-1/refunds", {
    data: {
      originalEntryId: "e1",
      scenario: "PARTIAL",
      amount: "500.0000",
      originalAmount: "1000.0000",
      transactionDate: "2026-01-20",
    },
  });
  expect(res.status()).toBe(401);
});
