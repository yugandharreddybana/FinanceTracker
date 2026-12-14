import assert from "node:assert/strict";
import { describe, test, before, after } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../app.js";
import { db, disconnectDb } from "../lib/prisma.js";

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

async function registerUser(label: string): Promise<{ jar: string; accountId: string }> {
  const csrfRes = await fetch(`${base}/api/auth/csrf`);
  let jar = cookiesFrom(csrfRes);
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfFrom(jar), cookie: jar },
    body: JSON.stringify({
      name: `Match ${label}`,
      email: `match-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      password: "correct-horse-battery-staple",
    }),
  });
  assert.equal(res.status, 201, `Registration failed: ${await res.clone().text()}`);
  jar = mergeCookies(jar, res);
  const account = await api(jar, "/api/finance/accounts", "POST", {
    name: "Match Bank",
    type: "CHECKING",
    balance: "0.0000",
    currency: "INR",
  });
  assert.equal(account.status, 201);
  const body = await account.json() as { id: string };
  return { jar, accountId: body.id };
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

describe("Subscription charge matching", () => {
  test("a recorded charge matches a ledger transaction in the same month", async () => {
    const { jar, accountId } = await registerUser("matched");
    const subscription = await api(jar, "/api/finance/subscriptions", "POST", {
      name: "StreamCo",
      merchant: "StreamCo",
      amount: "499.0000",
      currency: "INR",
      cadence: "MONTHLY",
      nextBillingDate: "2026-05-01",
    });
    assert.equal(subscription.status, 201);
    const { id: subscriptionId } = await subscription.json() as { id: string };

    const transaction = await api(jar, "/api/finance/transactions", "POST", {
      amount: "499.0000",
      type: "expense",
      merchant: "StreamCo",
      category: "Entertainment",
      account: accountId,
      date: "2026-05-10",
    });
    assert.equal(transaction.status, 201);

    const charge = await api(jar, `/api/finance/subscriptions/${subscriptionId}/charges`, "POST", {
      merchant: "streamco",
      amount: "499.0000",
      currency: "INR",
      chargeDate: "2026-05-12",
    });
    assert.equal(charge.status, 201);
    const chargeBody = await charge.json() as { id: string; matchStatus: string };
    assert.equal(chargeBody.matchStatus, "UNMATCHED");

    const match = await api(jar, "/api/finance/subscriptions/match-charges", "POST");
    assert.equal(match.status, 200);
    const matchBody = await match.json() as { checked: number; matched: number; unmatched: number };
    assert.equal(matchBody.checked, 1);
    assert.equal(matchBody.matched, 1);
    assert.equal(matchBody.unmatched, 0);

    const stored = await db().subscriptionCharge.findUnique({ where: { id: chargeBody.id } });
    assert.equal(stored?.matchStatus, "MATCHED");
    assert.ok(stored?.journalEntryId);
  });

  test("a charge in another month stays UNMATCHED", async () => {
    const { jar, accountId } = await registerUser("unmatched");
    const subscription = await api(jar, "/api/finance/subscriptions", "POST", {
      name: "UnmatchedCo",
      merchant: "UnmatchedCo",
      amount: "299.0000",
      currency: "INR",
      cadence: "MONTHLY",
      nextBillingDate: "2026-06-01",
    });
    const { id: subscriptionId } = await subscription.json() as { id: string };
    await api(jar, "/api/finance/transactions", "POST", {
      amount: "299.0000",
      type: "expense",
      merchant: "UnmatchedCo",
      category: "Entertainment",
      account: accountId,
      date: "2026-06-10",
    });
    const charge = await api(jar, `/api/finance/subscriptions/${subscriptionId}/charges`, "POST", {
      merchant: "UnmatchedCo",
      amount: "299.0000",
      currency: "INR",
      chargeDate: "2026-07-10",
    });
    const chargeBody = await charge.json() as { id: string };

    const match = await api(jar, "/api/finance/subscriptions/match-charges", "POST");
    assert.equal(match.status, 200);
    const matchBody = await match.json() as { checked: number; matched: number; unmatched: number };
    assert.equal(matchBody.checked, 1);
    assert.equal(matchBody.matched, 0);
    assert.equal(matchBody.unmatched, 1);
    const stored = await db().subscriptionCharge.findUnique({ where: { id: chargeBody.id } });
    assert.equal(stored?.matchStatus, "UNMATCHED");
  });
});
