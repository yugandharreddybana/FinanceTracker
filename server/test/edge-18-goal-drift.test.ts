import assert from "node:assert/strict";
import test from "node:test";
import { computeGoalDrift, computeInflationAdjustedGoal, convertTravelBudget } from "../services/planning.js";

test("computeGoalDrift and convertTravelBudget compute exact scale-4 values", () => {
  assert.equal(computeGoalDrift("500000.0000", "325000.0000"), "175000.0000");
  assert.equal(convertTravelBudget("1000.0000", "85.500000"), "85500.0000");
});

test("computeInflationAdjustedGoal projects future corpus and required SIP", () => {
  const res = computeInflationAdjustedGoal("1000000.0000", "6", 5, "12");
  assert.equal(res.futureCorpus, "1338225.5776");
});
