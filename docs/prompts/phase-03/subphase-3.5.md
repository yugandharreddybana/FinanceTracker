# Sub-Phase 3.5 — Rewards rules JSONB, fees, add-ons, cycle versioning

Read [the Phase 3 master prompt](PHASE_03_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 3.4 is verified.

## 1. Objective and scope

Implement reward rule versions (`reward_rule_versions` JSONB with effective dates), reward redemptions, annual fees, add-on cards (`card_addons`), and billing-cycle edits (Edge Case 4). Editing a billing cycle versions the cycle rather than rewriting posted journals.

## 2. Database and migration

Add `RewardRuleVersion` (`reward_rule_versions`) and `CardAddon` (`card_addons`) in `prisma/schema.prisma`.

## 3. Deterministic behavior

- **Reward redemption**: Debit `EXPENSE:REWARDS_REDEEMED` or `LIABILITY:CARD:<cardId>`, Credit `INCOME:REWARDS`.
- **Annual fee**: Debit `EXPENSE:CARD_ANNUAL_FEE`, Credit `LIABILITY:CARD:<cardId>`.
- **Cycle edit**: Create a new `CardCycle` version (`version + 1`) and mark the prior cycle `supersededById = newCycle.id` without modifying posted `JournalEntry` rows.

## 4. API and validation

Add `/api/finance/cards/:id/rewards`, `/api/finance/cards/:id/fees`, `/api/finance/cards/:id/addons`, and `PATCH /api/finance/cards/:id/cycles/:cycleId`.

## 5. Required tests

Create `server/test/edge-04-rewards-and-cycle.test.ts` and `e2e/edge/edge-04-rewards-cycle.spec.ts` verifying reward redemption, annual fee posting, add-on cards, and non-destructive cycle versioning.
