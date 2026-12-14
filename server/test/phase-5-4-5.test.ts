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

async function registerUser(label: string): Promise<{ jar: string; userId: string }> {
  const csrfRes = await fetch(`${base}/api/auth/csrf`);
  let jar = cookiesFrom(csrfRes);
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfFrom(jar), cookie: jar },
    body: JSON.stringify({
      name: `Phase five ${label}`,
      email: `phasefive-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      password: "correct-horse-battery-staple",
    }),
  });
  assert.equal(res.status, 201, `Registration failed: ${await res.clone().text()}`);
  jar = mergeCookies(jar, res);
  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: jar } });
  assert.equal(me.status, 200);
  const body = await me.json() as { user: { uid: string } };
  return { jar, userId: body.user.uid };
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

describe("Phase 5.4 pledge and settlement sell block", () => {
  test("pledged quantity cannot be sold until it is released", async () => {
    const { jar } = await registerUser("pledge");
    const lot = await api(jar, "/api/investment/lots", "POST", {
      symbol: "SELLBLOCK",
      acquiredAt: "2024-01-01",
      quantity: "100.000000",
      costPerUnit: "10.0000",
    });
    assert.equal(lot.status, 201);

    const pledge = await api(jar, "/api/investment/pledges", "POST", {
      symbol: "SELLBLOCK",
      quantity: "20.000000",
      lender: "Lender",
    });
    assert.equal(pledge.status, 201);

    const blocked = await api(jar, "/api/investment/lots/dispose", "POST", {
      symbol: "SELLBLOCK",
      quantity: "81.000000",
      sellPricePerUnit: "12.0000",
      disposedAt: "2026-01-01",
    });
    assert.equal(blocked.status, 400);
    const blockedBody = await blocked.json() as { error: string };
    assert.match(blockedBody.error, /pledged\/pending excluded/);

    const allowed = await api(jar, "/api/investment/lots/dispose", "POST", {
      symbol: "SELLBLOCK",
      quantity: "80.000000",
      sellPricePerUnit: "12.0000",
      disposedAt: "2026-01-01",
    });
    assert.equal(allowed.status, 201);
  });

  test("pending settlement quantity cannot be sold until it settles", async () => {
    const { jar } = await registerUser("settlement");
    await api(jar, "/api/investment/lots", "POST", {
      symbol: "PENDINGSETTLE",
      acquiredAt: "2024-01-01",
      quantity: "100.000000",
      costPerUnit: "10.0000",
    });
    const instruction = await api(jar, "/api/investment/settlements", "POST", {
      symbol: "PENDINGSETTLE",
      quantity: "20.000000",
      tradeDate: "2026-01-01",
    });
    assert.equal(instruction.status, 201);
    const instructionBody = await instruction.json() as { id: string; status: string };
    assert.equal(instructionBody.status, "PENDING_SETTLEMENT");

    const blocked = await api(jar, "/api/investment/lots/dispose", "POST", {
      symbol: "PENDINGSETTLE",
      quantity: "81.000000",
      sellPricePerUnit: "12.0000",
      disposedAt: "2026-01-02",
    });
    assert.equal(blocked.status, 400);

    const settled = await api(jar, `/api/investment/settlements/${instructionBody.id}/settle`, "POST");
    assert.equal(settled.status, 200);
    const allowed = await api(jar, "/api/investment/lots/dispose", "POST", {
      symbol: "PENDINGSETTLE",
      quantity: "81.000000",
      sellPricePerUnit: "12.0000",
      disposedAt: "2026-01-02",
    });
    assert.equal(allowed.status, 201);
  });
});

describe("Phase 5.5 analytics provenance", () => {
  test("XIRR, overlap, and SIP step-up persist calculation runs", async () => {
    const { jar, userId } = await registerUser("analytics");
    const xirr = await api(jar, "/api/investment/analytics/xirr", "POST", {
      cashflows: [
        { date: "2025-01-01", amount: -10000 },
        { date: "2026-01-01", amount: 11000 },
      ],
    });
    assert.equal(xirr.status, 200);
    const xirrBody = await xirr.json() as { xirrPct: string; calculationRunId: string };
    assert.equal(xirrBody.xirrPct, "10.0000");

    const overlap = await api(jar, "/api/investment/analytics/overlap", "POST", {
      holdingsA: ["RELIANCE", "TCS", "INFY"],
      holdingsB: ["TCS", "INFY", "WIPRO"],
    });
    assert.equal(overlap.status, 200);
    const overlapBody = await overlap.json() as { overlapPct: string; calculationRunId: string };
    assert.equal(overlapBody.overlapPct, "50.0000");

    const sip = await api(jar, "/api/investment/analytics/sip-stepup", "POST", {
      monthlySip: "10000.0000",
      annualStepUpPct: "10",
      annualReturnPct: "12",
      years: 1,
    });
    assert.equal(sip.status, 200);
    const sipBody = await sip.json() as { projectedCorpus: string; calculationRunId: string };
    assert.equal(sipBody.projectedCorpus, "128093.2804");

    for (const [id, domain] of [
      [xirrBody.calculationRunId, "xirr"],
      [overlapBody.calculationRunId, "mf_overlap"],
      [sipBody.calculationRunId, "sip_stepup"],
    ]) {
      const run = await db().calculationRun.findUnique({ where: { id } });
      assert.ok(run, `calculation run ${domain} should exist`);
      assert.equal(run.domain, domain);
      const result = run.resultJson as Record<string, unknown>;
      assert.equal(result.userId, userId);
      assert.equal(result.formulaVersion, run.formulaVersion);
    }
  });
});
