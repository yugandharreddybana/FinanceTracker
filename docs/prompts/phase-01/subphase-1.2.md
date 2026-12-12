# Sub-Phase 1.2 — Balanced journal and transaction backfill

**Depends on:** Sub-Phase 1.1 signed off. Money columns are `NUMERIC(18,4)`. JSON money is a string.
**Flyway:** `V16__journal_and_snapshots.sql`
**Does not start:** CSRF, vault, HITL inbox, statement PDF import, net-worth snapshot writer.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Add `ledger_accounts`, `journal_entries`, `journal_lines`, `calculation_runs`, `net_worth_snapshots`, and a deferred trigger that rejects an unbalanced entry at commit.
- Backfill one balanced entry per existing `transactions` row. Do not journal `bank_accounts.balance` (that would double count).
- Route `TransactionService` create, update, and delete through the journal in the same database transaction.
- Update posts a reversal plus a new entry. Delete posts a reversal and keeps the transaction soft-delete behavior already in the service. If delete is hard today, do not change that policy: still post the reversal, and do not add a new soft-delete column.
- Expose read-only `GET /api/finance/journal` and `GET /api/finance/journal/{id}` through the existing proxy.
- Store `calculation_runs` for each posting with domain `journal_post` and formula version `journal_post_v1`.

### Out of scope

- Statement SHA-256 import (`statement_imports` is Phase 2.1).
- Writing `net_worth_snapshots` rows (table only; writer is Phase 2.5, edge 9).
- Transfers, splits, payslips (edges 5, 6, 8).
- Changing AI routes.
- Rebuilding the transactions UI beyond showing that a save still works and amounts stay strings.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `backend/src/main/java/com/financetracker/service/TransactionService.java`
- `backend/src/main/java/com/financetracker/controller/TransactionController.java`
- `backend/src/main/java/com/financetracker/model/Transaction.java` (idempotency key, `uq_tx_idempotency`)
- `backend/src/main/java/com/financetracker/repository/TransactionRepository.java`
- `backend/src/main/resources/db/migration/V2__audit_idempotency_budget_period.sql` (rule style to copy for nothing in this phase; audit rules stay)
- `server/routes/finance.ts` (`proxyToBackend`, `ID_PATTERN`)
- `packages/frontend/src/services/api.ts` (idempotency header `X-Idempotency-Key`)
- `docs/MASTER_BUILD_PLAN.md` section 3.2

### Modify

- `TransactionService.java` so create, update, and delete call `JournalService` before commit.
- `server/routes/finance.ts` with two proxy lines for the GET journal routes. No logic in the proxy.

### Create

- `backend/src/main/resources/db/migration/V16__journal_and_snapshots.sql`
- `backend/src/main/java/com/financetracker/ledger/LedgerAccount.java`
- `backend/src/main/java/com/financetracker/ledger/JournalEntry.java`
- `backend/src/main/java/com/financetracker/ledger/JournalLine.java`
- `backend/src/main/java/com/financetracker/ledger/CalculationRun.java`
- `backend/src/main/java/com/financetracker/ledger/NetWorthSnapshot.java` (entity only, no writer)
- `backend/src/main/java/com/financetracker/ledger/JournalService.java`
- `backend/src/main/java/com/financetracker/ledger/CalculationService.java`
- `backend/src/main/java/com/financetracker/ledger/LedgerAccountService.java`
- `backend/src/main/java/com/financetracker/controller/JournalController.java`
- `backend/src/test/java/com/financetracker/ledger/JournalBalanceTest.java`
- `backend/src/test/java/com/financetracker/ledger/TransactionBackfillTest.java` (PostgreSQL only, enabled in 1.5; the class exists now and is skipped when the integration profile is off, with a JUnit `@EnabledIfEnvironmentVariable(named = "FT_PG_TEST", matches = "true")`)

Entities live in package `ledger` so they are not mixed into the single-entry `model` package. Table names are the ones in section 3. JPA `schema = "finance_app"`.

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

Use the DDL in `docs/MASTER_BUILD_PLAN.md` section 3.2 and section 3.6 (`net_worth_snapshots` included). Add the trigger:

```sql
CREATE OR REPLACE FUNCTION finance_app.enforce_journal_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    target TEXT;
    debit_sum NUMERIC(18,4);
    credit_sum NUMERIC(18,4);
    entry_currency CHAR(3);
    line_currency_count INTEGER;
BEGIN
    target := COALESCE(NEW.entry_id, OLD.entry_id);
    SELECT currency INTO entry_currency
    FROM finance_app.journal_entries WHERE id = target;
    SELECT COALESCE(sum(amount), 0) INTO debit_sum
    FROM finance_app.journal_lines
    WHERE entry_id = target AND side = 'DEBIT';
    SELECT COALESCE(sum(amount), 0) INTO credit_sum
    FROM finance_app.journal_lines
    WHERE entry_id = target AND side = 'CREDIT';
    SELECT count(DISTINCT currency) INTO line_currency_count
    FROM finance_app.journal_lines WHERE entry_id = target;
    IF debit_sum IS DISTINCT FROM credit_sum OR line_currency_count > 1
       OR EXISTS (
            SELECT 1 FROM finance_app.journal_lines
            WHERE entry_id = target AND currency IS DISTINCT FROM entry_currency
       ) THEN
        RAISE EXCEPTION 'journal entry % is not balanced', target
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER trg_journal_balanced
AFTER INSERT OR UPDATE OR DELETE ON finance_app.journal_lines
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION finance_app.enforce_journal_balance();
```

