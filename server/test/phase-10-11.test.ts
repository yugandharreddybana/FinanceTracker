import assert from "node:assert/strict";
import test from "node:test";
import { checkRulesFreshness, computeFinancialHealthScore } from "../services/calibration.js";

test("computeFinancialHealthScore scores EXCELLENT and AT_RISK bands", () => {
  const high = computeFinancialHealthScore({
    savingsRatePct: "25",
    debtToIncomePct: "15",
    emergencyMonths: "8",
  });
  assert.equal(high.score, 100);
  assert.equal(high.band, "EXCELLENT");

  const low = computeFinancialHealthScore({
    savingsRatePct: "0",
    debtToIncomePct: "60",
    emergencyMonths: "0",
  });
  assert.equal(low.score, 35);
  assert.equal(low.band, "AT_RISK");
});

test("checkRulesFreshness detects stale rules beyond 30 days", () => {
  const now = new Date("2026-02-15T00:00:00Z");
  assert.equal(checkRulesFreshness(new Date("2026-02-01T00:00:00Z"), now).fresh, true);
  assert.equal(checkRulesFreshness(new Date("2026-01-01T00:00:00Z"), now).fresh, false);
});
