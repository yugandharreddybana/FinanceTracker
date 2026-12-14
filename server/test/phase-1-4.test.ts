import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { normalizeCurrencyCode, normalizeProcessInputItems } from "../lib/smartAddNormalize.js";
import { sendMail } from "../services/mail.js";

test("normalizeCurrencyCode handles 20 generated currency codes", () => {
  const codes = [
    "USD", "EUR", "INR", "GBP", "JPY", "AUD", "CAD", "CHF", "CNY", "SGD",
    "HKD", "NZD", "SEK", "NOK", "DKK", "ZAR", "BRL", "MXN", "KRW", "AED",
  ];
  for (const code of codes) {
    assert.equal(normalizeCurrencyCode(code), code);
    assert.equal(normalizeCurrencyCode(code.toLowerCase()), code);
  }
});

test("Smart Add normalizes proposed amounts to scale-4 strings", () => {
  const result = normalizeProcessInputItems(
    "Spent 450.50 on Blue Tokai",
    [
      {
        intent: "transaction",
        merchant: "Blue Tokai",
        amount: 450.5,
        type: "EXPENSE",
        category: "Food",
        currency: "inr",
      },
    ],
    { accounts: [], budgets: [], goals: [] },
  );
  assert.equal(result.length, 1);
  const item = result[0] as unknown as { amount?: string; data?: { amount?: string; currency?: string }; currency?: string };
  assert.equal(item.data?.amount ?? item.amount, "450.5000");
  assert.equal(item.data?.currency ?? item.currency, "INR");
});

test("SSE provider chunk fixture parses delta content", () => {
  const chunk = 'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n';
  const line = chunk.split("\n").find((l) => l.startsWith("data: "));
  assert.ok(line);
  const parsed = JSON.parse(line.slice(6));
  assert.equal(parsed.choices[0].delta.content, "ok");
});

test("sendMail returns false when SENDGRID_API_KEY or EMAIL_FROM is missing", async () => {
  const prevKey = process.env.SENDGRID_API_KEY;
  const prevFrom = process.env.EMAIL_FROM;
  delete process.env.SENDGRID_API_KEY;
  delete process.env.EMAIL_FROM;
  try {
    const sent = await sendMail("user@example.com", "Test", "Hello");
    assert.equal(sent, false);
  } finally {
    if (prevKey !== undefined) process.env.SENDGRID_API_KEY = prevKey;
    if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
  }
});

test("sendMail posts to SendGrid when configured (mocked fetch)", async () => {
  const prevKey = process.env.SENDGRID_API_KEY;
  const prevFrom = process.env.EMAIL_FROM;
  const prevFetch = globalThis.fetch;
  process.env.SENDGRID_API_KEY = "SG.test-key";
  process.env.EMAIL_FROM = "noreply@yugifinance.com";
  let calledUrl = "";
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calledUrl = String(input);
    return new Response(null, { status: 202 });
  }) as typeof fetch;
  try {
    const sent = await sendMail("user@example.com", "Reset", "Link");
    assert.equal(sent, true);
    assert.equal(calledUrl, "https://api.sendgrid.com/v3/mail/send");
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey !== undefined) process.env.SENDGRID_API_KEY = prevKey;
    else delete process.env.SENDGRID_API_KEY;
    if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
    else delete process.env.EMAIL_FROM;
  }
});

test("sendMail reports transport failures without throwing", async () => {
  const prevKey = process.env.SENDGRID_API_KEY;
  const prevFrom = process.env.EMAIL_FROM;
  const prevFetch = globalThis.fetch;
  process.env.SENDGRID_API_KEY = "SG.test-key";
  process.env.EMAIL_FROM = "noreply@yugifinance.com";
  globalThis.fetch = (async () => { throw new Error("network unavailable"); }) as typeof fetch;
  try {
    assert.equal(await sendMail("user@example.com", "Verify", "Link"), false);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey !== undefined) process.env.SENDGRID_API_KEY = prevKey;
    else delete process.env.SENDGRID_API_KEY;
    if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
    else delete process.env.EMAIL_FROM;
  }
});

test("Stripe webhook signature verification rejects tampered payload", async () => {
  const { default: Stripe } = await import("stripe");
  const stripe = new Stripe("sk_test_dummy");
  const secret = "whsec_test_secret";
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const event = stripe.webhooks.constructEvent(payload, header, secret);
  assert.equal(event.id, "evt_1");

  assert.throws(() => {
    stripe.webhooks.constructEvent(payload + " ", header, secret);
  });
});

test("Development RELIANCE quote fixture and production 503 check", async () => {
  const express = (await import("express")).default;
  const cookieParser = (await import("cookie-parser")).default;
  const { investmentRouter } = await import("../routes/investment.js");
  const { createAccessToken } = await import("../lib/jwt.js");
  const { db, disconnectDb } = await import("../lib/prisma.js");
  const userId = crypto.randomUUID();
  await db().appUser.create({
    data: {
      id: userId,
      email: `quote-${userId}@example.com`,
      displayName: "Quote Test",
      emailVerified: true,
      tokenVersion: 0,
    },
  });
  const app = express();
  app.use(cookieParser());
  app.use("/api/investment", investmentRouter);
  app.use((err: { status?: number; message?: string }, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err.status ?? 500).json({ error: err.message ?? "Server Error" });
  });
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const token = createAccessToken({
    uid: userId,
    email: "test@example.com",
    name: "Test",
    tokenVersion: 0,
  });

  const prevEnv = process.env.NODE_ENV;
  const prevKey = process.env.ALPHA_VANTAGE_API_KEY;
  delete process.env.ALPHA_VANTAGE_API_KEY;

  try {
    process.env.NODE_ENV = "development";
    const devRes = await fetch(`http://127.0.0.1:${port}/api/investment/stock/RELIANCE`, {
      headers: { Cookie: `auth_token=${token}` },
    });
    assert.equal(devRes.status, 200);
    const devBody = (await devRes.json()) as { symbol: string; price: string; source: string };
    assert.equal(devBody.symbol, "RELIANCE");
    assert.match(devBody.price, /^\d+\.\d{4}$/);
    assert.equal(devBody.source, "catalog");

    process.env.NODE_ENV = "production";
    const prodRes = await fetch(`http://127.0.0.1:${port}/api/investment/stock/RELIANCE`, {
      headers: { Cookie: `auth_token=${token}` },
    });
    assert.equal(prodRes.status, 503);
    const prodBody = (await prodRes.json()) as { error: string };
    assert.equal(prodBody.error, "Market data is not configured");
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevKey !== undefined) process.env.ALPHA_VANTAGE_API_KEY = prevKey;
    server.close();
    server.closeAllConnections?.();
    await db().appUser.deleteMany({ where: { id: userId } });
    await disconnectDb();
  }
});
