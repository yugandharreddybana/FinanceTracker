import assert from "node:assert/strict";
import test from "node:test";
import { validateSplitInput } from "../services/splits.js";

test("validateSplitInput accepts payerShare + receivableAmount === totalAmount at scale 4", () => {
  const result = validateSplitInput({
    accountId: "hdfc-1",
    merchant: "Dinner",
    counterparty: "Alex",
    transactionDate: "2026-01-15",
    totalAmount: "1500.0000",
    payerShare: "500.0000",
    receivableAmount: "1000.0000",
  });
  assert.equal(result.totalAmount, "1500.0000");
  assert.equal(result.payerShare, "500.0000");
  assert.equal(result.receivableAmount, "1000.0000");
});

test("validateSplitInput rejects mismatched payerShare + receivableAmount", () => {
  assert.throws(() =>
    validateSplitInput({
      accountId: "hdfc-1",
      merchant: "Dinner",
      counterparty: "Alex",
      transactionDate: "2026-01-15",
      totalAmount: "1500.0000",
      payerShare: "500.0000",
      receivableAmount: "900.0000",
    }),
  );
});
