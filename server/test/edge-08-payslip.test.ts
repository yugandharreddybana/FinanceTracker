import assert from "node:assert/strict";
import test from "node:test";
import { validatePayslip } from "../services/payslip.js";

test("validatePayslip accepts balanced gross-to-net breakdown at scale 4", () => {
  const result = validatePayslip({
    accountId: "hdfc-salary",
    payDate: "2026-01-31",
    gross: "100000.0000",
    net: "82500.0000",
    earnings: [
      { label: "Basic", amount: "60000.0000" },
      { label: "HRA", amount: "40000.0000" },
    ],
    deductions: [
      { label: "TDS", amount: "12500.0000" },
      { label: "PF", amount: "5000.0000" },
    ],
  });
  assert.equal(result.gross, "100000.0000");
  assert.equal(result.net, "82500.0000");
  assert.equal(result.totalDeductions, "17500.0000");
});

test("validatePayslip rejects earnings != gross", () => {
  assert.throws(() =>
    validatePayslip({
      accountId: "hdfc-salary",
      payDate: "2026-01-31",
      gross: "100000.0000",
      net: "82500.0000",
      earnings: [{ label: "Basic", amount: "90000.0000" }],
      deductions: [{ label: "TDS", amount: "17500.0000" }],
    }),
  );
});

test("validatePayslip rejects deductions != gross - net", () => {
  assert.throws(() =>
    validatePayslip({
      accountId: "hdfc-salary",
      payDate: "2026-01-31",
      gross: "100000.0000",
      net: "82500.0000",
      earnings: [{ label: "Basic", amount: "100000.0000" }],
      deductions: [{ label: "TDS", amount: "15000.0000" }],
    }),
  );
});
