# Sub-Phase 4.2 — Free-trial shield T-72h and T-24h & e-mandate thresholds

Read [the Phase 4 master prompt](PHASE_04_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after 4.1 is verified.

## 1. Objective and scope

Implement `free_trials` (with T-72h and T-24h expiry alerts) and `e_mandates` with C11 mandate thresholds (`MANUAL_AFA_REQUIRED` when general limit > `15000.0000` INR or insurance/MF/card mandate > `100000.0000` INR).

## 2. Database and migration

Add `FreeTrial` (`free_trials`) and `EMandate` (`e_mandates`) models in `prisma/schema.prisma`.

## 3. Deterministic behavior

- Compute trial alert windows (`T_72H`, `T_24H`, `EXPIRED`, `OK`) deterministically from `trialEndsAt`.
- Evaluate `e_mandates` against C11 thresholds: flag `MANUAL_AFA_REQUIRED` when `category === "GENERAL"` and `maxAmount > 15000.0000`, or `category in ["INSURANCE", "MUTUAL_FUND", "CARD"]` and `maxAmount > 100000.0000`.

## 4. API and validation

Add `/api/finance/trials` (GET, POST) and `/api/finance/mandates` (GET, POST).

## 5. Required tests

Verify T-72h/T-24h alert classification and C11 `MANUAL_AFA_REQUIRED` flagging.
