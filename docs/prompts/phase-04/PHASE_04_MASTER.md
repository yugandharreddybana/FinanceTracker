# Phase 4 Master Prompt

Implement Module F (Subscriptions, Free-Trial Shield, E-Mandates, FX Subscriptions, Charge Matching, and UPI Reversals) as described in [the master build plan](../../MASTER_BUILD_PLAN.md). Start only after the Phase 3 gate is verified. Work on one sub-phase at a time from the repository root.

| Order | Prompt | Gate |
|---|---|---|
| 4.1 | [Migrate recurring_payments into subscriptions](subphase-4.1.md) | Zero-loss migration of `recurring_payments` into `subscriptions` |
| 4.2 | [Free-trial shield & e-mandate thresholds](subphase-4.2.md) | `free_trials` T-72h/T-24h alerts and `e_mandates` C11 thresholds |
| 4.3 | [FX subscription & mid-cycle cancel](subphase-4.3.md) | FX rate scale 6, INR scale 4, markup + 18% GST lines, `HALF_EVEN` proration |
| 4.4 | [Match charges to journal lines](subphase-4.4.md) | Hash matching `(merchant, amount, currency, date window)` -> `MATCHED` / `UNMATCHED` |
| 4.5 | [Failed UPI reversal & merchant refund](subphase-4.5.md) | Reversing pair on failure, new entry on post-success refund, `MANUAL_AFA_REQUIRED` |

## Shared Phase 4 Rules

- **C11 Mandate thresholds (frozen)**: General e-mandate > `15000.0000` INR, or insurance/MF/card mandate > `100000.0000` INR, is stored as `MANUAL_AFA_REQUIRED`. The app flags the row and does not collect AFA.
- **Scale-4 / Scale-6 decimal math**: INR amounts use scale 4; FX rates use scale 6 via `shared/money.ts`.
- **Balanced journals**: Every FX charge, markup, GST, proration, UPI reversal, and refund posts a balanced `JournalEntry` + `JournalLine` set in a single Prisma transaction.
