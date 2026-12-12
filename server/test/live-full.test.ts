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
process.env.DEMO_PASSWORD = process.env.DEMO_PASSWORD || "DemoPass123!";

const { createApp } = await import("../app.ts");
const { db, disconnectDb } = await import("../lib/prisma.ts");
const { ensureDemoUser } = await import("../services/users.ts");

let server: Server;
let base = "";
let jar = "";
let csrf = "";
let userId = "";

function cookiesFrom(response: Response): string {
  const list = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return list.map((cookie) => cookie.split(";")[0]).join("; ");
}

function mergeCookies(current: string, response: Response): string {
  const map = new Map(current.split("; ").filter(Boolean).map((part) => {
    const index = part.indexOf("=");
    return [part.slice(0, index), part.slice(index + 1)] as const;
  }));
  for (const cookie of typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : []) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");
    map.set(pair.slice(0, index), pair.slice(index + 1));
  }
  return [...map.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

function csrfFrom(cookieJar: string): string {
  const match = cookieJar.split("; ").find((part) => part.startsWith("ft_csrf="));
  return match ? decodeURIComponent(match.slice("ft_csrf=".length)) : "";
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (jar) headers.set("cookie", jar);
  if (csrf && init.method && init.method !== "GET" && init.method !== "HEAD") {
    headers.set("x-csrf-token", csrf);
  }
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${base}${path}`, { ...init, headers });
  jar = mergeCookies(jar, response);
  csrf = csrfFrom(jar) || csrf;
  return response;
}

async function json<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T; text: string }> {
  const response = await api(path, init);
  const text = await response.text();
  let body = null as T;
  try {
    body = text ? JSON.parse(text) as T : (null as T);
  } catch {
    body = null as T;
  }
  return { status: response.status, body, text };
}

before(async () => {
  await ensureDemoUser();
  const app = createApp();
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  base = `http://127.0.0.1:${address.port}`;

  const csrfResponse = await api("/api/auth/csrf");
  assert.equal(csrfResponse.status, 200);
  csrf = csrfFrom(jar);

  const email = `live-${Date.now()}@example.com`;
  const registered = await json<{ uid?: string; user?: { uid: string } }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: "Live Tester", email, password: "correct-horse" }),
  });
  assert.equal(registered.status, 201, registered.text);
  const me = await json<{ user: { uid: string } }>("/api/auth/me");
  assert.equal(me.status, 200, me.text);
  userId = me.body.user.uid;
  await db().appUser.update({ where: { id: userId }, data: { planTier: "ENTERPRISE" } });
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await disconnectDb();
});

test("health + billing plans + subscription me", async () => {
  const health = await json<{ status: string; checks: { database: string } }>("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.status, "ok");
  assert.equal(health.body.checks.database, "ok");

  const plans = await json<{ tiers: unknown[] }>("/api/billing/plans");
  assert.equal(plans.status, 200);
  assert.ok(Array.isArray(plans.body.tiers));
  assert.ok(plans.body.tiers.length >= 3);

  const sub = await json<{ tier: string }>("/api/subscription/me");
  assert.equal(sub.status, 200, sub.text);
  assert.equal(sub.body.tier, "ENTERPRISE");
});

test("demo login seeds and authenticates", async () => {
  const demoCsrf = await fetch(`${base}/api/auth/csrf`);
  let demoJar = cookiesFrom(demoCsrf);
  const demo = await fetch(`${base}/api/auth/demo-login`, {
    method: "POST",
    headers: {
      cookie: demoJar,
      "x-csrf-token": csrfFrom(demoJar),
      "content-type": "application/json",
    },
    body: "{}",
  });
  assert.equal(demo.status, 200, await demo.clone().text());
  demoJar = mergeCookies(demoJar, demo);
  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: demoJar } });
  assert.equal(me.status, 200);
  const body = await me.json() as { user: { email: string } };
  assert.equal(body.user.email, "demo@yugifinance.com");
});

