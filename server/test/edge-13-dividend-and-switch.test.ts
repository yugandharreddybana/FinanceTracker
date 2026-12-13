import assert from "node:assert/strict";
import test from "node:test";
import { computeSwitchUnits } from "../services/investmentsModule.js";

test("computeSwitchUnits computes scale-6 units at NAV", () => {
  assert.equal(computeSwitchUnits("10000.0000", "250.000000"), "40.000000");
  assert.equal(computeSwitchUnits("10000.0000", "33.333333"), "300.000003");
});
