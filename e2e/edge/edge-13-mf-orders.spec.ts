import { test, expect } from "@playwright/test";

test("Edge 13 (MF Orders): rejects unauthenticated dividend/switch requests", async ({ request }) => {
  const r1 = await request.post("/api/investment/dividends", {
    data: { accountId: "a1", symbol: "RELIANCE", amount: "500.0000", receivedAt: "2026-01-20" },
  });
  expect(r1.status()).toBe(401);

  const r2 = await request.post("/api/investment/mf-switch", {
    data: { sourceScheme: "119551", targetScheme: "119552", amount: "10000.0000", sourceNav: "100", targetNav: "200", executedAt: "2026-01-20" },
  });
  expect(r2.status()).toBe(401);
});
