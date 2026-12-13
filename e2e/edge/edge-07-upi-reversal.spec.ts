import { test, expect } from "@playwright/test";

test("Edge 07 (UPI Reversal & Refund): rejects unauthenticated UPI reversal/refund requests", async ({ request }) => {
  const r1 = await request.post("/api/finance/upi/reverse", {
    data: { accountId: "a1", originalEntryId: "e1", amount: "500.0000", transactionDate: "2026-01-20" },
  });
  expect(r1.status()).toBe(401);

  const r2 = await request.post("/api/finance/upi/refund", {
    data: { accountId: "a1", originalEntryId: "e1", amount: "500.0000", transactionDate: "2026-01-20" },
  });
  expect(r2.status()).toBe(401);
});
