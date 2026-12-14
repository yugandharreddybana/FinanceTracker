import assert from "node:assert/strict";
import { describe, test, before, after } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../app.js";
import { db, disconnectDb } from "../lib/prisma.js";
import { createHitlProposal, editHitlAction, getAiModels } from "../services/hitl.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://postgres:admin@localhost:5432/finance";
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-access-secret-0123456789abcdef";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret-0123456789abcdef";
process.env.CSRF_SECRET = process.env.CSRF_SECRET || "test-csrf-secret-0123456789abcdef";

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

async function registerUser(label: string): Promise<string> {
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
      name: `HITL ${label}`,
      email: `hitl-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      password: "correct-horse-battery-staple",
    }),
  });
  assert.equal(res.status, 201, `Registration failed: ${await res.clone().text()}`);
  jar = mergeCookies(jar, res);
  assert.ok(jar.includes("auth_token="), "auth token cookie should be set");
  return jar;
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

async function currentUserId(jar: string): Promise<string> {
  const res = await api(jar, "/api/auth/me");
  assert.equal(res.status, 200);
  const body = await res.json() as { user: { uid: string } };
  return body.user.uid;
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

describe("HITL queue", () => {
  test("Tier 0 is not queued", async () => {
    const jar = await registerUser("tier0");
    const res = await api(jar, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 0,
      title: "tier zero",
      proposalJson: {},
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "Tier 0 is not queued");
  });

  test("money fields require decimal strings and proposals are bounded", async () => {
    const jar = await registerUser("money");
    const invalid = await api(jar, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "invalid money",
      proposalJson: { amount: "1.2.3" },
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json() as { error: string }).error, "Proposal money field is not a decimal string");

    const valid = await api(jar, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "valid money",
      proposalJson: { amount: "10.5000" },
    });
    assert.equal(valid.status, 201);

    const oversized = await api(jar, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "oversized",
      proposalJson: { note: "x".repeat(33 * 1024) },
    });
    assert.equal(oversized.status, 400);
    assert.equal((await oversized.json() as { error: string }).error, "Proposal is too large");
  });

  test("list returns actions and detail includes PROPOSED audit", async () => {
    const jar = await registerUser("list");
    const created = await api(jar, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "list proposal",
      proposalJson: { note: "list me" },
      citedCalcIds: ["calc_list"],
    });
    assert.equal(created.status, 201);
    const { id } = await created.json() as { id: string };

    const list = await api(jar, "/api/finance/hitl?status=PENDING");
    assert.equal(list.status, 200);
    const listBody = await list.json() as { actions: Array<{ id: string }>; entries: Array<{ id: string }> };
    assert.ok(listBody.actions.some((action) => action.id === id));
    assert.ok(listBody.entries.some((action) => action.id === id));

    const detail = await api(jar, `/api/finance/hitl/${id}`);
    assert.equal(detail.status, 200);
    const detailBody = await detail.json() as { audit: Array<{ event: string }>; citedCalcIds: string[] };
    assert.equal(detailBody.audit[0]?.event, "PROPOSED");
    assert.deepEqual(detailBody.citedCalcIds, ["calc_list"]);
  });

  test("competing decisions cannot both succeed", async () => {
    const jar = await registerUser("race");
    const created = await api(jar, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "race proposal",
      proposalJson: { note: "race" },
    });
    const { id } = await created.json() as { id: string };

    const [first, second] = await Promise.all([
      api(jar, `/api/finance/hitl/${id}/approve`, "POST"),
      api(jar, `/api/finance/hitl/${id}/approve`, "POST"),
    ]);
    const statuses = [first.status, second.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);
    const loser = first.status === 409 ? first : second;
    assert.equal((await loser.json() as { error: string }).error, "Action is not pending");
  });

  test("actions are owner scoped", async () => {
    const jarA = await registerUser("owner-a");
    const jarB = await registerUser("owner-b");
    const created = await api(jarA, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "owner scoped",
      proposalJson: { note: "private" },
    });
    const { id } = await created.json() as { id: string };

    assert.equal((await api(jarB, `/api/finance/hitl/${id}`)).status, 404);
    assert.equal((await api(jarB, `/api/finance/hitl/${id}/approve`, "POST")).status, 404);
    assert.equal((await api(jarB, `/api/finance/hitl/${id}/edit`, "POST", { proposalJson: { note: "hijack" } })).status, 404);
    assert.equal((await api(jarB, `/api/finance/hitl/${id}/reject`, "POST", { reason: "hijack" })).status, 404);
  });

  test("single-leaf edits report exactly one changed path across 30 flat objects", async () => {
    const jar = await registerUser("diff");
    const userId = await currentUserId(jar);
    for (let index = 0; index < 30; index++) {
      const { id } = await createHitlProposal(userId, {
        checkpoint: "BUILD_EXECUTION",
        riskTier: 2,
        title: `diff-${index}`,
        proposalJson: { alpha: index, beta: "before", gamma: true },
      });
      const result = await editHitlAction(userId, id, {
        proposalJson: { alpha: index, beta: "after", gamma: true },
      });
      assert.deepEqual(Object.keys(result.diffJson), ["beta"]);
      assert.deepEqual(result.diffJson.beta, { value: { before: "before", after: "after" } });
    }
  });

  test("audit log is append-only at the database layer", async () => {
    const created = await createHitlProposal("audit-immutable-user", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "append only",
      proposalJson: { note: "immutable" },
    });
    const audit = await db().hitlAuditLog.findFirst({ where: { actionId: created.id } });
    assert.ok(audit);

    await db().$executeRawUnsafe(
      `UPDATE finance_app.hitl_audit_log SET event = 'TAMPERED' WHERE id = $1`,
      audit.id,
    );
    const afterUpdate = await db().hitlAuditLog.findUnique({ where: { id: audit.id } });
    assert.equal(afterUpdate?.event, "PROPOSED");

    await db().$executeRawUnsafe(
      `DELETE FROM finance_app.hitl_audit_log WHERE id = $1`,
      audit.id,
    );
    const afterDelete = await db().hitlAuditLog.findUnique({ where: { id: audit.id } });
    assert.ok(afterDelete);
  });

  test("six model registry roles are seeded", async () => {
    const models = await getAiModels();
    assert.deepEqual(
      models.map((model) => model.role).sort(),
      ["DEEP_REASONER", "DOC_PARSER", "EMBEDDER", "FAST_ROUTER", "RERANKER", "VISION_ANALYZER"],
    );
    const res = await api(await registerUser("models"), "/api/finance/ai/models");
    assert.equal(res.status, 200);
    const body = await res.json() as { models: Array<{ role: string }> };
    assert.equal(body.models.length, 6);
  });

  test("decisions write no journal or transaction rows", async () => {
    const jar = await registerUser("side-effects");
    const userId = await currentUserId(jar);
    const journalBefore = await db().journalEntry.count({ where: { userId } });
    const txBefore = await db().transaction.count({ where: { userId } });

    const created = await api(jar, "/api/finance/hitl", "POST", {
      checkpoint: "BUILD_EXECUTION",
      riskTier: 2,
      title: "no side effects",
      proposalJson: { note: "nothing applied" },
    });
    const { id } = await created.json() as { id: string };
    assert.equal((await api(jar, `/api/finance/hitl/${id}/approve`, "POST")).status, 200);

    assert.equal(await db().journalEntry.count({ where: { userId } }), journalBefore);
    assert.equal(await db().transaction.count({ where: { userId } }), txBefore);
  });
});
