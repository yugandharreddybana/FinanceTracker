import { test, expect } from "@playwright/test";

test("Edge 05: transfer endpoint rejects unauthenticated requests", async ({ request }) => {
  const res = await request.post("/api/finance/transfers", {
    data: { kind: "ATM", sourceAccountId: "a1", amount: "100.0000", transactionDate: "2026-01-01" },
  });
  expect(res.status()).toBe(401);
});
