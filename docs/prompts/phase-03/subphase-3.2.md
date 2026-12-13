# Sub-Phase 3.2 — Card bill settlement (FIFO MAD, TAD, unbilled, overpayment)

Read [the Phase 3 master prompt](PHASE_03_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 3.1 is verified.

## 1. Objective and scope

Implement credit card bill settlement (Edge Case 1): liability transfer from bank asset to card liability, applying cash in strict FIFO order: `MAD` -> `TAD` -> `unbilled` -> `overpayment`. Emit an alert if a payment is less than `TAD` (forfeiting interest-free days).

## 2. Database and migration

Add `CardSettlement` (`card_settlements`) tracking `cardId`, `sourceAccountId`, `amount`, `appliedToMad`, `appliedToTad`, `appliedToUnbilled`, `overpayment`, `forfeitsInterestFree`, and `journalEntryId`.

## 3. Deterministic behavior

Given `paymentAmount > 0` at scale 4:
1. Apply up to remaining `MAD`
2. Apply remaining up to remaining `TAD - MAD`
3. Apply remaining up to `unbilled`
4. Any remainder becomes `overpayment`
Post a balanced `JournalEntry` (`CARD_SETTLEMENT`): Debit `LIABILITY:CARD:<cardId>`, Credit `ASSET:<sourceAccountId>`.

## 4. API and validation

Add `POST /api/finance/cards/:id/settle` and `GET /api/finance/cards/:id/settlements`.

## 5. Required tests

Create `server/test/edge-01-card-settlement.test.ts` and `e2e/edge/edge-01-card-settlement.spec.ts` verifying FIFO allocation, overpayment handling, and interest-free forfeiture alert.