An entry with zero lines fails the check (`0 = 0` would pass). Reject zero-line entries in `JournalService` before insert, with 400 `{ "error": "Journal entry has no lines" }`. Do not rely on `0 = 0` as a valid post.

Backfill SQL runs at the end of V16 inside the same Flyway transaction, implemented as a Java Flyway `JavaMigration` named `V16__JournalBackfill.java` in `backend/src/main/java/com/financetracker/migration/` if a pure SQL backfill cannot see category strings safely. Prefer one Java migration class that:

1. Selects all rows from `finance_app.transactions`.
2. For each row with `amount` null or zero, inserts a `migration_reports` item and skips.
3. For each other row, inserts the entry and two lines described in section 4.
4. Opens one `calculation_runs` row per entry.
5. After the loop, runs:

```sql
SELECT count(*) FROM finance_app.journal_entries WHERE source_type = 'TRANSACTION';
```

and compares it to the count of transactions that were not skipped. Mismatch raises, Flyway rolls back.

Idempotency: if `uq_journal_original` already contains `(user_id, 'TRANSACTION', transaction.id)`, skip that row. Re-running the Java migration on a repaired database must not duplicate. Flyway itself runs once; the skip is for a partially restored dump.

Manual rollback: allowed only when `journal_entries` rows are all `source_type = 'TRANSACTION'` and a report proves each transaction id has exactly one original entry whose credit total equals `abs(amount)`. Then `DROP TABLE` lines, entries, ledger accounts, calculation runs, snapshots, and `DROP FUNCTION`. If any other `source_type` exists, refuse. Do not put this drop in the Flyway directory.

`net_worth_snapshots` has no writer and no API in this sub-phase.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

Formula version `journal_post_v1`.

Let `amt = amount.abs().setScale(4, RoundingMode.HALF_EVEN)`. If `amt` is zero, skip.

Account codes, created on demand per user and currency:

| Code | Class | Name |
|---|---|---|
| `ASSET:BANK:<accountId or SUSPENSE>` | ASSET | Bank or cash suspense |
| `EXPENSE:<category or UNCATEGORIZED>` | EXPENSE | Expense category |
| `INCOME:<category or UNCATEGORIZED>` | INCOME | Income category |

`accountId` is the `transactions.account` string when it equals a `bank_accounts.id` for that user. Otherwise `SUSPENSE`. Do not create a bank row.

Expense (`type` equals `expense`, case insensitive):

- Line 1 DEBIT expense account `amt`
- Line 2 CREDIT asset account `amt`

Income:

- Line 1 DEBIT asset account `amt`
- Line 2 CREDIT income account `amt`

Any other `type`: write a migration report and skip. Do not guess.

Currency: `transactions.currency` if it matches `^[A-Z]{3}$`, else `INR`.

`entry_date`: `transaction_date` if present, else the legacy `date` column parsed as ISO `YYYY-MM-DD`. Unparseable date: skip and report.

`content_sha256`: SHA-256 hex of UTF-8

```
v1|userId|TRANSACTION|transactionId|entryDate|currency|1:DEBIT:code:amt|2:CREDIT:code:amt
```

with `amt` in plain scale-4 form.

`calculation_id`: `calc_journal_post_<yyyyMMdd>_<8 hex of random>` using `SecureRandom`. `result_json` is `{ "debit": "<amt>", "credit": "<amt>", "formula": "journal_post_v1" }`.

Update of amount, type, category, account, currency, or date:

1. `JournalService.reverse` the original `TRANSACTION` entry (swap sides, `reversal_of` set, new id, source_type `TRANSACTION_REVERSAL`, source_id = original entry id).
2. Post a new `TRANSACTION` entry. The unique index applies only where `reversal_of IS NULL`, so the new original must replace the unique key. Implement that by setting the old original's `source_type` to `TRANSACTION_SUPERSEDED` inside the same transaction before inserting the new original. Superseded rows stay. The unique partial index then allows the new `(user_id, TRANSACTION, transactionId)`.

Delete:

1. Reverse the current original.
2. Mark that original `TRANSACTION_SUPERSEDED`.
3. Perform the existing delete behavior.

`GET` transaction list behavior stays: same ids, merchants, string amounts.

Section 8 edges are not implemented. The two-line expense and income postings are the base those edges will reverse and extend. Edge 5 later replaces a subset of expense postings with asset-to-asset lines. Do not special-case ATM in this sub-phase.

