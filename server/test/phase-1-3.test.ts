import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, test, before, after } from "node:test";
import { createApp } from "../app.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { db, disconnectDb } from "../lib/prisma.js";
import {
  vaultSeal,
  vaultUnseal,
  vaultDelete,
  vaultList,
} from "../services/vault.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://postgres:admin@localhost:5432/postgres";
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-access-secret-0123456789abcdef";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret-0123456789abcdef";
process.env.CSRF_SECRET = process.env.CSRF_SECRET || "test-csrf-secret-0123456789abcdef";
process.env.KEY_ENCRYPTION_SECRET = process.env.KEY_ENCRYPTION_SECRET || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

// ---------------------------------------------------------------------------
// Vault unit tests
// ---------------------------------------------------------------------------

describe("Vault seal/unseal", () => {
  test("round-trip seal and unseal", async () => {
    const result = await vaultSeal("user-1", "test-purpose", "secret-value-123");
    assert.ok(result.id);
    const decrypted = await vaultUnseal("user-1", result.id);
    assert.equal(decrypted, "secret-value-123");
  });

  test("50 plaintext round trips", async () => {
    for (let i = 0; i < 50; i++) {
      const plaintext = `plaintext-${i}-${crypto.randomBytes(16).toString("hex")}`;
      const { id } = await vaultSeal("user-1", "purpose-a", plaintext);
      const decrypted = await vaultUnseal("user-1", id);
      assert.equal(decrypted, plaintext);
    }
  });

  test("different nonces for two seals of same input", async () => {
    const result1 = await vaultSeal("user-1", "purpose-a", "same-input");
    const result2 = await vaultSeal("user-1", "purpose-a", "same-input");
    assert.notEqual(result1.id, result2.id);
    const row1 = await db().secretVault.findUnique({ where: { id: result1.id } });
    const row2 = await db().secretVault.findUnique({ where: { id: result2.id } });
    assert.notEqual(row1.nonce, row2.nonce);
  });

  test("one-byte tamper rejection", async () => {
    const { id } = await vaultSeal("user-1", "purpose-a", "tamper-me");
    const row = await db().secretVault.findUnique({ where: { id } });
    assert.ok(row);
    const parts = row.ciphertext.split(".");
    assert.equal(parts.length, 3);
    const ciphertext = Buffer.from(parts[2], "base64url");
    ciphertext[0] ^= 0x01;
    parts[2] = ciphertext.toString("base64url");
    await db().secretVault.update({
      where: { id },
      data: { ciphertext: parts.join(".") },
    });
    await assert.rejects(() => vaultUnseal("user-1", id), /Vault decrypt failed/);
  });

  test("wrong-context decrypt rejected", async () => {
    const { id } = await vaultSeal("user-1", "purpose-a", "secret-value");
    await assert.rejects(() => vaultUnseal("user-2", id), /Vault entry not found/);
  });

  test("vault list and delete", async () => {
    const uid = `user-list-${Date.now()}`;
    const r1 = await vaultSeal(uid, "purpose-a", "value-1");
    const r2 = await vaultSeal(uid, "purpose-b", "value-2");
    const list = await vaultList(uid);
    assert.ok(list.find((e) => e.id === r1.id));
    assert.ok(list.find((e) => e.id === r2.id));
    assert.equal(list.length, 2);

    await vaultDelete(uid, r1.id);
    const list2 = await vaultList(uid);
    assert.equal(list2.length, 1);
    assert.equal(list2[0].id, r2.id);

    await assert.rejects(() => vaultDelete(uid, r1.id), /Vault entry not found/);
    await assert.rejects(() => vaultDelete("user-2", r2.id), /Vault entry not found/);
  });

  test("vault unavailable without key", async () => {
    const orig = process.env.KEY_ENCRYPTION_SECRET;
    delete process.env.KEY_ENCRYPTION_SECRET;
    await assert.rejects(() => vaultSeal("user-1", "purpose-a", "value"), /Vault is not configured/);
    process.env.KEY_ENCRYPTION_SECRET = orig;
  });
});

// ---------------------------------------------------------------------------
// Auth integration tests
// ---------------------------------------------------------------------------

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

