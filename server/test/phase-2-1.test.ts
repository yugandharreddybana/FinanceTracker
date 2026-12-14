import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, test, before, after } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../app.js";
import { db, disconnectDb } from "../lib/prisma.js";
import { Decimal } from "../../shared/money.js";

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

interface Session {
  jar: string;
  userId: string;
  accountId: string;
}

async function registerUser(label: string): Promise<Session> {
  const csrfRes = await fetch(`${base}/api/auth/csrf`);
  let jar = cookiesFrom(csrfRes);
  const csrfToken = csrfFrom(jar);
  const email = `statement-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken, cookie: jar },
    body: JSON.stringify({ name: `Statement ${label}`, email, password: "correct-horse-battery-staple" }),
  });
  assert.equal(res.status, 201, `Registration failed: ${await res.clone().text()}`);
  jar = mergeCookies(jar, res);

  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: jar } });
  assert.equal(me.status, 200);
  const { user } = await me.json() as { user: { uid: string } };

  const account = await api(jar, "/api/finance/accounts", "POST", {
    name: "Statement Bank",
    type: "CHECKING",
    balance: "0.0000",
    currency: "INR",
  });
  assert.equal(account.status, 201, `Account create failed: ${await account.clone().text()}`);
  const accountBody = await account.json() as { id: string };
  return { jar, userId: user.uid, accountId: accountBody.id };
}

async function api(jar: string, path: string, method = "GET", body?: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "X-CSRF-Token": csrfFrom(jar) } : {}),
      cookie: jar,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function importCsv(
  session: Session,
  filename: string,
  csvText: string,
  openingBalance?: string,
  closingBalance?: string,
): Promise<Response> {
  return api(session.jar, "/api/finance/imports/csv", "POST", {
    accountId: session.accountId,
    filename,
    csvText,
    openingBalance,
    closingBalance,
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

describe("Statement import reconciliation", () => {
  test("clean import posts balanced journals and rejects duplicate SHA-256", async () => {
    const session = await registerUser("clean");
    const csv = "date,merchant,amount,type\n2026-01-01,Salary,1000,INCOME\n2026-01-02,Rent,400,EXPENSE";
    const res = await importCsv(session, "clean.csv", csv, "100.0000", "700.0000");
    assert.equal(res.status, 201);
    const body = await res.json() as { status: string; importId: string };
    assert.equal(body.status, "COMMITTED");

    const transactions = await db().transaction.findMany({ where: { userId: session.userId } });
    assert.equal(transactions.length, 2);
    const entries = await db().journalEntry.findMany({
      where: { userId: session.userId, sourceType: "TRANSACTION", reversalOf: null },
      include: { lines: true },
    });
    assert.equal(entries.length, 2);
    for (const entry of entries) {
      const debit = entry.lines
        .filter((line) => line.side === "DEBIT")
        .reduce((sum, line) => sum.add(new Decimal(line.amount.toString())), new Decimal(0));
      const credit = entry.lines
        .filter((line) => line.side === "CREDIT")
        .reduce((sum, line) => sum.add(new Decimal(line.amount.toString())), new Decimal(0));
      assert.equal(debit.toFixed(4), credit.toFixed(4));
      assert.ok(debit.gt(0));
    }

    const duplicate = await importCsv(session, "clean.csv", csv, "100.0000", "700.0000");
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json() as { error: string }).error, "Duplicate statement import (SHA-256 already exists)");
  });

  test("balance mismatch waits for approval, then commits rows atomically once", async () => {
    const session = await registerUser("mismatch");
    const csv = "date,merchant,amount,type\n2026-02-01,Salary,1000,INCOME\n2026-02-02,Rent,400,EXPENSE";
    const pending = await importCsv(session, "mismatch.csv", csv, "100.0000", "650.0000");
    assert.equal(pending.status, 202);
    const pendingBody = await pending.json() as { status: string; importId: string; approvalId: string };
    assert.equal(pendingBody.status, "NEEDS_REVIEW");
    assert.match(pendingBody.approvalId, /^hitl_/);

    assert.equal(await db().transaction.count({ where: { userId: session.userId } }), 0);
    const queue = await db().hitlActionQueue.findUnique({ where: { id: pendingBody.approvalId } });
    assert.ok(queue);
    assert.equal(queue.checkpoint, "DOCUMENT_INGESTION");
    assert.equal(queue.status, "PENDING");
    assert.equal(queue.riskTier, 2);
    const audit = await db().hitlAuditLog.findMany({ where: { actionId: pendingBody.approvalId } });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].event, "PROPOSED");

    const approved = await api(session.jar, `/api/finance/hitl/${pendingBody.approvalId}/approve`, "POST");
    assert.equal(approved.status, 200);
    assert.equal(await db().transaction.count({ where: { userId: session.userId } }), 2);
    const statement = await db().statementImport.findUnique({ where: { id: pendingBody.importId } });
    assert.equal(statement?.status, "COMMITTED");

    const repeated = await api(session.jar, `/api/finance/hitl/${pendingBody.approvalId}/approve`, "POST");
    assert.equal(repeated.status, 409);
    assert.equal(await db().transaction.count({ where: { userId: session.userId } }), 2);
  });

  test("rejecting a mismatch leaves the ledger untouched", async () => {
    const session = await registerUser("reject");
    const csv = "date,merchant,amount,type\n2026-03-01,Salary,1000,INCOME\n2026-03-02,Rent,400,EXPENSE";
    const pending = await importCsv(session, "reject.csv", csv, "100.0000", "650.0000");
    assert.equal(pending.status, 202);
    const { approvalId, importId } = await pending.json() as { approvalId: string; importId: string };

    const rejected = await api(session.jar, `/api/finance/hitl/${approvalId}/reject`, "POST", { reason: "wrong period" });
    assert.equal(rejected.status, 200);
    assert.equal(await db().transaction.count({ where: { userId: session.userId } }), 0);
    const statement = await db().statementImport.findUnique({ where: { id: importId } });
    assert.equal(statement?.status, "REJECTED");
  });

  test("rows that already exist are routed to HITL instead of duplicated", async () => {
    const session = await registerUser("ambiguous");
    const csv = "date,merchant,amount,type\n2026-04-01,Coffee,25.0000,EXPENSE";
    const first = await importCsv(session, "amb-1.csv", csv, undefined, undefined);
    assert.equal(first.status, 201);

    const second = await importCsv(
      session,
      "amb-2.csv",
      "date,merchant,amount,type\n2026-04-01,Coffee,25.0000,EXPENSE\n2026-04-02,Tea,10.0000,EXPENSE",
      undefined,
      undefined,
    );
    assert.equal(second.status, 202);
    const body = await second.json() as { approvalId: string; ambiguousRowIndexes: number[] };
    assert.deepEqual(body.ambiguousRowIndexes, [0]);
    assert.equal(await db().transaction.count({ where: { userId: session.userId } }), 1);

    const rejected = await api(session.jar, `/api/finance/hitl/${body.approvalId}/reject`, "POST", { reason: "duplicate" });
    assert.equal(rejected.status, 200);
    assert.equal(await db().transaction.count({ where: { userId: session.userId } }), 1);
    assert.ok(crypto.randomUUID());
  });
});
