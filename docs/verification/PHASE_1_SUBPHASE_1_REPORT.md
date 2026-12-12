# Phase 1 Sub-Phase 1.1 sign-off

**Scope:** Money precision and decimal transport only. Sub-Phase 1.2 was not started.
**Spec:** `docs/prompts/phase-01/subphase-1.1.md`
**Date:** 2026-12-12

## Sign-off

Sub-Phase 1.1 is complete and ready for review.

- [x] V15 file exists and is the only new Flyway version.
- [x] `transactions.confidence` is still `NUMERIC(3,2)`.
- [x] Quantity migration aborts when significant scale is greater than 6. The SQL `RAISE` is present and was executed against PostgreSQL 16.
- [x] JPA precision matches section 3.
- [x] API emits money as JSON strings. Live `POST /api/finance/transactions` returns 400 `{ "error": "Money must be a decimal string" }` for a boolean amount and 400 `{ "error": "Amount exceeds NUMERIC(18,4)" }` for 15 integer digits. A decimal string and a JSON number token both pass Jackson and reach the existing account check.
- [x] `formatCurrency` no longer forces 0 fraction digits. It delegates to `formatMoney`.
- [x] `decimal.js` is the only new runtime dependency, and it is only in `packages/frontend/package.json`.
- [x] `server/` was not deleted and was not given new money logic.
- [x] `NVIDIA_MODEL` is still `meta/llama-3.3-70b-instruct`.
- [x] No journal table was created (`to_regclass('finance_app.journal_entries')` is null).
- [x] Frontend `tsc` is clean.
- [x] No `console.log` added.
- [x] Demo and login pages still build. `e2e/login.spec.ts` passed.

## Files changed

### Created

- `backend/src/main/resources/db/migration/V15__numeric_precision_and_extensions.sql`
- `backend/src/main/resources/db/rollback/V15_numeric_precision_down.sql` (not in the Flyway folder)
- `backend/src/main/java/com/financetracker/config/MoneyJacksonConfig.java`
- `backend/src/main/java/com/financetracker/money/MoneyStrings.java`
- `backend/src/main/java/com/financetracker/money/MoneyFormatException.java`
- `backend/src/main/java/com/financetracker/money/V15JsonMoneyRewriter.java`
- `backend/src/test/java/com/financetracker/precision/MoneyStringsTest.java`
- `packages/frontend/src/lib/money.ts`
- `packages/frontend/src/lib/money.node-test.ts`

### Modified

- JPA models: `BankAccount`, `Budget`, `IncomeSource`, `Investment`, `Loan`, `RecurringPayment`, `SavingsGoal`, `Transaction`, `DashboardSnapshot`
- `GlobalExceptionHandler` for the two money 400 bodies
- Frontend money fields in `types.ts`, `formatCurrency` / `formatAxisMoney`, `signedTransactionImpact`, finance context totals, and the pages that failed `tsc` after amounts became strings
- `packages/frontend/package.json` and `package-lock.json` (`decimal.js` ^10.6.0)

`server/` source was not modified.

## What the migration does

- Money columns widen from `NUMERIC(15,2)` to `NUMERIC(18,4)` with a count and `sum` checksum inside the same transaction. A mismatch raises `V15 checksum failed`.
- `bank_accounts.apr` and `loans.interest_rate` widen to `NUMERIC(9,6)`.
- `investments.quantity` moves to `NUMERIC(18,6)` only when `scale(trim_scale(quantity)) <= 6`. Otherwise the migration raises and Flyway rolls the transaction back. The positive minimum on `Investment.quantity` is `0.000001`, because `0.00000001` cannot survive half-even scale 6.
- `CREATE EXTENSION IF NOT EXISTS vector`. No embedding rows.
- `audit_logs.timestamp` becomes `timestamptz` when the column is still text.
- `transactions.confidence` is not altered.

