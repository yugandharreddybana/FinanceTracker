# Sub-Phase 1.5 — PostgreSQL test harness and fixture boundary

**Depends on:** Sub-Phases 1.1 through 1.4 signed off. Their skipped `FT_PG_TEST` classes exist.
**Flyway:** none. This sub-phase runs V1 through V19 on a disposable database.
**Does not start:** Phase 2 statement import or any feature work.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Run the ledger, vault, CSRF, and HITL integration tests against PostgreSQL 16.
- Add the Testcontainers dependency on the backend test classpath. Reason: H2 cannot host the deferred trigger, `scale()`, or `pgvector` the way production does.
- Teach CI to run those tests.
- Replace `server/test/api.test.ts` (it asserts in-memory arrays and imports Vitest, which the server does not run) with the `node:test` files from 1.3 plus one journal-proxy header test that does not boot a fake ledger.
- Record HTTP fixtures only as files on disk for APIs we do not call yet, so later phases have a place to put them. One fixture file documents the NVIDIA models list shape. Tests in this sub-phase must not load it into `server/routes/ai.ts`.
- Keep Playwright on the real Vite app. Do not add MSW to the production bundle.

### Out of scope

- Rewriting every existing H2 unit test onto PostgreSQL. `PlanLimitServiceTest` and the other current tests stay on H2.
- A live `npm run test:live-smoke` that needs `NVIDIA_API_KEY`. Add the script so it exits 0 with a printed skip when the key is absent, and exits 0 after `GET /api/health` when a local server is already up and the key is present. It must not be called from CI.
- Docker-in-Docker heroics beyond Testcontainers. If the environment has no Docker socket, the CI job is the witness and the local command prints the skip. Do not fall back to H2 and call it PostgreSQL.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `backend/pom.xml`
- `backend/src/test/resources/application-test.properties`
- `backend/src/test/java/com/financetracker/precision/MoneyStringsTest.java`
- `backend/src/test/java/com/financetracker/ledger/JournalBalanceTest.java`
- `backend/src/test/java/com/financetracker/ledger/TransactionBackfillTest.java`
- `backend/src/test/java/com/financetracker/security/SecretVaultTest.java`
- `backend/src/test/java/com/financetracker/hitl/HitlGateTest.java`
- `server/test/api.test.ts`
- `server/package.json` (`"test": "npm run build"`)
- `.github/workflows/ci.yml`
- `playwright.config.ts`
- `e2e/helpers/demo-session.ts`
- `e2e/approvals.spec.ts` from 1.4

### Modify

- `backend/pom.xml` test-scoped Testcontainers modules: `org.testcontainers:junit-jupiter`, `org.testcontainers:postgresql`. Use the version Testcontainers documents for JUnit 5 with Spring Boot 3.3. Do not upgrade Spring.
- `.github/workflows/ci.yml` add a job `backend-pg` that runs `mvn -B test` with Docker available (GitHub `ubuntu-latest` has it) and `FT_PG_TEST=true`.
- `server/package.json` test script: `tsc --noEmit` equivalent is already `npm run build` which emits `dist`. Change `"test"` to `tsc --noEmit && tsx --test test/**/*.test.ts` so behavioral tests actually run. Keep `npm run build` as the build script.
- Root `package.json` `"test"` already calls the server test. Leave that chain. Add `"test:live-smoke"` as specified above, implemented by `scripts/live-smoke.mjs`.

### Create

- `backend/src/test/java/com/financetracker/support/PostgresIntegrationTest.java` (starts one PostgreSQL 16 container, Flyway migrates `finance_app`, subclasses use the datasource)
- `backend/src/test/resources/application-pg.properties` (profile `pg`, jdbc url overridden by the container)
- `server/test/fixtures/nvidia-models.json` (static example body with the six slugs as `id` fields, `object: "list"`). Not loaded by runtime code.
- `server/test/fixtures/README.md` (three lines: fixtures are for tests, runtime code must not import this directory)
- `scripts/live-smoke.mjs`
- `backend/src/test/java/com/financetracker/precision/NumericPrecisionMigrationTest.java` extending the Postgres base: after Flyway, `transactions.amount` precision is 18 and scale is 4, and an unbalanced journal insert rolls back.

