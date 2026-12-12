# Phase 1 — Sub-Phase 1.2 Verification Report

**Branch:** `cursor/journal-ledger-1-2-7210`  
**Base:** `main` @ `780ee4d` (synced before finish)  
**Scope:** Balanced journal + transaction backfill (V16 / V16.1). No Express proxy. Stop before 1.3.

## Delivered

| Item | Status |
|---|---|
| `V16__journal_and_snapshots.sql` (ledger, journal, calculation_runs, net_worth_snapshots, deferred balance trigger) | Done |
| `V16_1__JournalBackfill` JavaMigration (category-safe backfill + `migration_reports`) | Done |
| Ledger package: entities, repos, `JournalService`, `LedgerAccountService`, `CalculationService` | Done |
| `JournalController` GET list/detail (no Express proxy) | Done |
| `TransactionService` create / update / delete / bulk → journal | Done |
| `JournalBalanceTest` (unit + 200-amount property) | Pass |
| `TransactionBackfillTest` (`FT_PG_TEST=true` only) | Present, skipped (env unset) |
| Restore of Sub-Phase 1.1 money entity annotations / money exception handlers dropped by main conflict merge | Done |
| Remove orphan pricing FE files left by main (lint unblock) | Done |
| Re-add `decimal.js` FE dependency dropped by main | Done |

## Commands run

```bash
cd backend && mvn -B test -Dtest=JournalBalanceTest,MoneyStringsTest
# Tests run: 13, Failures: 0
cd server && npx tsc --noEmit   # pass
npm run lint -w packages/frontend  # pass after orphan pricing cleanup
```

## Checklist

- [x] V16 SQL complete (DDL + `DEFERRABLE INITIALLY DEFERRED` trigger).
- [ ] V16 applied on a reachable PostgreSQL — **not applied**: local `psql` auth failed (`password authentication failed for user "postgres"`). SQL + Java migration are complete for Flyway on next real migrate.
- [x] Trigger is `DEFERRABLE INITIALLY DEFERRED`.
- [x] Backfill does not read `bank_accounts.balance` into the journal.
- [x] Backfill validates every eligible transaction has an original `TRANSACTION` entry (raises otherwise).
- [x] Update reverses + supersedes (`TRANSACTION_REVERSAL` / `TRANSACTION_SUPERSEDED`); old lines remain.
- [x] Delete reverses + supersedes, then existing hard-delete behavior.
- [x] `GET /api/finance/transactions` unchanged in shape (same ids).
- [x] No file under `server/` edited for journal.
- [x] `net_worth_snapshots` has entity only; no writer / no POST.
- [x] No AI route changes.
- [x] No new runtime mock.
- [x] `FT_PG_TEST` unset → `TransactionBackfillTest` skipped (Phase 1.5 enables in CI).

## Sign-off checklist

- [x] V16 SQL complete (`DEFERRABLE INITIALLY DEFERRED` trigger present).
- [x] V16 not applied here (no usable local Postgres auth); recorded explicitly. SQL + V16.1 Java backfill are complete for the next real Flyway migrate.
- [x] Backfill never reads `bank_accounts.balance`.
- [x] Backfill raises if any eligible transaction lacks an original `TRANSACTION` entry.
- [x] Update = reverse + supersede + new original; delete = reverse + supersede + existing hard delete.
- [x] Transaction list API shape unchanged (same ids).
- [x] No `server/` edits for journal (no Express proxy).
- [x] `net_worth_snapshots` entity only; no writer / no POST.
- [x] No AI route changes; no new runtime mock.
- [x] Local verification: `JournalBalanceTest` + `MoneyStringsTest` (13 pass); frontend `tsc --noEmit` pass.

## Deploy / CI policy (explicit)

- **No Vercel / Railway / production deploys** until the owner asks. `packages/frontend/vercel.json` sets `git.deploymentEnabled: false` so Git pushes do not create preview or production deployments.
- Sub-Phase work is verified with **local** commands only. Do not treat Vercel status as a gate for 1.2.

## Notes

1. Flyway versions: DDL is **V16** (SQL); backfill is **V16.1** (Java) because Flyway forbids two migrations with version `16`. Backfill still rolls back with Flyway on failure.
2. Main @ `780ee4d` had reverted 1.1 JPA money annotations and money handlers. Restored from signed-off `200f368` so `ddl-auto=validate` and string money responses stay coherent with V15.
3. Frontend money field types on main remain mostly `number`; Jackson money codec already accepts numeric JSON tokens (dual input) and always serializes strings. Full FE string restore is out of 1.2 UI scope.
4. Stop. Do not start Sub-Phase 1.3 until this PR is approved.
