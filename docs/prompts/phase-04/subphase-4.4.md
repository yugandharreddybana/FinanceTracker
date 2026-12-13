# Sub-Phase 4.4 — Match subscription charges to journal lines

Read [the Phase 4 master prompt](PHASE_04_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 4.3 is verified.

## 1. Objective and scope

Implement deterministic subscription charge matching (Edge Case 10): match `subscription_charges` against ledger `JournalLine` / `Transaction` entries by deterministic hash `(merchant, amount, currency, date window)`. Unmatched charges remain `UNMATCHED`.

## 2. Deterministic behavior

Compute `matchHash = sha256(normalizedMerchant | scale4Amount | currency | dateWindowBucket)`. If a matching ledger entry exists within the date window, link `journalEntryId` and set `matchStatus = "MATCHED"`; otherwise keep `matchStatus = "UNMATCHED"`.

## 3. API and validation

Add `POST /api/finance/subscriptions/match-charges` and `GET /api/finance/subscriptions/:id/charges`.

## 4. Required tests

Create `server/test/edge-10-subscription-match.test.ts` and `e2e/edge/edge-10-subscription-match.spec.ts` verifying `MATCHED` vs `UNMATCHED` outcomes.
