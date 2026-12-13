import assert from "node:assert/strict";
import test from "node:test";
import { validateCardRefund } from "../services/cards.js";

test("validateCardRefund supports MERCHANT_REVERSAL, ISSUER_CHARGEBACK, and PARTIAL", () => {
  const rev = validateCardRefund("MERCHANT_REVERSAL", "2500.0000", "2500.0000");
  assert.equal(rev.amount, "2500.0000");
  assert.equal(rev.creditAccountPrefix, "EXPENSE:CARD_REFUND");

  const cb = validateCardRefund("ISSUER_CHARGEBACK", "2500.0000", "2500.0000");
  assert.equal(cb.creditAccountPrefix, "ASSET:DISPUTE_RECEIVABLE");

  const part = validateCardRefund("PARTIAL", "1000.0000", "2500.0000");
  assert.equal(part.amount, "1000.0000");
});

test("validateCardRefund rejects over-refund", () => {
  assert.throws(() => validateCardRefund("PARTIAL", "3000.0000", "2500.0000"));
});
