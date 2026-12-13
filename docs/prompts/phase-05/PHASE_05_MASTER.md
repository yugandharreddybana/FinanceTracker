# Phase 5 Master Prompt

Implement Module B (Investments, Market Data, FIFO Tax Lots, Corporate Actions, MF Orders, T+1 Settlement, Pledges, and XIRR) as described in [the master build plan](../../MASTER_BUILD_PLAN.md). Start only after the Phase 4 gate is verified.

| Order | Prompt | Gate |
|---|---|---|
| 5.1 | [MarketDataProvider & AMFI/Kite](subphase-5.1.md) | `instrument_prices` (NAV scale 6), AMFI/Kite provider, staleness badge |
| 5.2 | [FIFO lots & corporate actions](subphase-5.2.md) | `tax_lots`, `lot_disposals`, `corporate_actions` (scale 6 qty) |
| 5.3 | [Dividends, switch, STP, SWP](subphase-5.3.md) | `mf_orders`, dividend income, switch disposal+purchase, STP/SWP |
| 5.4 | [T+1 settlement & pledges](subphase-5.4.md) | `settlement_instructions` (`PENDING_SETTLEMENT`), `pledges` sell-block |
| 5.5 | [XIRR, MF overlap, SIP step-up](subphase-5.5.md) | Newton-Raphson XIRR & analytics persisted via `calculation_runs` |
