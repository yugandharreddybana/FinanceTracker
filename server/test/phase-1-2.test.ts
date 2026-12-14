import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, test, before, after } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Prisma } from "@prisma/client";
import { createApp } from "../app.js";
import { db, disconnectDb } from "../lib/prisma.js";
import { backfillJournalEntries, createTransaction } from "../services/ledger.js";
import { Decimal, money } from "../../shared/money.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://postgres:admin@localhost:5432/finance";
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-access-secret-0123456789abcdef";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret-0123456789abcdef";
process.env.CSRF_SECRET = process.env.CSRF_SECRET || "test-csrf-secret-0123456789abcdef";

let server: Server;
let base = "";

function cookiesFrom(response: Response): string {
  return (typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [])
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

function mergeCookies(current: string, response: Response): string {
  const jar = new Map(current.split("; ").filter(Boolean).map((part) => {
    const index = part.indexOf("=");
    return [part.slice(0, index), part.slice(index + 1)] as const;
  }));
  for (const cookie of typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : []) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");
    jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

function csrfFrom(jar: string): string {
  const match = jar.split("; ").find((part) => part.startsWith("ft_csrf="));
  return match ? decodeURIComponent(match.slice("ft_csrf=".length)) : "";
}

async function registerUser(label: string): Promise<{ jar: string; userId: string }> {
  const csrfRes = await fetch(`${base}/api/auth/csrf`);
  let jar = cookiesFrom(csrfRes);
  const csrfToken = csrfFrom(jar);
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      cookie: jar,
    },
    body: JSON.stringify({
      name: `Journal ${label}`,
      email: `journal-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      password: "correct-horse-battery-staple",
    }),
  });
  assert.equal(res.status, 201, `Registration failed: ${await res.clone().text()}`);
  jar = mergeCookies(jar, res);
  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: jar } });
  assert.equal(me.status, 200);
  const body = await me.json() as { user: { uid: string } };
  await db().bankAccount.create({
    data: {
      id: `bank-${crypto.randomUUID()}`,
      userId: body.user.uid,
      name: "Test Bank",
      type: "bank",
      balance: new Prisma.Decimal("0.0000"),
      currency: "INR",
      isPrimary: true,
    },
  });
  return { jar, userId: body.user.uid };
}

async function api(jar: string, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "X-CSRF-Token": csrfFrom(jar) } : {}),
      ...headers,
      cookie: jar,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

before(async () => {
  const app = createApp();
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await disconnectDb();
});

describe("Journal read API", () => {
  test("limit is validated to 1..200", async () => {
    const { jar } = await registerUser("limit");
    for (const value of ["0", "201", "abc", "-1"]) {
      const res = await api(jar, `/api/finance/journal?limit=${value}`);
      assert.equal(res.status, 400, `limit=${value} should be rejected`);
      assert.equal((await res.json() as { error: string }).error, "limit must be 1..200");
    }
    const ok = await api(jar, "/api/finance/journal?limit=200");
    assert.equal(ok.status, 200);
  });

  test("balances 0.1000 + 0.2000 and keeps foreign entries private", async () => {
    const { jar, userId } = await registerUser("balance");
    const first = await createTransaction(userId, { amount: "0.1000", type: "expense", merchant: "Pen", category: "Office" });
    await createTransaction(userId, { amount: "0.2000", type: "expense", merchant: "Paper", category: "Office" });

    const res = await api(jar, "/api/finance/journal?limit=200");
    assert.equal(res.status, 200);
    const body = await res.json() as { entries: Array<{ id: string; lines: Array<{ side: string; amount: string }> }> };
    const debit = body.entries
      .flatMap((entry) => entry.lines)
      .filter((line) => line.side === "DEBIT")
      .reduce((total, line) => total.add(new Decimal(line.amount)), new Decimal(0));
    assert.equal(money(debit, 4), "0.3000");
    assert.ok(body.entries.some((entry) => entry.id));

    const foreign = await registerUser("foreign");
    const denied = await api(foreign.jar, `/api/finance/journal/${body.entries[0].id}`);
    assert.equal(denied.status, 404);
    assert.equal((await denied.json() as { error: string }).error, "Journal entry not found");
    assert.ok(first.id);
  });

  test("idempotency key retries post one original entry", async () => {
    const { jar, userId } = await registerUser("idempotent");
    const key = `retry-${crypto.randomUUID()}`;
    const payload = { amount: "12.3400", type: "expense", merchant: "Retry merchant", category: "Misc", date: "2026-02-03" };
    const first = await api(jar, "/api/finance/transactions", "POST", payload, { "X-Idempotency-Key": key });
    const second = await api(jar, "/api/finance/transactions", "POST", payload, { "X-Idempotency-Key": key });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    const firstBody = await first.json() as { id: string };
    const secondBody = await second.json() as { id: string };
    assert.equal(firstBody.id, secondBody.id);

    const originals = await db().journalEntry.count({
      where: { userId, sourceType: "TRANSACTION", sourceId: firstBody.id, reversalOf: null },
    });
    assert.equal(originals, 1);
  });
});

describe("Journal database invariants", () => {
  test("unbalanced and mixed-currency postings fail at commit and leave no entry", async () => {
    const { userId } = await registerUser("db-invariants");
    const run = async (lineAmount: string, currency: string, secondCurrency: string) => {
      const entryId = `jrn_test_${crypto.randomUUID()}`;
      await assert.rejects(
        db().$transaction(async (tx) => {
          await tx.journalEntry.create({
            data: {
              id: entryId,
              userId,
              entryDate: new Date("2026-03-01T00:00:00Z"),
              sourceType: "TEST",
              sourceId: null,
              memo: "invariant test",
              currency: "INR",
              contentSha256: "test",
              calculationId: null,
              reversalOf: null,
            },
          });
          await tx.journalLine.create({
            data: { id: `line_${crypto.randomUUID()}`, entryId, lineNo: 1, side: "DEBIT", accountCode: "EXPENSE:TEST", amount: new Prisma.Decimal("10.0000"), currency },
          });
          await tx.journalLine.create({
            data: { id: `line_${crypto.randomUUID()}`, entryId, lineNo: 2, side: "CREDIT", accountCode: "ASSET:BANK:TEST", amount: new Prisma.Decimal(lineAmount), currency: secondCurrency },
          });
        }),
        /not balanced/,
      );
      assert.equal(await db().journalEntry.findUnique({ where: { id: entryId } }), null);
    };

    await run("9.9999", "INR", "INR");
    await run("10.0000", "INR", "USD");
  });

  test("backfill reports bad rows, parses legacy dates, and is idempotent", async () => {
    const { userId } = await registerUser("backfill");
    await createTransaction(userId, { amount: "50.0000", type: "income", merchant: "Salary", category: "Salary", date: "2026-01-01" });

    const baseRow = {
      userId,
      status: "confirmed",
      currency: "INR",
    };
    const validLegacyId = `tx-legacy-valid-${crypto.randomUUID()}`;
    const badDateId = `tx-legacy-baddate-${crypto.randomUUID()}`;
    const zeroId = `tx-legacy-zero-${crypto.randomUUID()}`;
    const unknownTypeId = `tx-legacy-unknown-${crypto.randomUUID()}`;
    const voidedId = `tx-legacy-voided-${crypto.randomUUID()}`;

    await db().transaction.createMany({
      data: [
        { ...baseRow, id: validLegacyId, amount: new Prisma.Decimal("123.4500"), type: "expense", category: "Food", merchant: "Legacy", legacyDate: "2025-01-15", transactionDate: null },
        { ...baseRow, id: badDateId, amount: new Prisma.Decimal("11.0000"), type: "expense", category: "Food", merchant: "Bad date", legacyDate: "15-01-2025", transactionDate: null },
        { ...baseRow, id: zeroId, amount: null, type: "expense", category: "Food", merchant: "No amount", legacyDate: "2025-01-16", transactionDate: null },
        { ...baseRow, id: unknownTypeId, amount: new Prisma.Decimal("12.0000"), type: "transfer", category: "Move", merchant: "Unknown type", legacyDate: "2025-01-17", transactionDate: null },
        { ...baseRow, id: voidedId, amount: new Prisma.Decimal("13.0000"), type: "expense", category: "Food", merchant: "Voided", legacyDate: "2025-01-18", transactionDate: null, status: "VOIDED" },
      ],
    });

    const first = await backfillJournalEntries(userId);
    assert.ok(first.created >= 1);
    assert.ok(first.failed >= 3);
    const issueIds = first.issues.map((issue) => issue.id);
    assert.ok(issueIds.includes(badDateId));
    assert.ok(issueIds.includes(zeroId));
    assert.ok(issueIds.includes(unknownTypeId));
    assert.ok(!issueIds.includes(voidedId));

    const report = await db().migrationReport.findUnique({ where: { id: first.reportId } });
    assert.ok(report);
    assert.equal(report.version, "1.2");
    const reportJson = report.report as { processed: number; created: number; failed: number; issues: unknown[] };
    assert.equal(reportJson.created, first.created);
    assert.equal(reportJson.failed, first.failed);

    const legacyEntry = await db().journalEntry.findFirst({
      where: { userId, sourceType: "TRANSACTION", sourceId: validLegacyId, reversalOf: null },
    });
    assert.ok(legacyEntry);
    assert.equal(legacyEntry.entryDate.toISOString(), "2025-01-15T00:00:00.000Z");

    const before = await db().journalEntry.count({ where: { userId } });
    const second = await backfillJournalEntries(userId);
    const after = await db().journalEntry.count({ where: { userId } });
    assert.equal(second.created, 0);
    assert.equal(after, before);
  });
});
