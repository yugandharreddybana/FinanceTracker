# Sub-Phase 2.4 — Transfers and ATM

Read [the Phase 2 master prompt](PHASE_02_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 2.3 gate is verified.

## 1. Objective and scope

Implement internal transfers and ATM withdrawals (Edge Case 5): an internal transfer is asset-to-asset, an ATM withdrawal is asset-to-cash, neither is recorded as an expense, and any bank/ATM fee is booked as a separate expense line.

## 2. Repository entry points

Inspect `server/services/ledger.ts`, `server/routes/finance.ts`, `shared/money.ts`, and `src/components/`.

## 3. Database and migration

No new schema required if `JournalEntry` + `JournalLine` and `Account` already support `TRANSFER` / `ATM` source types; otherwise add only minimal additive metadata.

## 4. Deterministic behavior

For a transfer of `principal` from `sourceAccountId` to `destinationAccountId` (or Cash account for ATM) with optional `fee > 0`:
- Debit: Destination Asset (`principal`) + Fee Expense (`fee`, only if `fee > 0`)
- Credit: Source Asset (`principal + fee`)
Reject self-transfers (`sourceAccountId === destinationAccountId`), negative/zero `principal`, or negative `fee` with `400`.

## 5. API and validation

Add `POST /api/finance/transfers` (authenticated, CSRF-protected, Zod-validated) supporting `kind: "TRANSFER" | "ATM"`, `sourceAccountId`, `destinationAccountId` (optional for `ATM`, defaults to user's Cash account), `amount`, `fee` (optional, default `"0.0000"`), and `transactionDate`.

## 6. HITL and AI

No new AI write authority.

## 7. Frontend behavior

Provide a Transfer / ATM withdrawal form showing source account, destination (or Cash), amount, and optional fee, reflecting updated balances without inflating expense totals.

## 8. Required tests

Create `server/test/edge-05-transfers.test.ts` and `e2e/edge/edge-05-transfers.spec.ts` verifying:
- Asset-to-asset transfer leaves total net worth and expense totals unchanged
- ATM withdrawal moves balance from bank asset to cash asset
- Optional fee posts as a separate expense line while principal remains non-expense

## 9. Verification and sign-off

Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e -- e2e/edge/edge-05-transfers.spec.ts`.
