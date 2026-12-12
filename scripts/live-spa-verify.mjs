#!/usr/bin/env node
/**
 * Hits the running unified app on PORT (default 3000): health, SPA shells, demo login, route matrix.
 * Exit 0 only if every check passes.
 */
import assert from "node:assert/strict";

const base = process.env.LIVE_BASE || `http://127.0.0.1:${process.env.PORT || 3000}`;
const routes = [
  "/",
  "/login",
  "/signup",
  "/app/dashboard",
  "/app/transactions",
  "/app/accounts",
  "/app/budgets",
  "/app/savings",
  "/app/recurring",
  "/app/loans",
  "/app/investments",
  "/app/insights",
  "/app/forecasting",
  "/app/tax",
  "/app/settings",
];

function cookiesFrom(response) {
  const list = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return list.map((cookie) => cookie.split(";")[0]).join("; ");
}

function mergeCookies(current, response) {
  const map = new Map(
    current
      .split("; ")
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        return [part.slice(0, index), part.slice(index + 1)];
      }),
  );
  for (const cookie of typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : []) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");
    map.set(pair.slice(0, index), pair.slice(index + 1));
  }
  return [...map.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

function csrfFrom(jar) {
  const match = jar.split("; ").find((part) => part.startsWith("ft_csrf="));
  return match ? decodeURIComponent(match.slice("ft_csrf=".length)) : "";
}

const results = [];

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error instanceof Error ? error.message : String(error) });
    console.error(`FAIL  ${name}: ${error instanceof Error ? error.message : error}`);
  }
}

await check("GET /api/health", async () => {
  const response = await fetch(`${base}/api/health`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.checks.database, "ok");
});

for (const path of routes) {
  await check(`SPA HTML ${path}`, async () => {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, `status ${response.status}`);
    const html = await response.text();
    assert.match(html, /<div id="root"|id='root'|vite|FinanceTracker|script/i);
  });
}

await check("demo-login + /api/auth/me + dashboard snapshot", async () => {
  const csrfResponse = await fetch(`${base}/api/auth/csrf`);
  let jar = cookiesFrom(csrfResponse);
  assert.equal(csrfResponse.status, 200);
  const login = await fetch(`${base}/api/auth/demo-login`, {
    method: "POST",
    headers: {
      cookie: jar,
      "x-csrf-token": csrfFrom(jar),
      "content-type": "application/json",
    },
    body: "{}",
  });
  assert.equal(login.status, 200, await login.clone().text());
  jar = mergeCookies(jar, login);
  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: jar } });
  assert.equal(me.status, 200);
  const body = await me.json();
  assert.equal(body.user.email, "demo@yugifinance.com");
  const snapshot = await fetch(`${base}/api/finance/dashboard/snapshot`, { headers: { cookie: jar } });
  assert.equal(snapshot.status, 200, await snapshot.clone().text());
});

const failed = results.filter((row) => !row.ok);
console.log(`\n${results.length - failed.length}/${results.length} live SPA checks passed`);
if (failed.length) process.exit(1);
