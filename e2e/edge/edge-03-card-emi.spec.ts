import { test, expect } from "@playwright/test";

test("Edge 03 (Card EMI): rejects unauthenticated EMI requests", async ({ request }) => {
  const res = await request.post("/api/finance/cards/card-1/emis", {
    data: {
      principal: "60000.0000",
      interestRate: "15.0000",
      tenureMonths: 6,
      isNoCost: true,
      subsidyAmount: "3000.0000",
      transactionDate: "2026-01-20",
    },
  });
  expect(res.status()).toBe(401);
});
