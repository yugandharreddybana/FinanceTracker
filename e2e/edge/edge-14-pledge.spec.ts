import { test, expect } from "@playwright/test";

test("Edge 14 (T+1 & Pledge): rejects unauthenticated pledge/settlement requests", async ({ request }) => {
  const r1 = await request.post("/api/investment/pledges", {
    data: { symbol: "RELIANCE", quantity: "10", lender: "Zerodha" },
  });
  expect(r1.status()).toBe(401);

  const r2 = await request.post("/api/investment/settlements", {
    data: { symbol: "RELIANCE", quantity: "10", tradeDate: "2026-01-20" },
  });
  expect(r2.status()).toBe(401);
});
