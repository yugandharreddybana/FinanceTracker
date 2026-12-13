import { test, expect } from "@playwright/test";

test("Edge 12 (FIFO Lots): rejects unauthenticated lot disposal requests", async ({ request }) => {
  const res = await request.post("/api/investment/lots/dispose", {
    data: { symbol: "RELIANCE", quantity: "5", sellPricePerUnit: "2900", disposedAt: "2026-01-20" },
  });
  expect(res.status()).toBe(401);
});
