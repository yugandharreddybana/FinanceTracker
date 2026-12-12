import assert from "node:assert/strict";
import { test } from "node:test";
import { add, chartNumber, cmp, money, sub } from "./money.ts";

test("0.1 + 0.2 is 0.3000 at money scale", () => {
  assert.equal(add("0.1000", "0.2000", 4), "0.3000");
});

test("half-even rounding at scale 4", () => {
  assert.equal(money("1.22505", 4), "1.2250");
  assert.equal(money("1.22515", 4), "1.2252");
});

test("subtraction keeps scale-4 strings", () => {
  assert.equal(sub("100.0000", "0.1000", 4), "99.9000");
  assert.equal(cmp("99.9000", "99.9000"), 0);
});

test("rate and quantity scales", () => {
  assert.equal(money("12.5", 6), "12.500000");
  assert.equal(money("1.25", 6), "1.250000");
});

test("chartNumber is exact for scale-4 values inside the safe integer range", () => {
  assert.equal(chartNumber("99.9000"), 99.9);
  assert.equal(chartNumber("0.1000"), 0.1);
});

test("non-strings are rejected", () => {
  assert.throws(() => money(1 as unknown as string, 4));
});
