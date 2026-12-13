import assert from "node:assert/strict";
import test from "node:test";
import { classifyTrialAlert, evaluateMandateThreshold } from "../services/subscriptions.js";

test("classifyTrialAlert classifies T_24H, T_72H, EXPIRED, and OK", () => {
  const now = new Date("2026-01-10T00:00:00Z");
  assert.equal(classifyTrialAlert(new Date("2026-01-09T23:00:00Z"), now), "EXPIRED");
  assert.equal(classifyTrialAlert(new Date("2026-01-10T12:00:00Z"), now), "T_24H");
  assert.equal(classifyTrialAlert(new Date("2026-01-12T00:00:00Z"), now), "T_72H");
  assert.equal(classifyTrialAlert(new Date("2026-01-15T00:00:00Z"), now), "OK");
});

test("evaluateMandateThreshold enforces C11 frozen limits", () => {
  assert.equal(evaluateMandateThreshold("GENERAL", "15000.0000").flag, "OK");
  assert.equal(evaluateMandateThreshold("GENERAL", "15000.0001").flag, "MANUAL_AFA_REQUIRED");
  assert.equal(evaluateMandateThreshold("INSURANCE", "100000.0000").flag, "OK");
  assert.equal(evaluateMandateThreshold("INSURANCE", "100000.0001").flag, "MANUAL_AFA_REQUIRED");
  assert.equal(evaluateMandateThreshold("MUTUAL_FUND", "100000.0001").flag, "MANUAL_AFA_REQUIRED");
  assert.equal(evaluateMandateThreshold("CARD", "100000.0001").flag, "MANUAL_AFA_REQUIRED");
});
