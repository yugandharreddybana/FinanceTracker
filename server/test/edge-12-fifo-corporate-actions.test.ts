import assert from "node:assert/strict";
import test from "node:test";
import { allocateFifoDisposal, applyCorporateActionRatio } from "../services/investmentsModule.js";

test("allocateFifoDisposal consumes oldest open lot first", () => {
  const res = allocateFifoDisposal(
    [
      { id: "lot-1", openQuantity: "10.000000", costPerUnit: "100.0000" },
      { id: "lot-2", openQuantity: "10.000000", costPerUnit: "150.0000" },
    ],
    "15.000000",
    "200.0000",
  );
  assert.equal(res.length, 2);
  assert.equal(res[0].lotId, "lot-1");
  assert.equal(res[0].consumedQty, "10.000000");
  assert.equal(res[0].realizedPnl, "1000.0000");
  assert.equal(res[1].lotId, "lot-2");
  assert.equal(res[1].consumedQty, "5.000000");
  assert.equal(res[1].realizedPnl, "250.0000");
});

test("applyCorporateActionRatio rewrites lot quantity at scale 6 and preserves cost basis", () => {
  const split = applyCorporateActionRatio("10.000000", "1000.0000", "5.000000");
  assert.equal(split.newQty, "50.000000");
  assert.equal(split.newCostPerUnit, "200.0000");
});
