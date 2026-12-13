import assert from "node:assert/strict";
import test from "node:test";
import { allocateFifoSettlement } from "../services/cards.js";

test("allocateFifoSettlement applies FIFO MAD -> TAD -> unbilled -> overpayment", () => {
  const res = allocateFifoSettlement("12000.0000", "1500.0000", "8000.0000", "2500.0000");
  assert.equal(res.appliedToMad, "1500.0000");
  assert.equal(res.appliedToTad, "6500.0000");
  assert.equal(res.appliedToUnbilled, "2500.0000");
  assert.equal(res.overpayment, "1500.0000");
  assert.equal(res.forfeitsInterestFree, false);
});

test("allocateFifoSettlement flags forfeitsInterestFree when payment < TAD", () => {
  const res = allocateFifoSettlement("2000.0000", "1500.0000", "8000.0000", "2500.0000");
  assert.equal(res.appliedToMad, "1500.0000");
  assert.equal(res.appliedToTad, "500.0000");
  assert.equal(res.appliedToUnbilled, "0.0000");
  assert.equal(res.overpayment, "0.0000");
  assert.equal(res.forfeitsInterestFree, true);
});