Rounding: inputs already scale 4 from 1.1. `abs` then `setScale(4, HALF_EVEN)` is idempotent for those values.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

| Method | Path | Auth | Success | Errors |
|---|---|---|---|---|
| GET | `/api/finance/journal` | existing finance auth | `{ "entries": [ JournalEntryDto ] }` newest `entry_date` first, max 200 | 401 |
| GET | `/api/finance/journal/{id}` | owner only | entry plus `lines` | 401, 404 `{ "error": "Journal entry not found" }` |

`JournalEntryDto` fields: `id`, `entryDate`, `sourceType`, `sourceId`, `memo`, `currency`, `contentSha256`, `calculationId`, `reversalOf`, `lines`. Each line: `lineNo`, `side`, `accountCode`, `amount` (string scale 4), `currency`.

Spring mapping: `JournalController` at `/api/finance/journal`. Express:

```ts
router.get("/journal", (req, res) => proxyToBackend(req, res, "/journal"));
router.get("/journal/:id", (req, res) => {
  if (!requireValidId(req, res, req.params.id)) return;
  proxyToBackend(req, res, `/journal/${encodeURIComponent(req.params.id)}`);
});
```

Use the existing `requireValidId` and `ID_PATTERN` in `server/routes/finance.ts`. Journal ids you generate must match `^[A-Za-z0-9._-]{1,100}$`. Use `jrn_` + 22 url-safe chars.

No CSRF change yet. No SSRF. No Zod yet. Validate `id` with the existing pattern. Reject a query `limit` above 200 with 400 `{ "error": "limit must be 1..200" }`. Default limit 50.

Create and update transaction request bodies stay as they are after 1.1 (money strings). A failed balance trigger surfaces as 500 `{ "error": "Server Error" }` only if `JournalService` has a bug. The service must refuse to call the database with unequal lines and return 400 `{ "error": "Journal entry is not balanced" }` first.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

No queue writes. Posting is deterministic and user-initiated through the existing transaction UI, which is already an explicit save. That is not an AI action.

`calculationId` is the citation token later phases will show. Persist it. Do not send it to NVIDIA in this sub-phase.

Tier: not applicable. Do not auto-post from `server/routes/ai.ts`.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No new page. `TransactionsPage.tsx` keeps its layout, dark and light classes, and `PageStates` empty and error blocks.

After a successful create, the new row shows the same merchant and the formatted string amount. Do not add a journal browser in this sub-phase (the API exists for tests and for Phase 2). Adding a button that does nothing is forbidden.

If the save fails with `Journal entry is not balanced`, show the existing error banner with that `error` string. One loader: the page's current pending flag. Do not add a second spinner.

Copy: no em dash.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit (`JournalBalanceTest`, no database)

Build an in-memory line list and call a package-visible `JournalService.balanced(lines, currency)` used by the service before insert.

- Two lines, debit `10.0000`, credit `10.0000`, same currency: true.
- Debit `10.0000`, credit `9.9999`: false.
- Three lines that sum equal: true.
- Mixed currencies: false.
- Empty: false.
- Amount `0.0000` or negative: false (the checker rejects non-positive amounts).

### Property

200 random expense amounts at scale 4. For each, the two generated lines have equal amounts and opposite sides. The checker returns true. Shaving `0.0001` from the credit line returns false.

### PostgreSQL

`TransactionBackfillTest` runs only when `FT_PG_TEST=true`. Phase 1.5 turns that on in CI. The test inserts two transactions (one income, one expense) into a migrated database, loads the entry, and asserts debits equal credits. It also inserts unbalanced lines with deferred constraints and expects commit to fail.

If `FT_PG_TEST` is unset, the test is skipped and the sign-off says so. Do not point it at H2.

### HTTP fixtures

None.

### Playwright

Existing `e2e/comprehensive/depth-core-money-pages.spec.ts` if the stack is up. Otherwise skip with a written reason. Do not add a mock server inside the Vite app.

Manual API check when the stack is up:

```bash
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:4001/api/finance/journal
```

Amounts in the JSON are strings. `entries` may be empty only when the user has no transactions.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd backend && mvn -B test -Dtest=JournalBalanceTest,MoneyStringsTest
cd server && npx tsc --noEmit
npm run lint -w packages/frontend
```

Checklist:

- [ ] V16 applied on a PostgreSQL database you can reach, or explicitly recorded as not applied because no database was available. The SQL file is still complete.
- [ ] Trigger is `DEFERRABLE INITIALLY DEFERRED`.
- [ ] Backfill does not read `bank_accounts.balance` into the journal.
- [ ] `sum(debits) = sum(credits)` for every backfilled entry (SQL in the migration raises otherwise).
- [ ] Update reverses and supersedes. Old lines remain.
- [ ] `GET /api/finance/transactions` still returns the same ids.
- [ ] Express journal routes are pure proxies.
- [ ] `net_worth_snapshots` has zero rows and no public POST.
- [ ] No AI file changed.
- [ ] No new runtime mock.

Stop. Wait for approval before Sub-Phase 1.3.
