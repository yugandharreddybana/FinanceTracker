import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Decimal, money } from "../../shared/money.js";

test("Pure decimal addition 0.1000 + 0.2000 equals 0.3000", () => {
  const sum = new Decimal("0.1000").add(new Decimal("0.2000"));
  assert.equal(money(sum, 4), "0.3000");
});

test("Quantity guard preserves 1.1234567 at scale 7", () => {
  assert.equal(money("1.1234567", 7), "1.1234567");
});

test("Test-only NVIDIA SSE fixture exists and parses delta content", () => {
  const fixturePath = path.resolve("server/test/fixtures/nvidia-sse.txt");
  const raw = fs.readFileSync(fixturePath, "utf8");
  const dataLine = raw.split(/\r?\n/).find((l) => l.startsWith("data: {"));
  assert.ok(dataLine);
  const parsed = JSON.parse(dataLine.slice(6));
  assert.equal(parsed.choices[0].delta.content, "ok");
});

test("SQL NUMERIC addition equals 0.3000 on PostgreSQL (when reachable)", async (t) => {
  if (!process.env.DATABASE_URL) {
    if (process.env.CI === "true") assert.fail("DATABASE_URL is required in CI");
    t.skip("DATABASE_URL not set");
    return;
  }
  const { db } = await import("../lib/prisma.js");
  try {
    const rows = await db().$queryRawUnsafe<Array<{ sum: string }>>(
      "SELECT (0.1000::numeric + 0.2000::numeric)::text AS sum",
    );
    assert.equal(rows[0]?.sum, "0.3000");
  } catch (err) {
    if (process.env.CI === "true") throw err;
    t.skip("PostgreSQL not reachable locally");
  }
});
