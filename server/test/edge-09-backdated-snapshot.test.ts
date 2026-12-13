import assert from "node:assert/strict";
import test from "node:test";
import { computeNetWorth } from "../services/snapshots.js";

test("computeNetWorth computes assets - liabilities at scale 4", () => {
  assert.equal(computeNetWorth("150000.2500", "45000.1250"), "105000.1250");
  assert.equal(computeNetWorth("0.3000", "0.1000"), "0.2000");
});
