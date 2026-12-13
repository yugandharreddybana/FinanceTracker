# Sub-Phase 5.1 — MarketDataProvider, AMFI NAV, Kite session, staleness badge

Read [the Phase 5 master prompt](PHASE_05_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md).

## 1. Objective and scope
Add `instrument_prices` (NAV at scale 6), AMFI NAV parser, Kite session/morning re-auth status, and staleness badge, removing `NSE_MOCK` from production.

## 2. API and validation
Add `GET /api/investment/nav/:schemeCode` and `POST /api/investment/prices/refresh`. Return `503` in production when unconfigured.
