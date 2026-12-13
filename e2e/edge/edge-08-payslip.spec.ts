import { test, expect } from "@playwright/test";

test("Edge 08: payslip endpoint rejects unauthenticated requests", async ({ request }) => {
  const res = await request.post("/api/finance/payslips", {
    data: {
      accountId: "a1",
      payDate: "2026-01-31",
      gross: "1000.0000",
      net: "800.0000",
      earnings: [{ label: "Basic", amount: "1000.0000" }],
      deductions: [{ label: "TDS", amount: "200.0000" }],
    },
  });
  expect(res.status()).toBe(401);
});