### Delete

- The body of `server/test/api.test.ts`. Delete the file. Do not leave a skipped Vitest suite.

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

No new migration. The harness proves V1–V19.

`PostgresIntegrationTest`:

- Image `postgres:16-alpine`.
- Command the container with `POSTGRES_DB=financetracker`.
- After start, `CREATE EXTENSION IF NOT EXISTS vector` is unnecessary if V15 does it. The Alpine image does not ship pgvector. Use `pgvector/pgvector:pg16` so V15's `CREATE EXTENSION vector` succeeds. That image is the PostgreSQL 16 witness.
- Flyway via Spring `spring.flyway.enabled=true` on a test `AnnotationConfigApplicationContext` or `@SpringBootTest` with `@DynamicPropertySource`. One container per test class is acceptable. One container per suite is better: use a singleton holder so CI stays under a few minutes.
- `ddl-auto=validate`.
- Tear down the container in a JUnit extension `afterAll`.

Rollback is not applicable. The container is disposable.

If `CREATE EXTENSION vector` fails on that image, stop and fix the image choice. Do not comment the extension out of V15.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

This sub-phase adds no formula. It locks the ones from 1.1 and 1.2 on a real server:

1. Insert `transactions.amount = 0.1000` and `0.2000` as income and a second row, through `TransactionService` or through SQL plus the backfill function. Prefer `TransactionService` so the trigger path runs.
2. Query `sum(amount)` of the two journal lines on the debit side and the credit side. Both equal the transaction amount at scale 4.
3. `0.1000 + 0.2000` stored sum is `0.3000`, selected as `numeric(18,4)`.
4. Insert lines `10.0000` debit and `9.9999` credit. Commit throws. The entry row is absent after rollback (insert entry and lines in one transaction).

`NumericPrecisionMigrationTest.abortsWhenQuantityScaleExceedsSix` is a SQL unit against the container: insert quantity `1.1234567` into a pre-V15 schema clone is too heavy. Instead, call the same scale check function you extracted in V15. If the check is inline anonymous DO block, duplicate the predicate in the test:

```sql
SELECT scale(1.1234567::numeric) > 6
```

and also run the Java `MoneyStrings` cases again under the `pg` profile so one command covers them.

Edge cases 1–18 are not implemented. The harness is what their later tests will extend (`PostgresIntegrationTest` as the superclass). Do not create empty failing tests for edges 1–18. The blueprint names their files. Creating them as `Assumptions.assumeTrue(false)` is a skipped test that hides work. Leave the files uncreated until that phase.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

No new product route.

`scripts/live-smoke.mjs`:

- If `NVIDIA_API_KEY` is unset, print `live-smoke skipped: NVIDIA_API_KEY not set` and exit 0.
- If set, `GET ${JAVA or middleware}/api/health` at `http://127.0.0.1:${PORT:-4001}/api/health` with a 3s timeout. Connection refused: print skip and exit 0. HTTP 200: exit 0. HTTP 5xx: exit 1.
- It does not print the key. It does not call NVIDIA.

CI job env: `FT_PG_TEST=true`. No `NVIDIA_API_KEY`. No `DATABASE_URL` pointing at a shared database. Testcontainers sets the JDBC URL.

Auth and CSRF: the Postgres tests call Spring services in-process or `MockMvc` with a test JWT signed with the same `JWT_SECRET` the test properties set (`test-secret-not-used-in-prod`, 32+ chars). They do not disable security with `permitAll`.

SSRF: already unit-tested. No new network.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

No new checkpoint behavior. `HitlGateTest` gains one Spring test on the `pg` profile: propose Tier 2 `BUILD_EXECUTION`, approve, assert journal line count is 0, assert audit row count is 2 (`PROPOSED`, `APPROVED`), assert a JDBC update on `hitl_audit_log` does not change `event`.

The NVIDIA fixture is not wired. A comment at the top of `nvidia-models.json` is invalid in JSON. Put the warning in `server/test/fixtures/README.md` instead: "Runtime code that imports this directory is a defect."

