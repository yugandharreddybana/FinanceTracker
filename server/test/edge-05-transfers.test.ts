import assert from "node:assert/strict";
import test from "node:test";
import { validateTransferInput } from "../services/transfers.js";

test("validateTransferInput handles internal transfer with optional fee", () => {
  const res = validateTransferInput({
    kind: "TRANSFER",
    sourceAccountId: "hdfc-1",
    destinationAccountId: "icici-2",
    amount: "5000.0000",
    fee: "10.5000",
    transactionDate: "2026-01-20",
  });
  assert.equal(res.principal, "5000.0000");
  assert.equal(res.fee, "10.5000");
  assert.equal(res.totalCredit, "5010.5000");
  assert.equal(res.destAccount, "icici-2");
});

test("validateTransferInput defaults ATM destination to CASH", () => {
  const res = validateTransferInput({
    kind: "ATM",
    sourceAccountId: "hdfc-1",
    amount: "2000.0000",
    transactionDate: "2026-01-20",
  });
  assert.equal(res.destAccount, "CASH");
  assert.equal(res.fee, "0.0000");
  assert.equal(res.totalCredit, "2000.0000");
});

test("validateTransferInput rejects self-transfer", () => {
  assert.throws(() =>
    validateTransferInput({
      kind: "TRANSFER",
      sourceAccountId: "hdfc-1",
      destinationAccountId: "hdfc-1",
      amount: "1000.0000",
      transactionDate: "2026-01-20",
    }),
  );
});
