# Sub-Phase 4.5 — Failed UPI auto-reversal and merchant refund

Read [the Phase 4 master prompt](PHASE_04_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 4.4 is verified.

## 1. Objective and scope

Implement failed UPI auto-reversal and post-success merchant refund (Edge Case 7), plus C11 `MANUAL_AFA_REQUIRED` enforcement on payment mandates. Failure posts a reversing journal pair; a refund after success is a new `JournalEntry`, not a deleted purchase.

## 2. Deterministic behavior

- **Failed UPI auto-reversal**: Post a reversing `JournalEntry` (`UPI_AUTO_REVERSAL`) crediting `EXPENSE` / debiting `ASSET` for the exact failed amount.
- **Post-success merchant refund**: Post a new `JournalEntry` (`UPI_MERCHANT_REFUND`) without deleting the original purchase.
- **Mandate check**: Enforce C11 thresholds (`MANUAL_AFA_REQUIRED` flag) on mandate-backed payments.

## 3. API and validation

Add `POST /api/finance/upi/reverse` and `POST /api/finance/upi/refund`.

## 4. Required tests

Create `server/test/edge-07-upi-reversal.test.ts` and `e2e/edge/edge-07-upi-reversal.spec.ts` verifying reversing pair on failure, new entry on post-success refund, and `MANUAL_AFA_REQUIRED` enforcement.
