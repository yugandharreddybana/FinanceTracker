import { test, expect } from "@playwright/test";

test("Edge 17 (Insurance): rejects unauthenticated policy requests", async ({ request }) => {
  const res = await request.post("/api/finance/policies", {
    data: { kind: "PERSONAL", insurer: "HDFC Ergo", sumInsured: "1000000.0000" },
  });
  expect(res.status()).toBe(401);
});
