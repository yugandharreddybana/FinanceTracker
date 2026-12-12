# Sub-Phase 1.5 — Delete the Express middleware

**Depends on:** Sub-Phase 1.4 signed off. Every frontend call uses `VITE_API_URL`. Spring serves auth, finance, AI, billing, quotes, subscription, and MCP.
**Flyway:** none.
**Does not start:** HITL UI. New features.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Delete the `server/` directory and every reference that starts it.
- Remove the npm workspace, the CI job, and the Railway start command that exist only for Express.
- Update `CLAUDE.md` so it no longer says the frontend must proxy through Express or that AI lives in `server/routes/ai.ts`.
- Change `packages/frontend/vercel.json` `installCommand` from `pnpm install --no-frozen-lockfile` to `npm ci`. The frontend lockfile is npm. Leave rewrites and security headers. CSP `connect-src` already allows `https:`.
- Prove `npm run docs:pdf` still runs. `scripts/build-plan-pdf.ts` must not import Express.

### Out of scope

- Rewriting Spring controllers.
- Deleting `scripts/build-plan-pdf.ts`, root `tsx`, or root `@playwright/test`. Those compile this plan. They are not the API.
- Changing the NVIDIA model.
- Leaving a stub Node server.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Delete

The whole `server/` directory, including `index.ts`, `routes/ai.ts`, `routes/auth.ts`, `routes/billing.ts`, `routes/finance.ts`, `routes/investment.ts`, `routes/subscription.ts`, `lib/auth.ts`, `lib/env.ts`, `lib/frontendUrl.ts`, `lib/redis.ts`, `lib/seedAccounts.ts`, `lib/smartAddNormalize.ts`, `lib/subscriptionSync.ts`, `middleware/auth.ts`, `middleware/aiQuota.ts`, `test/api.test.ts`, `package.json`, `tsconfig.json`, `nixpacks.toml`, and `railway.json`.

### Modify

- Root `package.json`. Remove workspace `server`. Remove scripts `dev:server`, `build:server`, `start:middleware`, and any `dev`, `dev:full`, `build`, `test`, or `start` command that calls `server`. `dev` runs the frontend. `dev:backend` stays Maven. `docs:pdf` stays.
- Root `railway.json`. It runs `npm start` for the middleware. Delete it. `backend/railway.json` is the API service. Say in the README that the Railway project root is `backend/`.
- `.github/workflows/ci.yml`. Remove the `node-build` job. Keep frontend, Java, env-key, and secret-scan jobs.
- `CLAUDE.md`. Rules that forbid a direct Spring call and that place AI only in `server/routes/ai.ts` are replaced. The browser uses `VITE_API_URL`. AI lives in `backend/src/main/java/com/financetracker/ai/`. The model string stays `meta/llama-3.3-70b-instruct` until Phase 9.
- `README.md`. Two processes: Vite and Spring.
- `.env.example`. Remove Express-only keys: middleware `PORT`, `JAVA_BACKEND_URL`, `DATABASE_URL`, `DEBUG_PROXY`, `STRICT_PROXY_RATE_LIMIT`. Keep `NVIDIA_API_KEY`, Stripe, SendGrid, `JWT_SECRET`, `DB_URL`, `DB_DIRECT_URL`, `DB_USERNAME`, `DB_PASSWORD`, `KEY_ENCRYPTION_SECRET`, `FRONTEND_URL`.
- `packages/frontend/vercel.json`. `installCommand` only.
- `playwright.config.ts`. `webServer` must start Vite without expecting Express. Spring listens on 8081 as a second process.

### Create

No application file. Put the Railway directory note in `README.md`.

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

No schema change. Supabase is already the Spring database.

Rollback is `git revert`. Do not leave `server/index.ts` behind as a stub.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

No formulas. Deleting files must not change `BigDecimal` rounding or `decimal.js` behavior.

Section 8 edges are unchanged.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

No new routes. After deletion, every `/api/` path in `packages/frontend/src` must match a Spring mapping.

Auth, CSRF, CORS, and `SsrfGuard` stay as earlier sub-phases left them. Bean Validation stays. Do not add Zod.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

Deleting Express is checkpoint `BUILD_EXECUTION`. The approval to start this sub-phase is that gate. Do not combine it with Sub-Phase 1.4.

AI keeps running in `AiController` with the same model string.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No visual redesign. Login, one finance page, and insights still render with the existing loader and empty and error states.

Dark and light stay as they are. No em dash in the README edits.

A page that still calls port 4001 is a defect. Do not add a compatibility proxy.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`mvn -B test` still passes on H2.

### Property

None added.

### PostgreSQL

Not required to delete files. Sub-Phase 1.7 runs that suite.

### HTTP fixtures

None.

### Playwright

`e2e/login.spec.ts` and `e2e/dashboard.spec.ts` with Spring running. Request URLs use `VITE_API_URL`.

```bash
rg -n "express|proxyToBackend|VITE_MIDDLEWARE_URL|server/routes" --glob '!docs/**' --glob '!**/node_modules/**'
```

Allowed hits are none in application code. Docs may still describe the removal.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
test ! -d server
npm run lint -w packages/frontend
cd backend && mvn -B test -Dtest=MoneyStringsTest,CsrfCookieFilterTest,NvidiaClientTest
npm run docs:pdf
```

Checklist:

- [ ] `server/` does not exist.
- [ ] Root `package.json` has no `server` workspace and no `dev:server`.
- [ ] CI does not typecheck `server/`.
- [ ] `CLAUDE.md` describes React, Spring Boot, and Supabase.
- [ ] `vercel.json` `installCommand` is `npm ci`.
- [ ] `docs:pdf` writes a non-empty PDF and does not import Express.
- [ ] README names only the `backend/` Railway service.
- [ ] Frontend source has no middleware URL.

Stop. Wait for approval before Sub-Phase 1.6.
