import assert from "node:assert/strict";
import test from "node:test";
import { money } from "../../shared/money.js";

test("Subscription amount normalization preserves scale-4 precision", () => {
  assert.equal(money("499.00", 4), "499.0000");
  assert.equal(money("19.99", 4), "19.9900");
});
