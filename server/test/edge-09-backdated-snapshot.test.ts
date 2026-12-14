import assert from "node:assert/strict";
import { describe, test, before, after } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../app.js";
import { db, disconnectDb } from "../lib/prisma.js";
import { Decimal } from "../../shared/money.js";
import { computeNetWorth } from "../services/snapshots.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://postgres:admin@localhost:5432/finance";
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-access-secret-0123456789abcdef";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret-0123456789abcdef";
process.env.CSRF_SECRET = process.env.CSRF_SECRET || "test-csrf-secret-0123456789abcdef";

test("computeNetWorth computes assets - liabilities at scale 4", () => {
  assert.equal(computeNetWorth("150000.2500", "45000.1250"), "105000.1250");
  assert.equal(computeNetWorth("0.3000", "0.1000"), "0.2000");
});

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

async function registerUser(label: string): Promise<{ jar: string; userId: string; accountId: string }> {
  const csrfRes = await fetch(`${base}/api/auth/csrf`);
  let jar = cookiesFrom(csrfRes);
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfFrom(jar), cookie: jar },
    body: JSON.stringify({
      name: `Snapshot ${label}`,
      email: `snapshot-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      password: "correct-horse-battery-staple",
    }),
  });
  assert.equal(res.status, 201, `Registration failed: ${await res.clone().text()}`);
  jar = mergeCookies(jar, res);
  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: jar } });
  assert.equal(me.status, 200);
  const { user } = await me.json() as { user: { uid: string } };

  const account = await api(jar, "/api/finance/accounts", "POST", {
    name: "Snapshot Bank",
    type: "CHECKING",
    balance: "0.0000",
    currency: "INR",
  });
  assert.equal(account.status, 201, `Account create failed: ${await account.clone().text()}`);
  const { id: accountId } = await account.json() as { id: string };
  return { jar, userId: user.uid, accountId };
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

describe("Backdated transaction edits", () => {
  test("reverses the journal and supersedes snapshots on or after the edited date", async () => {
    const { jar, userId, accountId } = await registerUser("backdated");

    const january = await api(jar, "/api/finance/snapshots/recompute", "POST", {
      snapshotDate: "2026-01-15",
      assetsTotal: "1000.0000",
      liabilitiesTotal: "200.0000",
      currency: "INR",
    });
    assert.equal(january.status, 201, `Snapshot create failed: ${await january.clone().text()}`);
    const march = await api(jar, "/api/finance/snapshots/recompute", "POST", {
      snapshotDate: "2026-03-01",
      assetsTotal: "2000.0000",
      liabilitiesTotal: "200.0000",
      currency: "INR",
    });
    assert.equal(march.status, 201);

    const created = await api(jar, "/api/finance/transactions", "POST", {
      amount: "500.0000",
      type: "income",
      merchant: "Bonus",
      category: "Salary",
      account: accountId,
      date: "2026-02-10",
    });
    assert.equal(created.status, 201, `Transaction create failed: ${await created.clone().text()}`);
    const transaction = await created.json() as { id: string };

    const edited = await api(jar, `/api/finance/transactions/${transaction.id}`, "PUT", {
      date: "2026-01-01",
    });
    assert.equal(edited.status, 200, `Backdated edit failed: ${await edited.clone().text()}`);
    const editedBody = await edited.json() as { date: string };
    assert.match(editedBody.date, /^2026-01-01/);

    const entries = await db().journalEntry.findMany({
      where: { userId },
      include: { lines: true },
      orderBy: { createdAt: "asc" },
    });
    const superseded = entries.filter((entry) => entry.sourceType === "TRANSACTION_SUPERSEDED");
    assert.equal(superseded.length, 1);
    const replacements = entries.filter((entry) => entry.sourceType === "TRANSACTION");
    assert.equal(replacements.length, 1);
    const reversals = entries.filter((entry) => entry.sourceType === "TRANSACTION_REVERSAL" && entry.reversalOf === superseded[0].id);
    assert.equal(reversals.length, 1);
    assert.equal(replacements[0].sourceId, transaction.id);
    assert.equal(replacements[0].entryDate.toISOString().slice(0, 10), "2026-01-01");
    assert.ok(replacements[0].lines.some((line) => line.side === "DEBIT" && line.accountCode.startsWith("ASSET:BANK:")));

    const stored = await db().netWorthSnapshot.findMany({
      where: { userId },
      orderBy: [{ snapshotDate: "asc" }, { version: "asc" }],
    });
    assert.equal(stored.length, 4);
    const current = stored.filter((row) => row.supersededById === null);
    assert.equal(current.length, 2);
    for (const row of current) {
      assert.equal(new Decimal(row.assetsTotal.toString()).sub(new Decimal(row.liabilitiesTotal.toString())).toFixed(4), row.totalNetWorth.toFixed(4));
    }
    const januaryCurrent = current.find((row) => row.snapshotDate.toISOString().slice(0, 10) === "2026-01-15");
    assert.ok(januaryCurrent);
    assert.equal(januaryCurrent.version, 2);
    assert.equal(januaryCurrent.assetsTotal.toFixed(4), "1500.0000");
    assert.equal(januaryCurrent.totalNetWorth.toFixed(4), "1300.0000");
    const marchCurrent = current.find((row) => row.snapshotDate.toISOString().slice(0, 10) === "2026-03-01");
    assert.ok(marchCurrent);
    assert.equal(marchCurrent.version, 2);
    assert.equal(marchCurrent.assetsTotal.toFixed(4), "2000.0000");
    const historical = stored.filter((row) => row.supersededById !== null);
    assert.equal(historical.length, 2);
    const historicalJanuary = historical.find((row) => row.snapshotDate.toISOString().slice(0, 10) === "2026-01-15");
    assert.equal(historicalJanuary?.assetsTotal.toFixed(4), "1000.0000");
    for (const row of historical) {
      assert.ok(current.some((replacement) => replacement.id === row.supersededById));
    }

    const read = await api(jar, "/api/finance/snapshots");
    assert.equal(read.status, 200);
    const series = await read.json() as Array<{ snapshotDate: string; totalNetWorth: string; version: number }>;
    assert.equal(series.length, 2);
    assert.deepEqual(series.map((row) => row.version), [2, 2]);
  });

  test("editing the amount without a date change does not create snapshot versions", async () => {
    const { jar, userId, accountId } = await registerUser("same-date");
    const snapshot = await api(jar, "/api/finance/snapshots/recompute", "POST", {
      snapshotDate: "2026-05-01",
      assetsTotal: "300.0000",
      liabilitiesTotal: "0.0000",
      currency: "INR",
    });
    assert.equal(snapshot.status, 201);
    const created = await api(jar, "/api/finance/transactions", "POST", {
      amount: "10.0000",
      type: "expense",
      merchant: "Lunch",
      category: "Food",
      account: accountId,
      date: "2026-05-02",
    });
    const transaction = await created.json() as { id: string };
    const edited = await api(jar, `/api/finance/transactions/${transaction.id}`, "PUT", {
      amount: "12.0000",
    });
    assert.equal(edited.status, 200);
    const snapshots = await db().netWorthSnapshot.findMany({ where: { userId } });
    assert.equal(snapshots.length, 1);
    assert.equal(snapshots[0].version, 1);
    assert.equal(snapshots[0].supersededById, null);
  });
});
