import assert from "node:assert/strict";
import test from "node:test";
import { computeSha256, parseCsvRows, reconcileBalances } from "../services/statementImport.js";

test("computeSha256 is deterministic for identical CSV payloads", () => {
  const csv = "date,merchant,amount,type\n2026-01-01,Salary,5000,INCOME\n";
  assert.equal(computeSha256(csv), computeSha256(csv));
  assert.equal(computeSha256(csv).length, 64);
});

test("parseCsvRows normalizes amounts to scale-4 strings", () => {
  const csv = [
    "date,merchant,amount,type,category,currency",
    "2026-01-01,Salary,5000,INCOME,Salary,inr",
    "2026-01-02,Cafe,125.5,EXPENSE,Food,inr",
  ].join("\n");
  const rows = parseCsvRows(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].amount, "5000.0000");
  assert.equal(rows[0].type, "INCOME");
  assert.equal(rows[1].amount, "125.5000");
  assert.equal(rows[1].type, "EXPENSE");
  assert.equal(rows[1].currency, "INR");
});

test("reconcileBalances detects clean match and mismatch", () => {
  const rows = parseCsvRows("date,merchant,amount,type\n2026-01-01,Salary,1000,INCOME\n2026-01-02,Rent,400,EXPENSE\n");
  const ok = reconcileBalances("100.0000", "700.0000", rows);
  assert.equal(ok.balanced, true);
  assert.equal(ok.expectedClosing, "700.0000");

  const mismatch = reconcileBalances("100.0000", "650.0000", rows);
  assert.equal(mismatch.balanced, false);
  assert.equal(mismatch.expectedClosing, "700.0000");
});
