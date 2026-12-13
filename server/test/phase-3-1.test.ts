import assert from "node:assert/strict";
import test from "node:test";
import { validateCardCycle } from "../services/cards.js";

test("validateCardCycle accepts mad <= tad at scale 4", () => {
  const res = validateCardCycle("1500.0000", "25000.0000");
  assert.equal(res.mad, "1500.0000");
  assert.equal(res.tad, "25000.0000");
});

test("validateCardCycle rejects mad > tad", () => {
  assert.throws(() => validateCardCycle("30000.0000", "25000.0000"));
});