`trim_scale` is required. On PostgreSQL 16, `NUMERIC(15,8)` stores trailing zeros, so `scale(1.50)` is 8 while `scale(trim_scale(1.50))` is 1. The raw `scale()` check in the prompt would abort every existing quantity, including values that fit scale 6. Measured before V15:

| id | quantity | scale() | scale(trim_scale()) |
|---|---|---|---|
| qty-trailing | 1.50000000 | 8 | 1 |
| qty-bad | 1.12345678 | 8 | 8 |

`MoneyStrings.quantityScaleExceeds` uses `stripTrailingZeros().scale() > 6`, the same rule. The unit test reads the migration file and asserts the `RAISE EXCEPTION` text is present.

The manual down script refuses when a widened money value no longer fits `NUMERIC(15,2)` (significant scale > 2 or absolute value >= 10^13). Quantity returns to `NUMERIC(15,8)` only when the integer part still fits that type. `vector` is dropped only when `document_chunks` does not exist.

## JSON money

- Field-scoped Jackson serializers write `BigDecimal` with `MoneyStrings.plain` (half-even, no exponent). Confidence is not annotated, so it stays a JSON number.
- Deserializer accepts a string via `new BigDecimal(text)` or a number token via `getDecimalValue()`. Other tokens throw `Money must be a decimal string`. Integer digits above the SQL precision throw `Amount exceeds NUMERIC(18,4)` (or the matching quantity/rate message).
- `ponytail:` numeric tokens stay accepted until Phase 2.1.
- `V15JsonMoneyRewriter` runs once on PostgreSQL, rewrites `loans.payments` (`amount`, `principal`, `interest`) and `recurring_payments.history` (`amount`) to scale-4 strings, and inserts `migration_reports` version `V15-json`. H2 skips it.

## Commands and results

### Frontend typecheck and production build

```
npm run lint -w packages/frontend
# tsc --noEmit, exit 0

npm run build -w packages/frontend
# vite build, exit 0
```

### decimal.js unit and property tests

```
cd packages/frontend && npx tsx --test src/lib/money.node-test.ts
# tests 4, pass 4, fail 0
# addMoney('0.1000','0.2000') === '0.3000'
# addMoney('0.10','0.20') === '0.3000'
# result is not String(0.1 + 0.2)
# 100 seeded pairs in [-1000000, 1000000]: addMoney(sum, negation) === '0.0000'
```

### Server typecheck and build

```
npm run build -w server
# tsc, exit 0
```

No server source diff.

### Java tests and jar

```
cd backend && mvn -B test
# Tests run: 16, Failures: 0, Errors: 0, Skipped: 0
# MoneyStringsTest: 6, Failures: 0
# BUILD SUCCESS

cd backend && mvn -B -DskipTests package
# BUILD SUCCESS
# backend/target/finance-tracker-backend-1.0.0.jar
```

`MoneyStringsTest` asserts:

- `1.00005` half-even to scale 4 is `1.0000` (kept digit 0 is even)
- `1.00015` half-even to scale 4 is `1.0002` (kept digit 1 is odd)
- `plain(1E+2, 4)` is `100.0000` and contains no exponent
- quantity `1.1234567` exceeds scale 6; `1.123456` and `1.50000000` do not
- the V15 file contains the abort `RAISE` and does not mention `confidence` or `journal`
- Jackson writes `{"amount":"1500.5000"}`, reads numeric `0.10` as `0.1000`, rounds `"1.00005"` to `1.0000`, and rejects `true` and `{}`

`DiagnosticTest` still starts on H2 with Flyway off. The rewriter sees a non-PostgreSQL product and returns. H2 was not used as a witness for `NUMERIC` widen.

### PostgreSQL 16

Cluster `16/main` on port 5432, database `ft`, user `ft`, with `postgresql-16-pgvector`.

Flyway Maven plugin 10.20.1 applied V1 through V14, then V15.

Abort, with `qty-bad` still present:

```
Migration of schema "finance_app" to version "15 - numeric precision and extensions" failed! Changes successfully rolled back.
ERROR: V15 abort: investments.quantity scale > 6 (example id qty-bad)
```

