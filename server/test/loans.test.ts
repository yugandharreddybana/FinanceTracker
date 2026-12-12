import assert from "node:assert/strict";
import { test } from "node:test";
import { Decimal, money } from "../../shared/money.ts";
import { buildSchedule } from "../services/loans.ts";

test("amortisation principal sums back to the loan at scale 4", () => {
  const schedule = buildSchedule("100000.0000", "12.000000", 1, "2026-01-01");
  assert.equal(schedule.payments.length, 12);
  const principal = schedule.payments.reduce((total, payment) => total.add(payment.principal), new Decimal(0));
  assert.equal(money(principal, 4), "100000.0000");
  for (const payment of schedule.payments) {
    assert.equal(money(new Decimal(payment.principal).add(payment.interest), 4), payment.amount);
    assert.match(payment.amount, /^\d+\.\d{4}$/);
    assert.match(payment.interest, /^\d+\.\d{4}$/);
  }
});

test("zero-interest schedule splits principal evenly", () => {
  const schedule = buildSchedule("1200.0000", "0.000000", 1, "2026-01-01");
  assert.equal(schedule.emi, "100.0000");
  assert.equal(schedule.payments.every((payment) => payment.interest === "0.0000"), true);
});
