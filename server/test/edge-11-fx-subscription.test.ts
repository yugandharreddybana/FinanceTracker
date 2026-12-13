import assert from "node:assert/strict";
import test from "node:test";
import { computeFxChargeBreakdown, prorateMidCycleCancel } from "../services/subscriptions.js";

test("computeFxChargeBreakdown computes scale-6 FX rate, scale-4 INR, markup, and 18% GST", () => {
  const res = computeFxChargeBreakdown("20.0000", "85.500000", "0.035");
  assert.equal(res.fxRate, "85.500000");
  assert.equal(res.inrBase, "1710.0000");
  assert.equal(res.markupAmount, "59.8500");
  assert.equal(res.gstOnMarkup, "10.7730");
  assert.equal(res.totalInr, "1780.6230");
});

test("prorateMidCycleCancel uses HALF_EVEN rounding at scale 4", () => {
  assert.equal(prorateMidCycleCancel("1000.0000", 15, 30), "500.0000");
  assert.equal(prorateMidCycleCancel("100.0000", 1, 3), "33.3333");
});
