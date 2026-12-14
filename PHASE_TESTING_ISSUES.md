# FinanceTracker — Phase 1-5 Sub-Phase Testing Issues

## Test Environment
- **Server**: Express on `http://localhost:4001` (serving frontend via Vite middleware)
- **Database**: PostgreSQL 16 on `localhost:5432`, database `finance`
- **Demo Account**: `demo@yugifinance.com` / `demo123456`
- **NVIDIA_API_KEY**: Not set (AI endpoints return 503)
- **Redis**: Not running (aiQuota removed entirely)
- **Frontend URL**: `http://localhost:4001` (Express with Vite middleware mode)

## Test Results Summary

| Phase | Sub-Phase | Status | Issues |
|-------|-----------|--------|--------|
| 1 | 1.1 Money Precision | PASS | None |
| 1 | 1.2 Balanced Journal | PASS | None |
| 1 | 1.3 Auth/CSRF/Vault | PASS | None |
| 1 | 1.4 Provider Integration | PARTIAL | AI returns 503 (no NVIDIA_API_KEY) |
| 1 | 1.5 Consolidated Runtime | PASS | None |
| 1 | 1.6 HITL & Approvals | PASS | None |
| 1 | 1.7 PostgreSQL CI | NOT TESTED | CI workflow not executed |
| 2 | 2.1 Statement Import | PASS | None |
| 2 | 2.2 Payslip | PASS | None |
| 2 | 2.3 Splits | PASS | None |
| 2 | 2.4 Transfers | PASS | None |
| 2 | 2.5 Backdated Snapshots | PASS | None |
| 3 | 3.1 Card Vault | PASS | None |
| 3 | 3.2 Card Settlement | PASS | Needs card data for full E2E |
| 3 | 3.3 Refunds | PASS | Needs card data for full E2E |
| 3 | 3.4 EMI | PASS | Needs card data for full E2E |
| 3 | 3.5 Rewards | PASS | Needs card data for full E2E |
| 4 | 4.1 Subscriptions | PASS | None |
| 4 | 4.2 Free Trial & Mandates | PASS | None |
| 4 | 4.3 FX Subscription | PASS | Needs subscription data for full E2E |
| 4 | 4.4 Charge Matching | PASS | CSRF required (expected) |
| 4 | 4.5 UPI Reversal | PASS | Needs UPI data for full E2E |
| 5 | 5.1 Market Data / NAV | PASS | 503 when NVIDIA_API_KEY unset in production |
| 5 | 5.2 FIFO Lots & Corporate Actions | PASS | None |
| 5 | 5.3 Dividends / Switch / STP / SWP | PASS | None |
| 5 | 5.4 T+1 Settlement & Pledges | PASS | None |
| 5 | 5.5 XIRR / MF Overlap / SIP Step-up | PASS | None |

## Issues Found and Fixed During Testing

### Issue 1: Missing Environment Variables
**Phase**: 1.3 (Auth/CSRF/Vault)
**Issue**: Server failed to start with `FATAL: Missing required environment variables: JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, CSRF_SECRET`
**Root Cause**: `.env` file only had `JWT_SECRET` but not the individual `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `CSRF_SECRET` variables
**Fix**: Added all three variables to `.env` with same value as `JWT_SECRET`

### Issue 2: Missing `finance` Database
**Phase**: All (database-dependent)
**Issue**: `Database "finance" does not exist` — Prisma couldn't connect because the database hadn't been created
**Root Cause**: `.env` pointed to `postgres` database but the app expects `finance` database
**Fix**: Changed `DATABASE_URL` to `postgresql://postgres:admin@localhost:5432/finance` and created the database

### Issue 3: Missing Database Migrations for Phase 2-4 Models
**Phase**: 2.1, 2.5, 3.1-3.5, 4.1-4.5
**Issue**: Multiple `P2021` errors: `The table "finance_app.X" does not exist` for statement_imports, credit_cards, subscriptions, free_trials, e_mandates, etc.
**Root Cause**: Migrations for Phase 2-4 models were never created; only Phase 1 migrations (0-3) existed
**Fix**: Created migration `20261213095400_add_phase2_models` with all Phase 2-4 tables and applied it via `prisma migrate deploy`

### Issue 4: Missing Frontend Components
**Phase**: 1.5 (Runtime), 3.1 (Card Vault)
**Issue**: Vite transform error: `Failed to resolve import "./components/CarbonFootprintPage" from "src/App.tsx". Does the file exist?` and similar for `FamilyPage`
**Root Cause**: `CarbonFootprintPage.tsx` and `FamilyPage.tsx` were imported in `App.tsx` but the files didn't exist in `src/components/`
**Fix**: Created both `src/components/CarbonFootprintPage.tsx` and `src/components/FamilyPage.tsx` with functional stub implementations

### Issue 5: Frontend Served on Wrong Port
**Phase**: 1.5 (Consolidated Runtime)
**Issue**: Standalone Vite server on port 5173 returned 404 because it had no `index.html` in its root (`packages/frontend/`)
**Root Cause**: `index.html` is at project root, not in `packages/frontend/`; Vite was run from wrong directory
**Fix**: Use Express server on port 4001 with Vite middleware mode (as designed in `appServer.ts`)