After deleting that row, V15 applied. `information_schema.columns`:

| table | column | precision | scale |
|---|---|---|---|
| transactions | amount | 18 | 4 |
| transactions | confidence | 3 | 2 |
| investments | quantity | 18 | 6 |
| bank_accounts | balance | 18 | 4 |
| bank_accounts | apr | 9 | 6 |
| loans | interest_rate | 9 | 6 |
| income_sources | amount | 18 | 4 |
| recurring_payments | amount | 18 | 4 |

Stored `10.10` became `10.1000`. Confidence stayed `0.95`. Extension `vector` is installed. `audit_logs.timestamp` is `timestamp with time zone`.

Down script inside a transaction changed `transactions.amount` to `numeric(15,2)`, then `ROLLBACK` restored `numeric(18,4)`.

Refuse path: setting amount to `1.2345` and running the down script raised `V15 rollback refused for transactions.amount (example id tx-precision)`. The connection aborted, and the stored amount remained `10.1000`.

Startup rewriter (`DDL_AUTO=none` for this boot only, see the note below) wrote:

```
id       version   report
V15-json V15-json  {"loans": 1, "recurring": 1}
```

`loans.payments` became `{"amount":"1.2500","principal":"1.0000","interest":"0.2500"}`. `recurring_payments.history` amount became `"12.9900"`.

Live API on `http://localhost:8081` with a system JWT:

| request amount | status | body |
|---|---|---|
| `true` | 400 | `{ "error": "Money must be a decimal string" }` |
| `"100000000000000.0000"` | 400 | `{ "error": "Amount exceeds NUMERIC(18,4)" }` |
| `"10.1000"` and `0.10` and `"1.00005"` | passed Jackson | existing account check, not a money parse error |

### Playwright

```
./node_modules/.bin/playwright test e2e/login.spec.ts e2e/dashboard.spec.ts --project=chromium
# 29 tests, 21 passed, 8 failed
```

All `e2e/login.spec.ts` tests passed, including the login page render and a successful credential login. The eight failures are in `e2e/dashboard.spec.ts`:

- Demo login did not reach `/app/dashboard` within 10 seconds (`Try Demo Account` stayed on `/login`) for the KPI beforeEach.
- Two tests navigate to hardcoded `http://localhost:5173/signup`. Vite in this repo is port 5174, so those navigations are `ERR_CONNECTION_REFUSED`.
- One cash-flow assertion found the income SVG path attached but not visible. The path is a flat baseline (`y=185`), which is what an empty month series draws. This environment did not have a seeded current-month ledger for that session.

No new journey was added. The app was not given an API mock.

### Hibernate validate note

Booting with `DDL_AUTO=validate` against this database stops before the JSON rewriter on a pre-existing mismatch: `recurring_payments.due_date` is `varchar` and the entity expects `date`. Sub-Phase 1.1 does not alter that column. The rewriter was confirmed with `DDL_AUTO=none` on the same migrated database. `application.properties` still defaults `DDL_AUTO` to `validate`.

## Edge cases verified

- Half-even: `1.00005` -> `1.0000`, `1.00015` -> `1.0002`
- Plain strings, never `1E+2`
- `0.1 + 0.2` is `0.3000` in decimal.js and is not the IEEE-754 sum
- Inverse property: 100 random scale-4 pairs, sum plus its negation is `0.0000`
- Quantity trailing zeros on `NUMERIC(15,8)` migrate; a 7th significant fractional digit aborts and rolls back
- Checksum widen preserves `10.10` as `10.1000`
- Confidence stays `NUMERIC(3,2)` and a JSON number
- Rollback fits `10.1000` back to `NUMERIC(15,2)` and refuses `1.2345`
- Boolean and object money tokens are 400; overflow past 14 integer digits is 400
- `0.0000` formats as a real zero, not a blank
- JPY display scale is 0; INR, USD, and EUR display scale is 2. Display rounding does not replace the stored string
