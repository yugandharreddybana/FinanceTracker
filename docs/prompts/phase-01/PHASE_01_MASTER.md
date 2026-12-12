# Phase 1 Master Prompt

**Repository:** FinanceTracker
**Audit:** `docs/audit/EXISTING_APP_AUDIT.md`
**Blueprint:** `docs/MASTER_BUILD_PLAN.md`
**Execute:** one sub-phase at a time, in order. Stop after each sign-off.

You are implementing the kernel only. Do not start Phase 2. Do not change `NVIDIA_MODEL` in `server/routes/ai.ts`. Do not add Next.js. Do not create module tables reserved for Phases 2–11 (`credit_cards`, `tax_lots`, `policies`, `trade_plans`, and the rest listed in the blueprint section 3.7).

## Order

| Step | File | Flyway | Done when |
|---|---|---|---|
| 1 | `docs/prompts/phase-01/subphase-1.1.md` | V15 | Money columns are `NUMERIC(18,4)` or the documented rate/quantity types, JSON money is a string, checksums match |
| 2 | `docs/prompts/phase-01/subphase-1.2.md` | V16 | Every new transaction write posts a balanced journal. Historical rows are backfilled. Imbalance cannot commit |
| 3 | `docs/prompts/phase-01/subphase-1.3.md` | V17 | Refresh sessions survive a restart without Redis. CSRF blocks a cookie mutation that omits the token. Vault roundtrip works |
| 4 | `docs/prompts/phase-01/subphase-1.4.md` | V18, V19 | `/app/approvals` lists proposals. A Tier 2 row does not change balances |
| 5 | `docs/prompts/phase-01/subphase-1.5.md` | none | New ledger and security tests run on PostgreSQL 16. The fake in-memory server test is gone |

## Global constraints

- Frontend calls Express only (`VITE_MIDDLEWARE_URL`). Express finance routes stay proxies (`server/routes/finance.ts`).
- Spring `DDL_AUTO` stays `validate`. Schema changes are Flyway files under `backend/src/main/resources/db/migration/`.
- Money math in Java uses `BigDecimal` and `RoundingMode.HALF_EVEN`. Money math in Node uses `decimal.js`. No `number` for money in new backend logic.
- Do not drop columns. Do not delete user rows to make a migration pass.
- Production code gets no mocks, no TODOs, and no sample arrays on request paths.
- UI copy has no em dash. Dark and light themes both have to work. Use `packages/frontend/src/components/PageStates.tsx` for loading, empty, and error.
- Errors return `{ "error": string }` with the HTTP status named in the sub-phase.
- Auth header remains `Authorization: Bearer <token>` or the httpOnly cookies already issued by `server/lib/auth.ts`.

## Contracts this phase freezes

C1 through C8 in `docs/MASTER_BUILD_PLAN.md` section 5. Later phases import `JournalService`, `CalculationService`, and `HitlService`. They do not insert into `journal_lines` directly.

## HITL

Checkpoint `BUILD_EXECUTION` applies between sub-phases. After you finish a sub-phase, report the sign-off checklist and wait. Do not open the next file's work in the same change unless the user explicitly says to continue.