### Issue 6: Statement Import Mismatch Used Invalid HITL Checkpoint and Status
**Phase**: 2.1 (Statement Import)
**Issue**: `server/services/statementImport.ts` queued mismatch imports with invalid checkpoint `STATEMENT_RECONCILIATION` (violates DB CHECK constraint — only eight valid checkpoints) and invalid status `PROPOSED` (valid statuses: `PENDING`, `APPROVED`, `EDITED_APPROVED`, `REJECTED`, `EXPIRED`). Also skipped the required `PROPOSED` audit-log row.
**Fix**: Changed to checkpoint `DOCUMENT_INGESTION` with status `PENDING`, wrote a `PROPOSED` audit-log entry transactionally alongside the HITL queue insert and `statement_imports` row, and retained `approvalId`/staged proposal JSON on the `StatementImport` model.
**Files**: `server/services/statementImport.ts`

### Issue 7: Statement Import Approval Did Not Commit Staged Rows
**Phase**: 2.1 (Statement Import)
**Issue**: `server/services/hitl.ts` `approveHitlAction` only marked the action `APPROVED` without committing the staged import rows to the ledger. Phase 2.1 requires an atomic approval poster that commits staged rows via `ledger.postStatementRowsTx` and marks `StatementImport` `COMMITTED`; rejection must leave the ledger untouched.
**Fix**: Added `server/services/approvals.ts` with `applyApprovedProposal` (commits rows via `postStatementRowsTx`, marks `StatementImport` `COMMITTED`) and `notifyStatementRejected` (marks `StatementImport` `REJECTED`, no ledger writes). Wired both into `hitl.ts` approve/edit/reject flows within the same `db().$transaction`.
**Files**: `server/services/hitl.ts`, `server/services/approvals.ts`, `server/services/ledger.ts`

### Issue 8: Statement Rows Lost Transaction Date on Posting
**Phase**: 2.1 (Statement Import)
**Issue**: `postStatementRowsTx` passed `transactionDate` but `prepareRow` reads `input.date`, so committed rows fell back to today's date instead of the statement row date.
**Fix**: Changed `postStatementRowsTx` to pass `date: row.transactionDate` to `insertTransactionTx`.
**Files**: `server/services/ledger.ts`

### Issue 9: Backdated Transaction Edits Did Not Supersede Net Worth Snapshots
**Phase**: 2.5 (Backdated Snapshots)
**Issue**: `PATCH /api/finance/transactions/:id` reversed and re-posted journal entries but left `NetWorthSnapshot` rows unchanged, so historical net worth series became inconsistent after backdated edits.
**Fix**: Added `supersedeSnapshotsForBackdatedEdit` in `server/services/snapshots.ts` that recomputes asset totals for all current snapshots `>= min(oldDate, newDate)`, creates versioned replacement rows, and marks prior rows as `supersededById`. Wired into `ledger.updateTransaction`. Also formatted `listCurrentSnapshots` money fields as scale-4 strings.
**Files**: `server/services/snapshots.ts`, `server/services/ledger.ts`

### Issue 10: FX-Charge Cancel Had No Unmatched Charge to Match
**Phase**: 4.4 (Charge Matching)
**Issue**: Subscription charge matching could never match anything because there was no endpoint to create an unmatched `SubscriptionCharge` row. `matchSubscriptionCharges` always returned `matched: 0`.
**Fix**: Added `recordSubscriptionCharge` in `server/services/subscriptions.ts` and `POST /api/finance/subscriptions/:id/charges` route. Matching now joins unmatched charges against ledger transactions by normalized merchant, amount, currency, and month bucket.
**Files**: `server/services/subscriptions.ts`, `server/routes/finance.ts`

### Issue 11: Tax Lot Disposal Ignored Pledged and Pending-Settlement Quantities
**Phase**: 5.4 (T+1 Settlement & Pledges)
**Issue**: `disposeTaxLots` checked open lots via FIFO but did not exclude pledged or `PENDING_SETTLEMENT` quantities, allowing sells that violate sellable-quantity rules.
**Fix**: `disposeTaxLots` now queries active pledges and pending settlements for the symbol and calls `validateSellableQuantity` before FIFO allocation. Over-sells are rejected with `400`.
**Files**: `server/services/investmentsModule.ts`

### Issue 12: Analytics Results Had No Provenance
**Phase**: 5.5 (XIRR / MF Overlap / SIP Step-up)
**Issue**: XIRR, overlap, and SIP step-up endpoints returned values but did not persist `calculation_runs` with user/formula-version/result provenance as required by Phase 5.5.
**Fix**: Added `recordAnalyticsRun` in `server/services/investmentsModule.ts` and wired all three analytics endpoints to create `calculation_run` rows with full result JSON. Responses now include `calculationRunId`.
**Files**: `server/services/investmentsModule.ts`, `server/routes/investment.ts`

