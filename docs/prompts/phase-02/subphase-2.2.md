# Sub-Phase 2.2 — Payslip gross-to-net

Read [the Phase 2 master prompt](PHASE_02_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 2.1 gate is verified.

## 1. Objective and scope

Implement salary payslip gross-to-net accounting (Edge Case 8): payslip earning lines sum to gross pay, deduction lines (TDS, PF, professional tax, etc.) sum to `gross - net`, and net pay posts to the target bank asset account.

## 2. Repository entry points

Inspect `server/services/ledger.ts`, `server/routes/finance.ts`, `shared/money.ts`, and `src/components/`.

## 3. Database and migration

Add an additive migration if needed for `Payslip` / `PayslipLine` metadata, or link `JournalEntry` with `sourceType: "PAYSLIP"` and structured line metadata. Preserve all existing `Transaction` and `JournalEntry` rows.

## 4. Deterministic behavior

Enforce `SUM(earnings) === gross`, `SUM(deductions) === gross - net`, and `net > 0` at scale 4 using `Decimal`. Post a single balanced `JournalEntry` where:
- Debits: Bank asset (`net`) + Deduction expense/tax/asset lines (`gross - net`)
- Credits: Salary income (`gross`)
Reject unbalanced payslips with `400` before any database write.

## 5. API and validation

Add `POST /api/finance/payslips` (authenticated, CSRF-protected, Zod-validated) returning `201` with the created `JournalEntry` and scale-4 summary. Add `GET /api/finance/payslips` for owner-scoped history.

## 6. HITL and AI

If AI-assisted payslip extraction is used, it only proposes draft earning/deduction lines for user review; deterministic validation and posting remain in `server/services/ledger.ts`.

## 7. Frontend behavior

Provide a payslip entry/review form showing live `gross`, `totalDeductions`, and `net` at scale 4, preventing submission when `gross - deductions !== net`.

## 8. Required tests

Create `server/test/edge-08-payslip.test.ts` and `e2e/edge/edge-08-payslip.spec.ts` verifying:
- `SUM(earnings) === gross`, `SUM(deductions) === gross - net`, and `net` posted to bank asset
- Unbalanced payslip rejection (`400`) with zero journal rows written

## 9. Verification and sign-off

Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e -- e2e/edge/edge-08-payslip.spec.ts`.