function getCsrfCookie(baseUrl: string): Promise<string> {
  return fetch(`${baseUrl}/api/auth/csrf`).then(r => cookiesFrom(r));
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

describe("Auth CSRF", () => {
  test("missing CSRF header on mutation is rejected", async () => {
    const csrfRes = await fetch(`${base}/api/auth/csrf`);
    const jar = cookiesFrom(csrfRes);
    const res = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: jar },
      body: JSON.stringify({ name: "Test", email: `csrf-${Date.now()}@example.com`, password: "correct-horse-battery-staple" }),
    });
    assert.equal(res.status, 403);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "CSRF token missing or invalid");
  });

  test("matching CSRF header allows registration", async () => {
    const csrfRes = await fetch(`${base}/api/auth/csrf`);
    let jar = cookiesFrom(csrfRes);
    const csrfToken = csrfFrom(jar);
    assert.ok(csrfToken, "CSRF token should be present");

    const email = `csrf-ok-${Date.now()}@example.com`;
    const res = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        cookie: jar,
      },
      body: JSON.stringify({ name: "CSRF Test", email, password: "correct-horse-battery-staple" }),
    });
    assert.equal(res.status, 201, `Registration failed: ${await res.text()}`);
    jar = mergeCookies(jar, res);
    assert.ok(jar.includes("auth_token="), "auth_token cookie should be set");
    assert.ok(jar.includes("refresh_token="), "refresh_token cookie should be set");
  });

  test("forged CSRF token is rejected", async () => {
    const csrfRes = await fetch(`${base}/api/auth/csrf`);
    const jar = cookiesFrom(csrfRes);
    const res = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": "forged.token.value",
        cookie: jar,
      },
      body: JSON.stringify({ name: "Test", email: `forged-${Date.now()}@example.com`, password: "correct-horse-battery-staple" }),
    });
    assert.equal(res.status, 403);
  });
});

describe("Auth refresh rotation", () => {
  let jar = "";

  before(async () => {
    const email = `refresh-${Date.now()}@example.com`;
    const csrfRes = await fetch(`${base}/api/auth/csrf`);
    jar = cookiesFrom(csrfRes);
    const csrfToken = csrfFrom(jar);
    const res = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        cookie: jar,
      },
      body: JSON.stringify({ name: "Refresh Test", email, password: "correct-horse-battery-staple" }),
    });
    assert.equal(res.status, 201);
    jar = mergeCookies(jar, res);
    assert.ok(jar.includes("refresh_token="), "Refresh token cookie should be set after registration");
  });

  test("refresh rotation returns new tokens", async () => {
    const csrfRes = await fetch(`${base}/api/auth/csrf`);
    const csrfJar = cookiesFrom(csrfRes);
    const csrfToken = csrfFrom(csrfJar);
    const combinedJar = mergeCookies(jar, csrfRes);

    const res = await fetch(`${base}/api/auth/refresh`, {
      method: "POST",
      headers: {
        "Cookie": combinedJar,
        "X-CSRF-Token": csrfToken,
      },
    });
    assert.equal(res.status, 200, `Refresh failed: ${await res.text()}`);
    const jar2 = mergeCookies(combinedJar, res);
    assert.ok(jar2.includes("auth_token="), "New auth_token cookie should be set");
    assert.ok(jar2.includes("refresh_token="), "New refresh_token cookie should be set");
    jar = jar2;
  });

  test("old-token replay is rejected after rotation", async () => {
    const fakeJar = jar.replace(/refresh_token=[^;]*/, "refresh_token=fake.token.value");
    const res = await fetch(`${base}/api/auth/refresh`, {
      method: "POST",
      headers: { cookie: fakeJar, "X-CSRF-Token": csrfFrom(jar) },
    });
    assert.equal(res.status, 401);
  });

  test("concurrent refresh requests", async () => {
    const email2 = `refresh-concurrent-${Date.now()}@example.com`;
    const csrfRes = await fetch(`${base}/api/auth/csrf`);
    let jar2 = cookiesFrom(csrfRes);
    const csrfToken = csrfFrom(jar2);
    const regRes = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        cookie: jar2,
      },
      body: JSON.stringify({ name: "Concurrent", email: email2, password: "correct-horse-battery-staple" }),
    });
    assert.equal(regRes.status, 201);
    jar2 = mergeCookies(jar2, regRes);

    const csrfRes2 = await fetch(`${base}/api/auth/csrf`);
    const jar2b = mergeCookies(jar2, csrfRes2);
    const csrfToken2 = csrfFrom(jar2b);

    const results = await Promise.all([
      fetch(`${base}/api/auth/refresh`, {
        method: "POST",
        headers: { cookie: jar2b, "X-CSRF-Token": csrfToken2 },
      }),
      fetch(`${base}/api/auth/refresh`, {
        method: "POST",
        headers: { cookie: jar2b, "X-CSRF-Token": csrfToken2 },
      }),
    ]);

    const statuses = results.map((r) => r.status);
    assert.ok(statuses.includes(200), "One refresh should succeed");
    assert.ok(statuses.includes(401), "One refresh should fail due to replay");
  });

  test("logout revokes refresh session", async () => {
    const csrfRes = await fetch(`${base}/api/auth/csrf`);
    const authedJar = mergeCookies(jar, csrfRes);
    const csrfToken = csrfFrom(authedJar);
    const res = await fetch(`${base}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: { cookie: authedJar, "X-CSRF-Token": csrfToken },
    });
    assert.equal(res.status, 200);

    const res2 = await fetch(`${base}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { cookie: authedJar, "X-CSRF-Token": csrfToken },
    });
    assert.equal(res2.status, 401);
  });
});

