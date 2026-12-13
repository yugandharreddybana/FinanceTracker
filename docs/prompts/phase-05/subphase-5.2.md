# Sub-Phase 5.2 — FIFO lots and corporate actions

Read [the Phase 5 master prompt](PHASE_05_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md).

## 1. Objective and scope
Implement `tax_lots`, `lot_disposals`, and `corporate_actions` (Edge Case 12): bonus, split, and merger rewrite lot quantities at scale 6; disposal consumes oldest open lot first (FIFO).

## 2. Required tests
Create `server/test/edge-12-fifo-corporate-actions.test.ts` and `e2e/edge/edge-12-fifo.spec.ts`.
