# Sub-Phase 5.3 — Dividends, switch, STP, SWP

Read [the Phase 5 master prompt](PHASE_05_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md).

## 1. Objective and scope
Implement `mf_orders` (Edge Case 13): dividend is booked as `INCOME:DIVIDEND`; switch is a disposal plus a purchase at the same NAV timestamp; STP/SWP are scheduled orders, not one blended lot.

## 2. Required tests
Create `server/test/edge-13-dividend-and-switch.test.ts` and `e2e/edge/edge-13-mf-orders.spec.ts`.
