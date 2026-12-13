# Sub-Phase 4.3 — FX subscription charge, markup, 18% GST, mid-cycle cancel

Read [the Phase 4 master prompt](PHASE_04_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 4.2 is verified.

## 1. Objective and scope

Implement FX subscription charges and mid-cycle cancellations (Edge Case 11): store FX rate at scale 6, INR amount at scale 4, card forex markup and 18% GST on markup as separate journal lines, and prorate mid-cycle cancellations using `HALF_EVEN`.

## 2. Deterministic behavior

- `inrBase = roundScale4(fxAmount * fxRate)`
- `markup = roundScale4(inrBase * markupRate)`
- `gstOnMarkup = roundScale4(markup * 0.18)`
- Post separate `EXPENSE:SUBSCRIPTION`, `EXPENSE:FOREX_MARKUP`, and `EXPENSE:GST_ON_FOREX` debit lines against the payment account credit.
- Mid-cycle cancel: `proratedRefund = roundHalfEvenScale4(totalPaid * remainingDays / totalDays)`.

## 3. API and validation

Add `POST /api/finance/subscriptions/:id/fx-charge` and `POST /api/finance/subscriptions/:id/cancel`.

## 4. Required tests

Create `server/test/edge-11-fx-subscription.test.ts` and `e2e/edge/edge-11-fx-subscription.spec.ts` verifying FX rate scale 6, INR scale 4, markup + 18% GST lines, and `HALF_EVEN` proration.
