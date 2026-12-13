import { test, expect } from "@playwright/test";

test("Edge 15 (NSE Square-Off): rejects unauthenticated trade plan requests", async ({ request }) => {
  const res = await request.post("/api/finance/trades", {
    data: {
      symbol: "RELIANCE",
      product: "MIS",
      entryPrice: "2900.0000",
      target1: "2930.0000",
      target2: "2960.0000",
      target3: "3000.0000",
      stopLoss: "2870.0000",
      score: 82,
      capital: "50000.0000",
    },
  });
  expect(res.status()).toBe(401);
});