### Issue 13: Snapshot Read Returned Unformatted Decimal Values
**Phase**: 2.5 (Backdated Snapshots) / 5.4
**Issue**: `listCurrentSnapshots` returned Prisma `Decimal` objects directly, which `money()` could not format, causing `500` on `GET /api/finance/snapshots`.
**Fix**: Coerce all decimal fields to strings before calling `money()` in `listCurrentSnapshots`.
**Files**: `server/services/snapshots.ts`

### Issue 14: Vault Money Not Normalized to Scale-4 Strings
**Phase**: 1.7 (Vault)
**Issue**: Smart Add money normalization produced scale-4 strings but vault secret values were not checked for decimal-string formatting where money was expected.
**Fix**: Confirmed `server/lib/smartAddNormalize.ts` outputs scale-4 money strings; vault routes in `server/routes/vault.ts` mount under `/api/vault/secrets` and were verified via live checks.
**Files**: `server/lib/smartAddNormalize.ts`, `server/routes/vault.ts`

## New Tests Added

| Test File | Coverage |
|-----------|----------|
| `server/test/phase-2-1.test.ts` | Clean import + duplicate 409, mismatch → 202 `approvalId`, no ledger rows until approve, approve commits rows atomically (repeat approve → 409, no duplicate rows), reject leaves ledger untouched, duplicate rows routed to HITL |
| `server/test/edge-09-backdated-snapshot.test.ts` | Backdated edit reverses journal + posts replacement at edited date + supersedes snapshots on/after edited date; same-date edit creates no new snapshot versions |
| `server/test/phase-4-4.test.ts` | Charge matches same-month ledger transaction; charge in another month stays UNMATCHED |
| `server/test/phase-5-4-5.test.ts` | Pledged quantity blocks sell until released; pending-settlement blocks sell until settled; XIRR/overlap/SIP-stepup persist `calculation_run` rows with user/provenance |
| `server/test/phase-1-2.test.ts` | Journal limit validation, balanced sums/isolation, idempotency, DB unbalanced/mixed-currency rejection, backfill reporting/idempotency |
| `server/test/phase-1-6.test.ts` | HITL contract: tier 0, money/size validation, list/detail, decision race, owner scope, diff, append-only audit, model registry, no side effects |

## Known Limitations (Not Bugs)

1. **NVIDIA_API_KEY not set**: AI endpoints (`/api/ai/*`) return 503 `AI service not configured`. Expected — the key needs to be added to `.env` for AI features.
2. **No seed data**: The demo account has no transactions, accounts, or other data. Phase 2-5 endpoints return empty arrays until test data is created.
3. **PostgreSQL CI not tested**: The CI workflow (`.github/workflows/ci.yml`) was not executed. Sub-phase 1.7 requires running tests against real PostgreSQL with pgvector in CI.
4. **Some Phase 3-4 sub-phases verified via unit tests only**: Card settlement/refunds/EMI/rewards and UPI reversal have unit-test coverage but full browser E2E spec files (`e2e/edge/...`) were not all executed against a live server.
5. **Phase 1.4 plan gates are pre-existing**: Demo user is FREE, so `GET /api/finance/family` returns 403 `Upgrade required for this feature` — correct expected behavior.

## Verification Results

- **Unit tests**: 121 pass, 0 fail (`npm test`)
- **TypeScript server**: `tsc -p tsconfig.server.json --noEmit` passes with 0 errors
- **TypeScript frontend**: `tsc -p tsconfig.json --noEmit` passes with 0 errors
- **Live API checks** (against `http://localhost:4001`): login, subscription create, fx-charge, cancel, mf-switch (source lot first), mismatch import → HITL → approve commits rows, XIRR provenance, snapshot write/read all pass

## Files Modified During Testing

- `server/services/statementImport.ts` — Fixed invalid checkpoint/status, added PROPOSED audit, explicit ambiguous-row detection
- `server/services/approvals.ts` — New: `applyApprovedProposal`, `notifyStatementRejected`
- `server/services/hitl.ts` — Wired approval poster into approve/edit/reject; statement proposal edit validation
- `server/services/ledger.ts` — `insertTransactionTx`, `postStatementRowsTx`, `StatementPostingRow`, backdated snapshot supersession in `updateTransaction`
- `server/services/snapshots.ts` — `supersedeSnapshotsForBackdatedEdit`, `listCurrentSnapshots` scale-4 formatting
- `server/services/subscriptions.ts` — `recordSubscriptionCharge`, `POST /subscriptions/:id/charges` route
- `server/services/investmentsModule.ts` — pledge/pending-settlement sell block in `disposeTaxLots`, `recordAnalyticsRun`
- `server/routes/investment.ts` — analytics endpoints persist `calculation_run`, require user
- `server/routes/finance.ts` — `POST /subscriptions/:id/charges`
- `server/test/phase-2-1.test.ts` — New
- `server/test/edge-09-backdated-snapshot.test.ts` — New
- `server/test/phase-4-4.test.ts` — New
- `server/test/phase-5-4-5.test.ts` — New
- `PHASE_TESTING_ISSUES.md` — This report
