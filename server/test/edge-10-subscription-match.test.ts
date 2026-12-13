import assert from "node:assert/strict";
import test from "node:test";
import { computeChargeMatchHash } from "../services/subscriptions.js";

test("computeChargeMatchHash is deterministic for normalized merchant, amount, currency, and month", () => {
  const h1 = computeChargeMatchHash("  Netflix  India ", "499.00", "inr", new Date("2026-01-15T10:00:00Z"));
  const h2 = computeChargeMatchHash("netflix india", "499.0000", "INR", new Date("2026-01-20T00:00:00Z"));
  const h3 = computeChargeMatchHash("netflix india", "499.0000", "INR", new Date("2026-02-01T00:00:00Z"));
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});
