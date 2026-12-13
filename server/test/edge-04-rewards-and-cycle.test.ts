import assert from "node:assert/strict";
import test from "node:test";
import { validateCardCycle } from "../services/cards.js";

test("Cycle versioning validates updated MAD <= TAD", () => {
  const updated = validateCardCycle("2000.0000", "30000.0000");
  assert.equal(updated.mad, "2000.0000");
  assert.equal(updated.tad, "30000.0000");
});
