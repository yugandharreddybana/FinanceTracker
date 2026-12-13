# Sub-Phase 3.4 — Card EMI and no-cost EMI

Read [the Phase 3 master prompt](PHASE_03_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 3.3 is verified.

## 1. Objective and scope

Implement credit card EMI and no-cost EMI (Edge Case 3): the card's credit limit remains blocked by the outstanding principal, and a no-cost EMI subsidy is recorded as a separate income/discount line rather than a fake 0% interest rate.

## 2. Database and migration

Add `CardEmi` (`card_emis`) with `cardId`, `principal`, `outstandingPrincipal`, `interestRate`, `tenureMonths`, `isNoCost`, `subsidyAmount`, `monthlyInstallment`, and `journalEntryId`.

## 3. Deterministic behavior

- Available credit limit = `creditLimit - unbilled - billed - outstandingPrincipal`.
- For `isNoCost: true` with `subsidyAmount > 0`: post `subsidyAmount` as a separate `INCOME:NO_COST_EMI_SUBSIDY` credit line alongside the EMI liability/principal conversion.

## 4. API and validation

Add `POST /api/finance/cards/:id/emis` and `GET /api/finance/cards/:id/emis`.

## 5. Required tests

Create `server/test/edge-03-card-emi.test.ts` and `e2e/edge/edge-03-card-emi.spec.ts` verifying blocked principal limit and separate no-cost subsidy line.
