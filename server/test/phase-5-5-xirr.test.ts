import assert from "node:assert/strict";
import test from "node:test";
import { computeMfOverlap, computeSipStepUp, computeXirr } from "../services/investmentsModule.js";

test("computeXirr converges on 1-year 10% return", () => {
  const xirr = computeXirr([
    { date: new Date("2025-01-01T00:00:00Z"), amount: -10000 },
    { date: new Date("2026-01-01T00:00:00Z"), amount: 11000 },
  ]);
  assert.equal(xirr, "10.0000");
});

test("computeMfOverlap computes Jaccard overlap percentage at scale 4", () => {
  assert.equal(computeMfOverlap(["RELIANCE", "TCS", "INFY"], ["TCS", "INFY", "HDFC"]), "50.0000");
});

test("computeSipStepUp computes stepped-up corpus at scale 4", () => {
  const corpus = computeSipStepUp("10000.0000", "10", "12", 1);
  assert.equal(corpus, "128093.2804");
});
