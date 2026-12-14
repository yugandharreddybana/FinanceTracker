import assert from "node:assert/strict";
import test from "node:test";
import { computePolicyPremium, evaluateGraceAndNcb } from "../services/insurance.js";

test("computePolicyPremium applies 0% GST to PERSONAL health/life and 18% to EMPLOYER_GROUP/MOTOR", () => {
  const personal = computePolicyPremium("PERSONAL", "SELF", "20000.0000");
  assert.equal(personal.gstRate, "0.0000");
  assert.equal(personal.gstAmount, "0.0000");
  assert.equal(personal.eligible80D, true);

  const employerGroup = computePolicyPremium("EMPLOYER_GROUP", "EMPLOYER", "10000.0000");
  assert.equal(employerGroup.gstRate, "0.1800");
  assert.equal(employerGroup.gstAmount, "1800.0000");
  assert.equal(employerGroup.eligible80D, false);
});

test("evaluateGraceAndNcb keeps cover in grace with warning and resets NCB on claim", () => {
  const now = new Date("2026-01-10T00:00:00Z");
  const grace = evaluateGraceAndNcb(new Date("2026-01-20T00:00:00Z"), true, "20.0000", now);
  assert.equal(grace.coverActive, true);
  assert.equal(grace.graceWarning, true);
  assert.equal(grace.nextNcbPct, "0.0000");
});
