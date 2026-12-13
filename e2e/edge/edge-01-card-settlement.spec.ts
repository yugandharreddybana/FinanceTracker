import { test, expect } from "@playwright/test";

test("Edge 01 (Card Settlement): rejects unauthenticated settlement requests", async ({ request }) => {
  const res = await request.post("/api/finance/cards/card-1/settle", {
    data: { sourceAccountId: "a1", amount: "1500.0000", transactionDate: "2026-01-20" },
  });
  expect(res.status()).toBe(401);
});
