import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMandateThreshold } from "../services/subscriptions.js";

test("UPI mandate check flags MANUAL_AFA_REQUIRED above C11 threshold", () => {
  assert.equal(evaluateMandateThreshold("GENERAL", "20000.0000").flag, "MANUAL_AFA_REQUIRED");
  assert.equal(evaluateMandateThreshold("GENERAL", "5000.0000").flag, "OK");
});
