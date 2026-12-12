import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://finance:finance@127.0.0.1:5432/financetracker";
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-access-secret-0123456789abcdef";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret-0123456789abcdef";
process.env.CSRF_SECRET = process.env.CSRF_SECRET || "test-csrf-secret-0123456789abcdef";
process.env.KEY_ENCRYPTION_SECRET = process.env.KEY_ENCRYPTION_SECRET || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const { createApp } = await import("../app.ts");
const { db, disconnectDb } = await import("../lib/prisma.ts");

let server: Server;
let base = "";

function cookiesFrom(response: Response): string {
  const list = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return list.map((cookie) => cookie.split(";")[0]).join("; ");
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

test("health reports the database", async () => {
  const response = await fetch(`${base}/api/health`);
  const body = await response.json() as { status: string; checks: { database: string } };
  assert.equal(response.status, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.checks.database, "ok");
});

test("auth, csrf, refresh rotation, and numeric money round-trip", async () => {
  const csrfResponse = await fetch(`${base}/api/auth/csrf`);
  let jar = cookiesFrom(csrfResponse);
  const denied = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: jar },
    body: JSON.stringify({ name: "Ada", email: "ada@example.com", password: "correct-horse" }),
  });
  assert.equal(denied.status, 403);
  const deniedBody = await denied.json() as { error: string };
  assert.equal(deniedBody.error, "CSRF token missing or invalid");

  const email = `ada-${Date.now()}@example.com`;
  const registered = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: jar,
      "x-csrf-token": csrfFrom(jar),
    },
    body: JSON.stringify({ name: "Ada Lovelace", email, password: "correct-horse" }),
  });
  assert.equal(registered.status, 201);
  jar = mergeCookies(jar, registered);

  const missingCsrf = await fetch(`${base}/api/finance/accounts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: jar },
    body: JSON.stringify({ name: "Cash", type: "Current", balance: "100.0000", currency: "INR", isPrimary: true }),
  });
  assert.equal(missingCsrf.status, 403);

  const accountResponse = await fetch(`${base}/api/finance/accounts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: jar,
      "x-csrf-token": csrfFrom(jar),
    },
    body: JSON.stringify({ name: "Cash", type: "Current", balance: "100.0000", currency: "INR", isPrimary: true, bank: "Test" }),
  });
  assert.equal(accountResponse.status, 201, await accountResponse.clone().text());
  const account = await accountResponse.json() as { id: string; balance: string };
  assert.equal(account.balance, "100.0000");

  const today = new Date().toISOString().slice(0, 10);
  const txResponse = await fetch(`${base}/api/finance/transactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: jar,
      "x-csrf-token": csrfFrom(jar),
      "x-idempotency-key": `idem-${email}`,
    },
    body: JSON.stringify({
      merchant: "Cafe",
      amount: "0.1000",
      type: "expense",
      category: "Food",
      date: today,
      account: account.id,
      currency: "INR",
    }),
  });
  assert.equal(txResponse.status, 201, await txResponse.clone().text());
  const created = await txResponse.json() as { id: string; amount: string };
  assert.equal(created.amount, "0.1000");

  const replay = await fetch(`${base}/api/finance/transactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: jar,
      "x-csrf-token": csrfFrom(jar),
      "x-idempotency-key": `idem-${email}`,
    },
    body: JSON.stringify({
      merchant: "Cafe",
      amount: "0.1000",
      type: "expense",
      category: "Food",
      date: today,
      account: account.id,
    }),
  });
  const replayed = await replay.json() as { id: string };
  assert.equal(replayed.id, created.id);

  const accounts = await fetch(`${base}/api/finance/accounts`, { headers: { cookie: jar } });
  const listed = await accounts.json() as Array<{ id: string; balance: string }>;
  assert.equal(listed.find((row) => row.id === account.id)?.balance, "99.9000");

  const stored = await db().bankAccount.findUnique({ where: { id: account.id } });
  assert.equal(stored?.balance?.toFixed(4), "99.9000");
  const storedTx = await db().transaction.findUnique({ where: { id: created.id } });
  assert.equal(storedTx?.amount?.toFixed(4), "0.1000");

  const oldRefresh = jar;
  const refreshed = await fetch(`${base}/api/auth/refresh`, {
    method: "POST",
    headers: { cookie: jar, "x-csrf-token": csrfFrom(jar) },
  });
  assert.equal(refreshed.status, 200, await refreshed.clone().text());
  jar = mergeCookies(jar, refreshed);
  const stale = await fetch(`${base}/api/auth/refresh`, {
    method: "POST",
    headers: { cookie: oldRefresh, "x-csrf-token": csrfFrom(oldRefresh) },
  });
  assert.equal(stale.status, 401);

  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: jar } });
  assert.equal(me.status, 200);
});
