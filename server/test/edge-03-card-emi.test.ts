import assert from "node:assert/strict";
import test from "node:test";
import { computeAvailableLimit, validateCardEmi } from "../services/cards.js";

test("computeAvailableLimit blocks outstanding EMI principal", () => {
  const avail = computeAvailableLimit("100000.0000", "10000.0000", "5000.0000", "30000.0000");
  assert.equal(avail, "55000.0000");
});

test("validateCardEmi requires positive subsidyAmount for no-cost EMI", () => {
  const ok = validateCardEmi({
    principal: "60000.0000",
    interestRate: "15.0000",
    tenureMonths: 6,
    isNoCost: true,
    subsidyAmount: "3000.0000",
  });
  assert.equal(ok.subsidyAmount, "3000.0000");
  assert.equal(ok.monthlyInstallment, "9500.0000");

  assert.throws(() =>
    validateCardEmi({
      principal: "60000.0000",
      interestRate: "15.0000",
      tenureMonths: 6,
      isNoCost: true,
      subsidyAmount: "0",
    }),
  );
});
