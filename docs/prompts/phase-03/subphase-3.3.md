# Sub-Phase 3.3 — Three RBI refund scenarios

Read [the Phase 3 master prompt](PHASE_03_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 3.2 is verified.

## 1. Objective and scope

Implement the three RBI credit card refund paths (Edge Case 2): `MERCHANT_REVERSAL`, `ISSUER_CHARGEBACK`, and `PARTIAL`. Each path posts its own balanced `JournalEntry` rather than deleting the original purchase.

## 2. Database and migration

Add `CardRefund` (`card_refunds`) with `cardId`, `originalEntryId`, `scenario` (`MERCHANT_REVERSAL | ISSUER_CHARGEBACK | PARTIAL`), `amount`, and `journalEntryId`.

## 3. Deterministic behavior

- `MERCHANT_REVERSAL`: Debit `LIABILITY:CARD:<cardId>`, Credit `EXPENSE:<category>` for full purchase amount.
- `ISSUER_CHARGEBACK`: Debit `LIABILITY:CARD:<cardId>`, Credit `ASSET:DISPUTE_RECEIVABLE` (or `INCOME:CHARGEBACK_RECOVERY`) for disputed amount.
- `PARTIAL`: Debit `LIABILITY:CARD:<cardId>`, Credit `EXPENSE:<category>` for `refundAmount <= originalAmount`. Reject `refundAmount > originalAmount` with `400`.

## 4. API and validation

Add `POST /api/finance/cards/:id/refunds` and `GET /api/finance/cards/:id/refunds`.

## 5. Required tests

Create `server/test/edge-02-card-refunds.test.ts` and `e2e/edge/edge-02-card-refunds.spec.ts` verifying all three refund paths preserve the original purchase journal and reject over-refunds.