test("accounts / budgets / goals / income / investments / recurring / loans CRUD", async () => {
  const account = await json<{ id: string; balance: string }>("/api/finance/accounts", {
    method: "POST",
    body: JSON.stringify({ name: "Primary", type: "Current", balance: "1000.0000", currency: "INR", isPrimary: true, bank: "HDFC" }),
  });
  assert.equal(account.status, 201, account.text);
  assert.equal(account.body.balance, "1000.0000");

  const budget = await json<{ id: string; limit: string; spent: string }>("/api/finance/budgets", {
    method: "POST",
    body: JSON.stringify({ category: "Food", limit: "500.0000", currency: "INR", emoji: "🍲" }),
  });
  assert.equal(budget.status, 201, budget.text);
  assert.equal(budget.body.limit, "500.0000");
  assert.equal(budget.body.spent, "0.0000");

  const goal = await json<{ id: string; target: string }>("/api/finance/savings-goals", {
    method: "POST",
    body: JSON.stringify({ name: "Emergency", target: "10000.0000", currency: "INR" }),
  });
  assert.equal(goal.status, 201, goal.text);
  assert.equal(goal.body.target, "10000.0000");

  const income = await json<{ id: string; amount: string }>("/api/finance/income-sources", {
    method: "POST",
    body: JSON.stringify({ source: "Salary", amount: "75000.0000", frequency: "Monthly", currency: "INR" }),
  });
  assert.equal(income.status, 201, income.text);
  assert.equal(income.body.amount, "75000.0000");

  const investment = await json<{ id: string; quantity: string; averagePrice: string }>("/api/finance/investments", {
    method: "POST",
    body: JSON.stringify({
      symbol: "RELIANCE",
      name: "Reliance",
      quantity: "1.500000",
      averagePrice: "2500.0000",
      currency: "INR",
    }),
  });
  assert.equal(investment.status, 201, investment.text);
  assert.equal(investment.body.quantity, "1.500000");
  assert.equal(investment.body.averagePrice, "2500.0000");

  const recurring = await json<{ id: string; amount: string }>("/api/finance/recurring-payments", {
    method: "POST",
    body: JSON.stringify({ name: "Netflix", amount: "649.0000", date: 5, category: "Entertainment", currency: "INR" }),
  });
  assert.equal(recurring.status, 201, recurring.text);
  assert.equal(recurring.body.amount, "649.0000");

  const loan = await json<{ id: string; monthlyEMI: string; remainingAmount: string; payments: unknown[] }>("/api/finance/loans", {
    method: "POST",
    body: JSON.stringify({
      name: "Car",
      totalAmount: "120000.0000",
      interestRate: "10.000000",
      tenureYears: 1,
      startDate: "2026-01-01",
      currency: "INR",
    }),
  });
  assert.equal(loan.status, 201, loan.text);
  assert.match(loan.body.monthlyEMI, /^\d+\.\d{4}$/);
  assert.equal(loan.body.payments.length, 12);

  const today = new Date().toISOString().slice(0, 10);
  const tx = await json<{ id: string; amount: string }>("/api/finance/transactions", {
    method: "POST",
    headers: { "x-idempotency-key": `live-tx-${userId}` },
    body: JSON.stringify({
      merchant: "Grocer",
      amount: "12.3456",
      type: "expense",
      category: "Food",
      date: today,
      account: account.body.id,
      currency: "INR",
    }),
  });
  assert.equal(tx.status, 201, tx.text);
  assert.equal(tx.body.amount, "12.3456");

  const accounts = await json<Array<{ id: string; balance: string }>>("/api/finance/accounts");
  assert.equal(accounts.status, 200);
  assert.equal(accounts.body.find((row) => row.id === account.body.id)?.balance, "987.6544");

  const budgets = await json<Array<{ id: string; spent: string }>>("/api/finance/budgets");
  assert.equal(budgets.body.find((row) => row.id === budget.body.id)?.spent, "12.3456");

  const snapshot = await json<Record<string, unknown>>("/api/finance/dashboard/snapshot");
  assert.equal(snapshot.status, 200, snapshot.text);

  const family = await json<{ id: string }>("/api/finance/family", {
    method: "POST",
    body: JSON.stringify({ name: "Home", adminName: "Live Tester" }),
  });
  assert.equal(family.status, 201, family.text);

  const audit = await json<unknown[]>("/api/finance/audit-logs");
  assert.equal(audit.status, 200);
  assert.ok(Array.isArray(audit.body));

  const profile = await json<{ id: string }>(`/api/finance/user-profiles/${userId}`);
  assert.equal(profile.status, 200, profile.text);

  await json(`/api/finance/transactions/${tx.body.id}`, { method: "DELETE" });
  await json(`/api/finance/loans/${loan.body.id}`, { method: "DELETE" });
  await json(`/api/finance/recurring-payments/${recurring.body.id}`, { method: "DELETE" });
  await json(`/api/finance/investments/${investment.body.id}`, { method: "DELETE" });
  await json(`/api/finance/income-sources/${income.body.id}`, { method: "DELETE" });
  await json(`/api/finance/savings-goals/${goal.body.id}`, { method: "DELETE" });
  await json(`/api/finance/budgets/${budget.body.id}`, { method: "DELETE" });
  await json(`/api/finance/accounts/${account.body.id}`, { method: "DELETE" });
  await json(`/api/finance/family/${family.body.id}`, { method: "DELETE" });
});

test("free-tier feature lock returns 403 for investments", async () => {
  await db().appUser.update({ where: { id: userId }, data: { planTier: "FREE" } });
  const denied = await json<{ error: string }>("/api/finance/investments", {
    method: "POST",
    body: JSON.stringify({ symbol: "TCS", quantity: "1.000000", averagePrice: "1.0000", currency: "INR" }),
  });
  assert.equal(denied.status, 403);
  assert.match(denied.body.error, /Upgrade required/i);
  await db().appUser.update({ where: { id: userId }, data: { planTier: "ENTERPRISE" } });
});
