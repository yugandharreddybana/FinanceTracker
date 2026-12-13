# Sub-Phase 2.3 — Splits and reimbursements

Read [the Phase 2 master prompt](PHASE_02_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 2.2 gate is verified.

## 1. Objective and scope

Implement split bills and reimbursements (Edge Case 6): when the user pays a shared bill, the ledger books the payer's share as expense and the counterparty share(s) as a receivable asset; subsequent reimbursement receipts settle the receivable without distorting expense totals.

## 2. Repository entry points

Inspect `server/services/ledger.ts`, `server/routes/finance.ts`, `shared/money.ts`, and `src/components/`.

## 3. Database and migration

Add an additive migration if needed for `SplitExpense` / `SplitParticipant` tracking (or receivable sub-ledger metadata) linked to `JournalEntry` IDs so open receivables and partial/full settlements are queryable per user.

## 4. Deterministic behavior

When booking a split bill of `totalAmount` with `payerShare` and `receivableAmount` (`payerShare + receivableAmount === totalAmount` at scale 4):
- Debit: Expense (`payerShare`) + Receivable Asset (`receivableAmount`)
- Credit: Bank/Card Account (`totalAmount`)
When a reimbursement of `settleAmount` arrives:
- Debit: Bank/Cash Asset (`settleAmount`)
- Credit: Receivable Asset (`settleAmount`)
Net expense remains `payerShare`. Over-settlement beyond open receivable is rejected with `400`.

## 5. API and validation

Add `POST /api/finance/splits` (create split expense), `POST /api/finance/splits/:id/settle` (record reimbursement), and `GET /api/finance/splits` (list open and settled splits). All routes are authenticated, CSRF-protected, and Zod-validated.

## 6. HITL and AI

No new AI write authority. Any Smart Add split suggestion is reviewed by the user before calling `/api/finance/splits`.

## 7. Frontend behavior

Display split breakdown (payer share vs. receivable) and a "Settle / Record Reimbursement" action that updates open receivables in place.

## 8. Required tests

Create `server/test/edge-06-splits.test.ts` and `e2e/edge/edge-06-splits.spec.ts` verifying:
- Full payment books `payerShare` expense + `receivableAmount` receivable
- Reimbursement settles receivable and keeps net expense equal to `payerShare`
- Over-settlement is rejected with `400`

## 9. Verification and sign-off

Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e -- e2e/edge/edge-06-splits.spec.ts`.
