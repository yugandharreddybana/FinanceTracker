# Sub-Phase 1.2 — Balanced journal and transaction backfill

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 1.1 gate is verified. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Verify the existing ledger, complete historical backfill coverage, and fix posting paths that fail the journal invariants. Leave snapshot writing for 2.5.

## 2. Repository entry points

Inspect `server/services/ledger.ts`, `server/routes/finance.ts`, `prisma/schema.prisma`, `prisma/migrations/20251212180001_journal_and_snapshots/migration.sql`, and `server/test/api.test.ts`. Reuse `postTransactionJournal`, `reverseEntry`, and `backfillJournalEntries`.

## 3. Database and migration

Verify the existing tables, deferred `trg_journal_balanced`, and unique partial index for current originals. Add forward SQL only for gaps. Exercise an explicit, authenticated-by-operator backfill workflow on disposable data. Reuse the current calculation-writing and supersession paths. Verify them before changing the posting implementation. Report processed, skipped and failed rows and compare per-user source counts and debit/credit totals. Existing accounts' opening balances remain checkpoints. Rerunning the backfill must leave the journal unchanged.

Backfill eligible source rows atomically within the chosen batch boundary. Compare original-entry counts against eligible sources before committing. Record null/zero amounts, unknown transaction types, and invalid dates in `migration_reports`. Prefer `transaction_date`, then parse the legacy `date` as ISO `YYYY-MM-DD`. Report unresolved dates instead of substituting the current time. Preserve row IDs and honor existing deletion status.

Keep the snapshot table available and empty by default. Phase 2.5 owns snapshot writes. Document a recovery procedure that preserves unrelated journal sources and reconciles the transaction projection before manual rollback.

## 4. Deterministic behavior

Map expense to expense debit and bank asset credit, income to bank asset debit and income credit. Reuse the existing category, link and suspense account mapping. Each line has a positive scale-4 decimal amount and uses the entry currency. Reject empty or unbalanced postings before persistence with 400 `Journal entry has no lines` or `Journal entry is not balanced`. Keep the deferred SQL check at commit for defense in depth. Reverse by swapping sides and preserving the historical lines. Verify projection, journal, and balance change together in one Prisma transaction. Cover create, edit, delete, bulk, recategorisation, and sync, including failures and retries.

For each posting, including backfill, persist a linked calculation with domain `journal_post`, formula version `journal_post_v1`, and result JSON containing string `debit`, string `credit`, and `formula`. Use a `calc_journal_post_<yyyyMMdd>_<8 hex>` ID and persist provenance in the same transaction. Extend the Prisma model forward if required and preserve existing posted entry IDs and hashes. Hash new entries deterministically using UTF-8 and canonical, line-number-ordered scale-4 amounts. Retain superseded originals, their reversal references, and their original source metadata. Use `TRANSACTION_REVERSAL` with `source_id` and `reversal_of` pointing to the original. Mark the prior original `TRANSACTION_SUPERSEDED` on edit or delete. On edit post a fresh `TRANSACTION` original atomically. Keep the existing transaction deletion behavior. Use `abs(amount)` with half-even scale 4, require an owned bank ID or use `ASSET:BANK:SUSPENSE`, use `UNCATEGORIZED` for an empty category, and fall back to `INR` unless currency matches `^[A-Z]{3}$`. Accept only income and expense as backfill postings.

## 5. API and validation

Preserve `GET /api/finance/journal` and `GET /api/finance/journal/:id` as owner-scoped reads with existing envelopes and bounded lists. Keep decimal amounts as strings. Preserve same-key retry semantics for `X-Idempotency-Key` on transaction creation. Verify a retry cannot post a second original. Foreign journal IDs return 404.

The current list has a hard cap of 200. Implement the original optional `limit` contract with default 50 and accepted integers from 1 to 200. Invalid values return 400 `{ "error": "limit must be 1..200" }`. Keep `{ entries }` and newest entry date first. Use `assertId` for journal IDs and return `{ "error": "Journal entry not found" }` for an absent or foreign entry. Preserve IDs, dates, source, memo, currency, content hash, calculation ID, reversal link, and line number, side, account code, amount and currency in the journal DTOs.

## 6. HITL and AI

Keep AI and MCP behavior as-is in this gate. Persist calculation IDs for future citations. Any transaction mutation continues through the existing transaction service.

## 7. Frontend behavior

Preserve transaction views and IDs. Keep this gate focused on backend parity and the existing flows.

## 8. Required tests

On PostgreSQL exercise balanced commit, unbalanced and mixed-currency rejection, rollback of projection on posting failure, concurrent retry, reversal, and two identical backfill runs. Verify legacy rows, zero amounts, and isolation between users.

Test a balanced two-line and three-line entry, a one-unit-of-scale imbalance, mixed currency, empty lines, zero and negative amounts. Run the core money Playwright journeys when the local database is available.

## 9. Verification and sign-off

Run `npm run db:migrate` on disposable PostgreSQL, `npm run lint`, `npm test`, and `npm run test:e2e -- e2e/dashboard.spec.ts`. Record journal totals, source coverage, skips, and the second-run result.
