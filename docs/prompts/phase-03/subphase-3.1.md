# Sub-Phase 3.1 — Card vault migrated from credit bank_accounts, cycles

Read [the Phase 3 master prompt](PHASE_03_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md).

## 1. Objective and scope

Create the `credit_cards` and `card_cycles` models, migrate existing credit-type `bank_accounts` rows into `credit_cards` with zero data loss (preserving IDs and liability links), and expose authenticated CRUD/read endpoints for cards and billing cycles.

## 2. Database and migration

Add `CreditCard` (`credit_cards`) and `CardCycle` (`card_cycles`: `mad`, `tad`, `dueDate`, `statementDate`, `status`, `version`, `supersededById`) in `prisma/schema.prisma` and an additive migration. Copy existing credit-type `bank_accounts` rows into `credit_cards` with the same `id`.

## 3. API and validation

Add `/api/finance/cards` (GET, POST, PATCH) and `/api/finance/cards/:id/cycles` (GET, POST), all authenticated, CSRF-protected, and Zod-validated with scale-4 decimal strings.

## 4. Required tests

Verify zero-loss migration parity between credit `bank_accounts` and `credit_cards`, and cycle creation with `mad <= tad`.
