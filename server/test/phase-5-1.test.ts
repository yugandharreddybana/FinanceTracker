import assert from "node:assert/strict";
import test from "node:test";
import { isPriceStale, needsKiteMorningReauth, parseAmfiNavLine } from "../services/marketData.js";

test("parseAmfiNavLine parses scale-6 NAV and schemeCode", () => {
  const row = parseAmfiNavLine("119551;INF209K01UN8;INF209K01UO6;Aditya Birla Sun Life Frontline Equity;485.123456;10-Jan-2026");
  assert.ok(row);
  assert.equal(row.schemeCode, "119551");
  assert.equal(row.nav, "485.123456");
});

test("isPriceStale flags prices older than 24h", () => {
  const now = new Date("2026-01-10T12:00:00Z");
  assert.equal(isPriceStale(new Date("2026-01-10T00:00:00Z"), now), false);
  assert.equal(isPriceStale(new Date("2026-01-08T00:00:00Z"), now), true);
});

test("needsKiteMorningReauth enforces 06:00 IST (00:30 UTC) daily reset", () => {
  const now = new Date("2026-01-10T03:00:00Z");
  assert.equal(needsKiteMorningReauth(new Date("2026-01-10T01:00:00Z"), now), false);
  assert.equal(needsKiteMorningReauth(new Date("2026-01-09T23:00:00Z"), now), true);
  assert.equal(needsKiteMorningReauth(null, now), true);
});
