import assert from "node:assert/strict";
import test from "node:test";
import { computeFy202627Tax, recalculateLoanEmi } from "../services/planning.js";

test("recalculateLoanEmi recalculates EMI at scale 4", () => {
  const emi = recalculateLoanEmi("1000000.0000", "8.500000", 120);
  assert.equal(emi, "12398.5689");
});

test("computeFy202627Tax enforces C9 constants (80D only in OLD, STCG 20%, LTCG 12.5% above 125000)", () => {
  const oldRegime = computeFy202627Tax({
    regime: "OLD",
    salaryAndIntradayIncome: "1500000.0000",
    stcgEquity: "100000.0000",
    ltcgEquity: "225000.0000",
    section80D: "25000.0000",
  });
  assert.equal(oldRegime.deduction80D, "25000.0000");
  assert.equal(oldRegime.stcgTax, "20000.0000");
  assert.equal(oldRegime.ltcgTax, "12500.0000");

  const newRegime = computeFy202627Tax({
    regime: "NEW",
    salaryAndIntradayIncome: "1500000.0000",
    stcgEquity: "100000.0000",
    ltcgEquity: "225000.0000",
    section80D: "25000.0000",
  });
  assert.equal(newRegime.deduction80D, "0.0000");
});
