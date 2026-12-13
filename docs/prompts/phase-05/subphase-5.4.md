# Sub-Phase 5.4 — T+1 settlement and pledges

Read [the Phase 5 master prompt](PHASE_05_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md).

## 1. Objective and scope
Implement `settlement_instructions` and `pledges` (Edge Case 14): bought quantity is `PENDING_SETTLEMENT` until T+1; pledged quantity cannot be sold (`400`) while remaining in net worth.

## 2. Required tests
Create `server/test/edge-14-settlement-and-pledge.test.ts` and `e2e/edge/edge-14-pledge.spec.ts`.
