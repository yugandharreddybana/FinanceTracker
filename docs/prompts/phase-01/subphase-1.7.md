# Sub-Phase 1.7 — PostgreSQL test harness

**Depends on:** Sub-Phases 1.1 through 1.6 signed off. `server/` is gone.
**Flyway:** none. The harness applies V1 through V19 on a disposable database.
**Does not start:** Phase 2.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Run ledger, vault, CSRF, AI request-shape, and HITL tests against PostgreSQL 16 with pgvector.
- Add Testcontainers on the backend test classpath. Reason: H2 cannot host the deferred journal trigger, `scale()`, or `pgvector`.
- CI job `backend-pg` with Docker and `FT_PG_TEST=true`.
- Fixture files live under `backend/src/test/resources/fixtures/`. Runtime code does not load them.
- `scripts/live-smoke.mjs` at the repo root. It does not live under a Node server.

### Out of scope

- Moving every existing H2 unit test onto PostgreSQL. `PlanLimitServiceTest` and the other current tests stay on H2.
- A live NVIDIA call in CI.
- Recreating `server/test/api.test.ts`. That file was deleted in 1.5. Do not bring it back.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `backend/pom.xml`
- `backend/src/test/resources/application-test.properties`
- `backend/src/test/java/com/financetracker/precision/MoneyStringsTest.java`
- `backend/src/test/java/com/financetracker/ledger/JournalBalanceTest.java`
- `backend/src/test/java/com/financetracker/security/SecretVaultTest.java`
- `backend/src/test/java/com/financetracker/security/CsrfCookieFilterTest.java`
- `backend/src/test/java/com/financetracker/hitl/HitlGateTest.java`
- `.github/workflows/ci.yml`
- `playwright.config.ts`
- `e2e/approvals.spec.ts`
- `scripts/build-plan-pdf.ts` (confirm it still has no Express import)

### Modify

- `backend/pom.xml`: test-scoped `org.testcontainers:junit-jupiter` and `org.testcontainers:postgresql`. Do not upgrade Spring Boot.
- `.github/workflows/ci.yml`: job `backend-pg` runs `mvn -B test` with `FT_PG_TEST=true`.

### Create

- `backend/src/test/java/com/financetracker/support/PostgresIntegrationTest.java`
- `backend/src/test/resources/application-pg.properties`
- `backend/src/test/java/com/financetracker/precision/NumericPrecisionMigrationTest.java`
- `backend/src/test/resources/fixtures/README.md` (fixtures are for tests; production code must not read this folder)
- `scripts/live-smoke.mjs`

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

No new migration. The container image is `pgvector/pgvector:pg16` so V15 `CREATE EXTENSION vector` succeeds. Database name `financetracker`.

`PostgresIntegrationTest` starts one container per suite, points `spring.datasource.url` and `spring.flyway.url` at that container (direct, no pooler), and uses `ddl-auto=validate`. Tear the container down in `afterAll`.

If the extension fails, fix the image. Do not comment the extension out of V15.

The container is disposable. There is no down migration.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

No new formula. The harness locks 1.1 and 1.2:

1. Post two amounts `0.1000` and `0.2000` through `TransactionService`.
2. Debit sum and credit sum equal each transaction amount at scale 4.
3. `SELECT (0.1000::numeric(18,4) + 0.2000::numeric(18,4))` is `0.3000`.
4. Lines `10.0000` debit and `9.9999` credit roll back. The entry row is absent.

`abortsWhenQuantityScaleExceedsSix` asserts `scale(1.1234567::numeric) > 6` and that the V15 SQL file contains the `RAISE EXCEPTION` for quantity scale.

Do not create empty tests for edges 1 through 18. Their files are named in the blueprint and are created in those phases.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

No new product route.

`scripts/live-smoke.mjs`:

- If `NVIDIA_API_KEY` is unset, print `live-smoke skipped: NVIDIA_API_KEY not set` and exit 0.
- If set, `GET http://127.0.0.1:${PORT:-8081}/api/health` with a 3 second timeout. Connection refused: print skip and exit 0. HTTP 200: exit 0. HTTP 5xx: exit 1.
- Do not print the key. Do not call NVIDIA. The default port is Spring's 8081, not the old Express port.

CI sets `FT_PG_TEST=true` and does not set `NVIDIA_API_KEY`. `MockMvc` tests sign a JWT with the test secret. They do not `permitAll` the API.

CSRF tests from 1.3 still run.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

On the `pg` profile, `HitlGateTest` proposes Tier 2 `BUILD_EXECUTION`, approves, and asserts journal line count is 0, audit events are `PROPOSED` and `APPROVED`, and an update of `hitl_audit_log` does not change `event`.

A test reads `AiController` or `NvidiaClient` source and fails if the model string is not `meta/llama-3.3-70b-instruct`.

A test fails if any file under `backend/src/main` contains `src/test/resources/fixtures`.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No new UI. Run `e2e/login.spec.ts`, `e2e/dashboard.spec.ts`, and `e2e/approvals.spec.ts` against Vite plus Spring.

Do not restyle. Do not add MSW to the Vite bundle. The fixtures README says browser tests hit the real dev server.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`mvn test` with `FT_PG_TEST` unset stays green on H2. New PostgreSQL classes use `@EnabledIfEnvironmentVariable(named = "FT_PG_TEST", matches = "true")`.

### Property

The 1.1 and 1.2 property tests still run under Surefire without Docker.

### Real PostgreSQL

`NumericPrecisionMigrationTest`, journal backfill, vault roundtrip with the test key `0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef` only in test properties, and the HITL audit-rule test.

### HTTP fixtures

`backend/src/test/resources/fixtures/nvidia-chat-chunk.txt` from 1.4 still parses. The README states runtime code must not read the folder.

### Playwright

Commands in section 9. No MSW.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd backend && mvn -B test
cd backend && FT_PG_TEST=true mvn -B test -Dtest=NumericPrecisionMigrationTest,HitlGateTest
npm run lint -w packages/frontend
node scripts/live-smoke.mjs
npm run docs:pdf
test ! -d server
```

Checklist:

- [ ] Image `pgvector/pgvector:pg16` applies V15 through V19.
- [ ] An unbalanced journal cannot commit.
- [ ] `0.1000 + 0.2000` equals `0.3000` as `numeric`.
- [ ] HITL approve adds no journal line.
- [ ] `hitl_audit_log` update is a no-op.
- [ ] H2 tests pass with `FT_PG_TEST` unset.
- [ ] Production sources do not read the fixture folder.
- [ ] `live-smoke` does not fail when the key or the server is absent, and it does not print secrets.
- [ ] `server/` is absent.
- [ ] `docs:pdf` still writes a non-empty PDF.
- [ ] Phase 2 files were not created.

Phase 1 is signed off only when this checklist is true and the user accepts it. The next prompt generation is `docs/prompts/phase-02/`, then `npm run docs:pdf`.

Stop.