describe("Auth owner isolation", () => {
  test("user cannot access another user's vault", async () => {
    const emailA = `vault-a-${Date.now()}@example.com`;
    const csrfResA = await fetch(`${base}/api/auth/csrf`);
    let jarA = cookiesFrom(csrfResA);
    const csrfTokenA = csrfFrom(jarA);
    const regResA = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfTokenA,
        cookie: jarA,
      },
      body: JSON.stringify({ name: "User A", email: emailA, password: "correct-horse-battery-staple" }),
    });
    assert.equal(regResA.status, 201);
    jarA = mergeCookies(jarA, regResA);

    const csrfResA2 = await fetch(`${base}/api/auth/csrf`);
    jarA = mergeCookies(jarA, csrfResA2);
    const csrfTokenA2 = csrfFrom(jarA);

    const sealRes = await fetch(`${base}/api/vault/secrets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfTokenA2,
        cookie: jarA,
      },
      body: JSON.stringify({ purpose: "test", plaintext: "user-a-secret" }),
    });
    assert.equal(sealRes.status, 201);
    const { id: idA } = await sealRes.json() as { id: string };

    const emailB = `vault-b-${Date.now()}@example.com`;
    const csrfResB = await fetch(`${base}/api/auth/csrf`);
    let jarB = cookiesFrom(csrfResB);
    const csrfTokenB = csrfFrom(jarB);
    const regResB = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfTokenB,
        cookie: jarB,
      },
      body: JSON.stringify({ name: "User B", email: emailB, password: "correct-horse-battery-staple" }),
    });
    assert.equal(regResB.status, 201);
    jarB = mergeCookies(jarB, regResB);

    const csrfResB2 = await fetch(`${base}/api/auth/csrf`);
    jarB = mergeCookies(jarB, csrfResB2);
    const csrfTokenB2 = csrfFrom(jarB);

    const getRes = await fetch(`${base}/api/vault/secrets/${idA}`, {
      method: "GET",
      credentials: "include",
      headers: { cookie: jarB },
    });
    assert.equal(getRes.status, 404);

    const delRes = await fetch(`${base}/api/vault/secrets/${idA}`, {
      method: "DELETE",
      credentials: "include",
      headers: { cookie: jarB, "X-CSRF-Token": csrfTokenB2 },
    });
    assert.equal(delRes.status, 404);
  });

  test("vault owner can list own secrets only", async () => {
    const emailC = `vault-c-${Date.now()}@example.com`;
    const csrfResC = await fetch(`${base}/api/auth/csrf`);
    let jarC = cookiesFrom(csrfResC);
    const csrfTokenC = csrfFrom(jarC);
    const regResC = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfTokenC,
        cookie: jarC,
      },
      body: JSON.stringify({ name: "User C", email: emailC, password: "correct-horse-battery-staple" }),
    });
    assert.equal(regResC.status, 201);
    jarC = mergeCookies(jarC, regResC);
    const csrfResC2 = await fetch(`${base}/api/auth/csrf`);
    jarC = mergeCookies(jarC, csrfResC2);
    const csrfTokenC2 = csrfFrom(jarC);

    const sealResC = await fetch(`${base}/api/vault/secrets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfTokenC2,
        cookie: jarC,
      },
      body: JSON.stringify({ purpose: "user-c-purse", plaintext: "user-c-secret" }),
    });
    assert.equal(sealResC.status, 201);

    const listRes = await fetch(`${base}/api/vault/secrets`, {
      method: "GET",
      credentials: "include",
      headers: { cookie: jarC },
    });
    assert.equal(listRes.status, 200);
    const body = await listRes.json() as { entries: Array<{ id: string; purpose: string }> };
    assert.equal(body.entries.length, 1);
    assert.equal(body.entries[0].purpose, "user-c-purse");
  });
});
