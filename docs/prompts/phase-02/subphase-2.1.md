# Sub-Phase 2.1 — Statement and CSV import, SHA-256, reconciliation, HITL on mismatch

Read [the Phase 2 master prompt](PHASE_02_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the Phase 1.7 gate is verified.

## 1. Objective and scope

Implement bank/card statement and CSV import with SHA-256 file checksum deduplication, deterministic row parsing, reconciliation against existing ledger transactions, and HITL routing on any balance or row mismatch.

## 2. Repository entry points

Inspect `prisma/schema.prisma`, `server/services/ledger.ts`, `server/services/approvals.ts`, `server/routes/finance.ts`, `src/services/financeService.ts`, and `src/components/ApprovalsPage.tsx`.

## 3. Database and migration

Add an additive Prisma migration for `StatementImport` (id, userId, accountId, sha256, filename, rowCount, status, createdAt) with a unique constraint on `(userId, sha256)`. Re-uploading the same file for the same user must be rejected with `409 Conflict` or return the existing import record idempotently without duplicating transactions.

## 4. Deterministic behavior

Compute SHA-256 over raw uploaded bytes before parsing. Normalize all parsed amounts to scale-4 `Decimal` strings using `shared/money.ts`. Reconcile imported rows against existing transactions by `(accountId, transactionDate, amount, merchant/reference)`. If opening + net imported delta != closing balance (when provided), mark the import as `NEEDS_REVIEW` and create an `ApprovalAction` in the HITL queue.

## 5. API and validation

Add authenticated, CSRF-protected endpoints under `/api/finance/imports`:
- `POST /api/finance/imports/csv`: Bounded payload, Zod-validated, returns `201` on clean import, `409` on duplicate SHA-256, or `202` with `approvalId` when routed to HITL.
- `GET /api/finance/imports`: Owner-scoped list of statement imports.

## 6. HITL and AI

Any reconciliation mismatch or ambiguous duplicate creates a Tier 2 `ApprovalAction` (`STATEMENT_RECONCILIATION`) with before/after summary. Approving commits the staged rows atomically; rejecting leaves the ledger untouched.

## 7. Frontend behavior

Add statement/CSV import UI with upload progress, duplicate-checksum feedback, reconciliation summary, and a link to the Approvals inbox when HITL review is triggered.

## 8. Required tests

Create `server/test/edge-01-statement-import.test.ts` and `e2e/edge/edge-01-statement-import.spec.ts` covering:
- Duplicate SHA-256 rejection/idempotency
- Clean CSV import posting balanced `JournalEntry` rows
- Balance mismatch routing to `ApprovalAction` without posting to the ledger until approved

## 9. Verification and sign-off

Run `npm run db:generate`, `npm run db:migrate`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e -- e2e/edge/edge-01-statement-import.spec.ts`.
