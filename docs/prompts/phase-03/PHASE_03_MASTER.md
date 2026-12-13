# Phase 3 Master Prompt

Implement Module D (Credit Card Vault, Billing Cycles, FIFO Settlements, RBI Refunds, EMIs, and Rewards/Add-Ons) as described in [the master build plan](../../MASTER_BUILD_PLAN.md). Start only after the Phase 2 gate is verified. Work on one sub-phase at a time from the repository root.

| Order | Prompt | Gate |
|---|---|---|
| 3.1 | [Card vault and cycles](subphase-3.1.md) | Zero-loss migration from credit `bank_accounts` to `credit_cards` + `card_cycles` |
| 3.2 | [Card bill settlement (FIFO)](subphase-3.2.md) | Liability transfer, FIFO MAD -> TAD -> unbilled -> overpayment, interest-free alert |
| 3.3 | [Three RBI refund scenarios](subphase-3.3.md) | `MERCHANT_REVERSAL`, `ISSUER_CHARGEBACK`, `PARTIAL` with distinct journals |
| 3.4 | [Card EMI and no-cost EMI](subphase-3.4.md) | Blocked principal limit and separate no-cost subsidy income line |
| 3.5 | [Rewards, fees, add-ons, cycle versioning](subphase-3.5.md) | JSONB `reward_rule_versions`, annual fee, add-on cards, cycle versioning |

## Shared Phase 3 Rules

- **Zero-loss migration**: Copy each credit-type `bank_accounts` row into `credit_cards` with the same `id`, keeping the bank row as a liability link until Phase 3 tests prove balances match.
- **Scale-4 decimal math**: All card balances, MAD, TAD, unbilled, EMI principal, and reward values use `shared/money.ts` (`Decimal` at scale 4).
- **Balanced journals**: Every settlement, refund, EMI conversion, fee, and redemption posts a balanced `JournalEntry` + `JournalLine` set in a single Prisma transaction.
- **No AI write authority**: Keep `meta/llama-3.3-70b-instruct` unchanged; deterministic services own all card math.
