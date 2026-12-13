import assert from "node:assert/strict";
import test from "node:test";
import { validateSellableQuantity } from "../services/investmentsModule.js";

test("validateSellableQuantity blocks selling pledged or pending-settlement shares", () => {
  const free = validateSellableQuantity("100.000000", "20.000000", "30.000000", "50.000000");
  assert.equal(free, "50.000000");

  assert.throws(() =>
    validateSellableQuantity("100.000000", "20.000000", "30.000000", "51.000000"),
  );
});
