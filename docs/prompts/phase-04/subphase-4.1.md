# Sub-Phase 4.1 — Migrate recurring_payments into subscriptions

Read [the Phase 4 master prompt](PHASE_04_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md).

## 1. Objective and scope

Create the `subscriptions` and `subscription_charges` models and migrate existing `recurring_payments` rows into `subscriptions` with zero data loss (preserving IDs and amounts at scale 4).

## 2. Database and migration

Add `Subscription` (`subscriptions`) and `SubscriptionCharge` (`subscription_charges`) in `prisma/schema.prisma`. Copy existing `recurring_payments` rows into `subscriptions` idempotently.

## 3. API and validation

Add `/api/finance/subscriptions` (GET, POST, PATCH) and `/api/finance/subscriptions/migrate` (POST), authenticated, CSRF-protected, and Zod-validated.

## 4. Required tests

Verify zero-loss migration parity from `recurring_payments` to `subscriptions` and scale-4 amount preservation.