Add a unit test `server/test/no-runtime-fixture-import.test.ts` that reads `server/routes/ai.ts` and `server/index.ts` as text and fails if they contain `test/fixtures`. That is the boundary check.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No new UI. Regression only.

- Run `e2e/login.spec.ts`, `e2e/dashboard.spec.ts`, and `e2e/approvals.spec.ts` against the real webServer in `playwright.config.ts`.
- Dark and light are already covered if approvals was built to the 1.4 spec. Do not restyle.
- One loader rule is unchanged.
- If Playwright cannot log in because the middleware or Java process is down, fix the `webServer` command only if it is a one-line env fix. Do not skip the approvals spec by deleting it. `playwright.config.ts` currently starts `npm run dev` (frontend and Express) and does not start Java. Approvals needs Java. Add `dev:full` only if Maven and a database are available in that environment. If they are not, document the gap in the sign-off and keep the spec. Do not point Playwright at a stub server.

Empty and error states: the approvals spec from 1.4 already visits empty or populated. Do not add a third e2e framework.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

Existing JUnit tests still pass on H2 (`mvn test` without `FT_PG_TEST` must stay green). Gate the new classes with `@EnabledIfEnvironmentVariable(named = "FT_PG_TEST", matches = "true")` so a laptop without Docker is not red. CI sets the variable and has Docker, so CI is red if PostgreSQL tests fail.

### Property

Re-run the 1.1 and 1.2 property tests inside the surefire run. They do not need Docker.

### Real PostgreSQL integration

`NumericPrecisionMigrationTest` and the enabled backfill, vault roundtrip (encrypt in Java, write a row, read it back, decrypt), and HITL audit-rule test.

Vault test uses a fixed test key `0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef` only in test properties. Do not copy it into `.env.example` as a real default beyond the placeholder already there.

### HTTP fixtures

`server/test/fixtures/nvidia-models.json` is valid JSON with `data` as an array of `{ "id": "<slug>" }` for the six registry slugs. A `node:test` parses it and checks the six ids. Runtime code does not import it.

### Playwright

Commands in section 9. No MSW in `packages/frontend/src`. Add a grep test in `server/test/no-runtime-msw.test.ts`? MSW is not installed. Skip that file. A comment in the fixtures README is enough for MSW: "Do not add MSW to the Vite production bundle. Browser tests hit the real dev server."

## 9. Verification Commands & 100% Sign-Off Checklist

Local, Docker available:

```bash
cd backend && mvn -B test
FT_PG_TEST=true cd backend && mvn -B test -Dtest=NumericPrecisionMigrationTest,TransactionBackfillTest,HitlGateTest
cd server && npm test
npm run lint -w packages/frontend
node scripts/live-smoke.mjs
```

The `FT_PG_TEST` line must be `FT_PG_TEST=true mvn -B test ...` from `backend/` so the variable reaches surefire. Export it in the shell.

CI: the new job is required to be green before Phase 1 is signed off.

Checklist:

- [ ] `server/test/api.test.ts` is gone.
- [ ] `npm test -w server` executes `node:test` files, not only `tsc`.
- [ ] PostgreSQL 16 image with pgvector runs V15–V19.
- [ ] Unbalanced journal cannot commit on that database.
- [ ] `0.1000 + 0.2000` equals `0.3000` in SQL `numeric`.
- [ ] HITL approve adds no journal line.
- [ ] `hitl_audit_log` update is a no-op.
- [ ] H2 unit tests still pass with `FT_PG_TEST` unset.
- [ ] `server/routes/ai.ts` does not mention `test/fixtures`.
- [ ] `test:live-smoke` does not fail closed when the key or the server is absent, and does not print secrets.
- [ ] No production mock added.
- [ ] Playwright approvals spec still exists.
- [ ] Phase 2 files were not created.

Phase 1 is signed off only when this checklist is true and the user accepts it. The next prompt generation (Phase 2 files under `docs/prompts/phase-02/`) happens after that acceptance, then `npm run docs:pdf` is run again.

Stop.
