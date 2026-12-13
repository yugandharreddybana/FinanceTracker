import { test, expect } from "@playwright/test";

test("Edge 01: statement CSV import endpoint rejects unauthenticated requests", async ({ request }) => {
  const res = await request.post("/api/finance/imports/csv", {
    data: { accountId: "a1", filename: "test.csv", csvText: "date,merchant,amount\n2026-01-01,Test,10" },
  });
  expect(res.status()).toBe(401);
});
