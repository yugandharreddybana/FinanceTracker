# Sub-Phase 1.7 — Real PostgreSQL test harness and CI

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 1.6 gate is verified. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Extend the existing Node test runner and GitHub Actions PostgreSQL service to enforce the Phase 1 gates on real PostgreSQL 16 with pgvector.

## 2. Repository entry points

Inspect `.github/workflows/ci.yml`, `docker-compose.yml`, `package.json`, `server/test/api.test.ts`, `server/test/live-full.test.ts`, `server/test/loans.test.ts`, `shared/money.test.ts`, and `playwright.config.ts`.

## 3. Database and migration

Use the existing `pgvector/pgvector:pg16` CI service and Prisma migration commands. Apply tracked migrations to an empty database and exercise upgrade/replay behavior with representative old data. Use isolated test users or schemas and scoped cleanup. Keep test configuration pointed at a disposable direct PostgreSQL connection. Use one provisioned service for the CI suite, check extension availability up front, and release owned local test resources after the run.

## 4. Deterministic behavior

Assert exact scale and roundtrip semantics, rollback of invalid postings at commit, concurrent idempotency, reversals, and backfill equality. Verify both append-only audit logs and a database-level failure path. Post `0.1000` and `0.2000` through the normal service and assert per-entry debit and credit totals. A `10.0000` debit against `9.9999` credit must fail commit and leave no entry row. Verify SQL exact addition equals `0.3000` and replay the quantity guard using `1.1234567`.

## 5. API and validation

Exercise `createApp()` through HTTP and through the app entry point for browser flows. Verify `/api/health` responds with healthy or degraded database status without disclosing credentials. Use provider fixtures with no paid calls.

Retain an opt-in live health smoke using the existing smoke script where possible. Without `NVIDIA_API_KEY` or with connection refused, print a skip and exit successfully. Otherwise GET `http://127.0.0.1:${PORT:-3000}/api/health` with a three-second timeout, succeed on 200 and fail on 5xx. Never print the key or call NVIDIA.

## 6. HITL and AI

Verify queue decisions leave journal counts unchanged. Assert owner scope, valid state transitions, and append-only audit on real PostgreSQL. A Tier 2 `BUILD_EXECUTION` proposal and approval records `PROPOSED` and `APPROVED`, and writes zero journal lines. Verify the outbound AI request still uses `meta/llama-3.3-70b-instruct`.

## 7. Frontend behavior

Use the existing Playwright setup for login, dashboard, and approvals. Work with the app's actual port and locally seeded or fixture-created test accounts.

## 8. Required tests

Cover the 1.1–1.6 gates in CI. Ensure critical database suites fail when prerequisites are missing instead of silently skipping. Keep pure decimal tests independently runnable and run migrations before database suites.

Store captured provider responses under a test-only fixture directory and verify production does not read it. Include the NVIDIA SSE fixture from 1.4 and verify auth with test-signed credentials through the real middleware. Check exact SQL `NUMERIC` addition and the unchanged pure tests. Keep CI free of real provider credentials. Run the vault roundtrip with a test-only key, verify signed auth and CSRF through HTTP, and avoid shipping fixture loaders inside the production server or Vite bundle.

## 9. Verification and sign-off

Run `npm run db:generate`, `npm run db:migrate`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e -- e2e/login.spec.ts e2e/dashboard.spec.ts e2e/approvals.spec.ts` once the spec exists. Record CI results and any tests requiring deployment-specific verification before Phase 2 review.

Also run `npm run docs:pdf` and check that it produces a non-empty PDF. Record skipped optional live checks separately from required CI gates.
