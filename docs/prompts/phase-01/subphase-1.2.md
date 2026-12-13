# Sub-Phase 1.2 — Balanced journal and transaction backfill

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 1.1 gate is verified. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Verify the existing ledger, complete historical backfill coverage, and fix posting paths that fail the journal invariants. Leave snapshot writing for 2.5.

## 2. Repository entry points

Inspect `server/services/ledger.ts`, `server/routes/finance.ts`, `prisma/schema.prisma`, `prisma/migrations/20251212180001_journal_and_snapshots/migration.sql`, and `server/test/api.test.ts`. Reuse `postTransactionJournal`, `reverseEntry`, and `backfillJournalEntries`.

## 3. Database and migration

Verify the existing tables, deferred `trg_journal_balanced`, and unique partial index for current originals. Add forward SQL only for gaps. Exercise an explicit, authenticated-by-operator backfill workflow on disposable data. Report processed, skipped and failed rows and compare per-user source counts and debit/credit totals. Existing accounts' opening balances remain checkpoints. Rerunning the backfill must leave the journal unchanged.

Backfill eligible source rows atomically within the chosen batch boundary. Compare original-entry counts against eligible sources before committing. Record null/zero amounts, unknown transaction types, and invalid dates in `migration_reports`. Prefer `transaction_date`, then parse the legacy `date` as ISO `YYYY-MM-DD`. Report unresolved dates instead of substituting the current time. Preserve row IDs and honor existing deletion status.

Keep the snapshot table available and empty by default. Phase 2.5 owns snapshot writes. Document a recovery procedure that preserves unrelated journal sources and reconciles the transaction projection before manual rollback.

## 4. Deterministic behavior

Map expense to expense debit and bank asset credit, income to bank asset debit and income credit. Reuse the existing category, link and suspense account mapping. Each line has a positive scale-4 decimal amount and uses the entry currency. Reject empty or unbalanced postings. Reverse by swapping sides and preserving the historical lines. Verify projection, journal, and balance change together in one Prisma transaction. Cover create, edit, delete, bulk, recategorisation, and sync, including failures and retries.

For each posting, including backfill, persist a linked calculation with domain `journal_post`, formula version `journal_post_v1`, and result JSON containing string `debit`, string `credit`, and `formula`. Use a `calc_journal_post_<yyyyMMdd>_<8 hex>` ID and persist provenance in the same transaction. Extend the Prisma model forward if required and preserve existing posted entry IDs and hashes. Hash new entries deterministically using UTF-8 and canonical, line-number-ordered scale-4 amounts. Retain superseded originals, their reversal references, and their original source metadata.

## 5. API and validation

Preserve `GET /api/finance/journal` and `GET /api/finance/journal/:id` as owner-scoped reads with existing envelopes and bounded lists. Keep decimal amounts as strings. Preserve same-key retry semantics for `X-Idempotency-Key` on transaction creation. Verify a retry cannot post a second original. Foreign journal IDs return 404.

The original list contract calls for newest entry date first and at most 200 entries. Check the live list limit and align it without changing the established envelope. Preserve IDs, dates, source, memo, currency, content hash, calculation ID, reversal link, and line number, side, account code, amount and currency in the journal DTOs.

## 6. HITL and AI

AI and MCP may propose actions through the applicable gate. No new ledger authority is granted in this sub-phase.

## 7. Frontend behavior

Preserve transaction views and IDs. Keep this gate focused on backend parity and the existing flows.

## 8. Required tests

On PostgreSQL exercise balanced commit, unbalanced and mixed-currency rejection, rollback of projection on posting failure, concurrent retry, reversal, and two identical backfill runs. Verify legacy rows, zero amounts, and isolation between users.

Test a balanced two-line and three-line entry, a one-unit-of-scale imbalance, mixed currency, empty lines, zero and negative amounts. Run the core money Playwright journeys when the local database is available.

## 9. Verification and sign-off

Run `npm run db:migrate` on disposable PostgreSQL, `npm run lint`, `npm test`, and `npm run test:e2e -- e2e/dashboard.spec.ts`. Record journal totals, source coverage, skips, and the second-run result.
