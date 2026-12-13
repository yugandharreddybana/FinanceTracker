import assert from "node:assert/strict";
import test from "node:test";
import {
  computeTradeCharges,
  isNseTradingDay,
  isOvernightEventTrap,
  shouldAutoSquareOffMis,
} from "../services/trading.js";

test("isNseTradingDay excludes weekends and NSE holidays", () => {
  const holidays = new Set(["2026-01-26"]);
  assert.equal(isNseTradingDay(new Date("2026-01-26T05:00:00Z"), holidays), false);
  assert.equal(isNseTradingDay(new Date("2026-01-25T05:00:00Z"), holidays), false); // Sunday
  assert.equal(isNseTradingDay(new Date("2026-01-27T05:00:00Z"), holidays), true);
});

test("shouldAutoSquareOffMis triggers at 15:05 IST (09:35 UTC) and overnight trap at 15:30 IST", () => {
  assert.equal(shouldAutoSquareOffMis(new Date("2026-01-27T09:34:00Z")), false);
  assert.equal(shouldAutoSquareOffMis(new Date("2026-01-27T09:35:00Z")), true);
  assert.equal(isOvernightEventTrap(new Date("2026-01-27T10:00:00Z")), true);
});

test("computeTradeCharges enforces CNC DP charge guardrail", () => {
  const cnc = computeTradeCharges("CNC", "10000.0000", "10000.0000");
  assert.equal(cnc.dpCharge, "15.9300");

  assert.throws(() => computeTradeCharges("CNC", "100.0000", "10.0000"));
});
