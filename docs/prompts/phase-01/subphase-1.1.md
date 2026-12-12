# Sub-Phase 1.1 — Money precision and decimal transport

**Depends on:** Step 0 audit and blueprint. No earlier Phase 1 code.
**Flyway:** `V15__numeric_precision_and_extensions.sql`
**Does not start:** 1.2 journal, 1.3 CSRF, 1.4 HITL.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Widen existing money columns from `NUMERIC(15,2)` to `NUMERIC(18,4)` without changing stored values.
- Widen `bank_accounts.apr` and `loans.interest_rate` from `NUMERIC(5,2)` to `NUMERIC(9,6)`.
- Move `investments.quantity` from `NUMERIC(15,8)` to `NUMERIC(18,6)` only when every value already fits in scale 6. Abort otherwise.
- Enable the `vector` extension. Do not create embedding rows.
- Teach Jackson to write `BigDecimal` as a JSON string and to read money from a string or from a numeric token via `getDecimalValue()`.
- Change finance money fields in `packages/frontend/src/types.ts` from `number` to `string` and fix every TypeScript error that causes. Format and sum with `decimal.js`.
- Rewrite `loans.payments` and `recurring_payments.history` JSON numbers into scale-4 strings inside the same database transaction as V15.
- Align JPA `@Column(precision, scale)` with the new types.

### Out of scope

- Journal tables, backfill, HITL, CSRF, vault, refresh-session table.
- Changing `server/routes/ai.ts` or the NVIDIA model string.
- Next.js, TradingView, card vault, tax math.
- Dropping legacy `transactions.date`.
- Rounding quantities that do not fit scale 6. Stop and report the ids.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `backend/src/main/resources/db/migration/V1__baseline.sql` (column names, including `loans.monthlyemi`)
- `backend/src/main/resources/db/migration/V11__app_user_soft_delete_and_precision.sql` (`confidence` stays `NUMERIC(3,2)`)
- `backend/src/main/java/com/financetracker/model/BankAccount.java`
- `backend/src/main/java/com/financetracker/model/Budget.java`
- `backend/src/main/java/com/financetracker/model/IncomeSource.java`
- `backend/src/main/java/com/financetracker/model/Investment.java`
- `backend/src/main/java/com/financetracker/model/Loan.java`
- `backend/src/main/java/com/financetracker/model/RecurringPayment.java`
- `backend/src/main/java/com/financetracker/model/SavingsGoal.java`
- `backend/src/main/java/com/financetracker/model/Transaction.java`
- `backend/src/main/java/com/financetracker/model/AuditLog.java` (`Instant timestamp` vs V1 varchar)
- `backend/src/main/resources/application.properties` (`ddl-auto` stays `validate`)
- `packages/frontend/src/types.ts`
- `packages/frontend/src/lib/utils.ts` (`formatCurrency`, `formatAxisMoney`)
- `packages/frontend/src/lib/financeHelpers.ts`
- `packages/frontend/src/services/api.ts`
- `packages/frontend/src/context/FinanceContext.tsx`
- `packages/frontend/src/store/financeSlice.ts`
- `server/package.json` and `packages/frontend/package.json`

### Modify

- Each model file listed above: precision and scale only, plus a shared money serializer registration.
- `packages/frontend/src/types.ts` money fields listed in section 4.
- Every frontend file that then fails `tsc` because a money field is no longer `number`. Do not insert `as number` or `any`.
- `server/package.json` and `packages/frontend/package.json`: add `decimal.js`. Reason: nothing installed can do base-10 money math. Java already has `BigDecimal`, so the backend does not get `decimal.js`.

### Create

- `backend/src/main/resources/db/migration/V15__numeric_precision_and_extensions.sql`
- `backend/src/main/java/com/financetracker/config/MoneyJacksonConfig.java`
- `backend/src/main/java/com/financetracker/money/MoneyStrings.java`
- `packages/frontend/src/lib/money.ts`
- `backend/src/test/java/com/financetracker/precision/MoneyStringsTest.java`
- `packages/frontend/src/lib/money.test.ts` run by `node --test` after `tsx`, or a `node:test` file at `packages/frontend/src/lib/money.node-test.ts` that imports the compiled helpers. Do not add Vitest in this sub-phase. Phase 1.5 owns the runner consolidation. A `node:test` file that imports `decimal.js` directly and duplicates the one-line helpers is not acceptable. Export pure functions from `money.ts` and run them with `tsx --test`.

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

File: `backend/src/main/resources/db/migration/V15__numeric_precision_and_extensions.sql`.

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS finance_app.migration_reports (
    id          VARCHAR(64) PRIMARY KEY,
    version     VARCHAR(16) NOT NULL,
    report      JSONB NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
    rec RECORD;
    bad_id TEXT;
BEGIN
    SELECT i.id::text INTO bad_id
    FROM finance_app.investments i
    WHERE i.quantity IS NOT NULL
      AND scale(i.quantity) > 6
    LIMIT 1;
    IF bad_id IS NOT NULL THEN
        RAISE EXCEPTION 'V15 abort: investments.quantity scale > 6 (example id %)', bad_id;
    END IF;
END $$;

-- Money widen. sum at scale 4 must match.
DO $$
DECLARE
    stmts TEXT[] := ARRAY[
        'bank_accounts.balance',
        'bank_accounts.credit_limit',
        'bank_accounts.min_payment',
        'budgets.budget_limit',
        'budgets.spent',
        'budgets.rollover_amount',
        'budgets.per_transaction_limit',
        'income_sources.amount',
        'investments.average_price',
        'investments.current_price',
        'loans.total_amount',
        'loans.remaining_amount',
        'loans.monthlyemi',
        'recurring_payments.amount',
        'savings_goals.target',
        'savings_goals.current_amount',
        'transactions.amount'
    ];
    item TEXT;
    tbl TEXT;
    col TEXT;
    before_sum NUMERIC(18,4);
    after_sum NUMERIC(18,4);
    before_count BIGINT;
    after_count BIGINT;
BEGIN
    FOREACH item IN ARRAY stmts LOOP
        tbl := split_part(item, '.', 1);
        col := split_part(item, '.', 2);
        EXECUTE format('SELECT count(*), coalesce(sum(%I), 0)::numeric(18,4) FROM finance_app.%I', col, tbl)
            INTO before_count, before_sum;
        EXECUTE format(
            'ALTER TABLE finance_app.%I ALTER COLUMN %I TYPE numeric(18,4) USING %I::numeric(18,4)',
            tbl, col, col);
        EXECUTE format('SELECT count(*), coalesce(sum(%I), 0)::numeric(18,4) FROM finance_app.%I', col, tbl)
            INTO after_count, after_sum;
        IF before_count IS DISTINCT FROM after_count OR before_sum IS DISTINCT FROM after_sum THEN
            RAISE EXCEPTION 'V15 checksum failed for %.%', tbl, col;
        END IF;
    END LOOP;
END $$;

ALTER TABLE finance_app.bank_accounts
    ALTER COLUMN apr TYPE numeric(9,6) USING apr::numeric(9,6);
ALTER TABLE finance_app.loans
    ALTER COLUMN interest_rate TYPE numeric(9,6) USING interest_rate::numeric(9,6);
ALTER TABLE finance_app.investments
    ALTER COLUMN quantity TYPE numeric(18,6) USING quantity::numeric(18,6);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'finance_app'
          AND table_name = 'audit_logs'
          AND column_name = 'timestamp'
          AND data_type IN ('character varying', 'text')
    ) THEN
        ALTER TABLE finance_app.audit_logs
            ALTER COLUMN timestamp TYPE timestamptz
            USING NULLIF(timestamp::text, '')::timestamptz;
    END IF;
END $$;
```

JSONB rewrite (Java, same deployment, runs once, recorded in `migration_reports` with version `V15-json`):

- Walk `loans.payments` array elements `amount`, `principal`, `interest`.
- Walk `recurring_payments.history` array elements `amount`.
- Parse with `new BigDecimal(token)` only when the token is a JSON string or a JSON number's exact text. Reject `NaN` and non-finite values by aborting the transaction.
- Write back `MoneyStrings.plain(value, 4)`.
- If `report` already contains `V15-json` for this database, skip.

JPA column annotations after the migration:

| Entity | Field | precision | scale |
|---|---|---|---|
| `BankAccount` | balance, creditLimit, minPayment | 18 | 4 |
| `BankAccount` | apr | 9 | 6 |
| `Budget` | limit, spent, rolloverAmount, perTransactionLimit | 18 | 4 |
| `IncomeSource` | amount | 18 | 4 |
| `Investment` | quantity | 18 | 6 |
| `Investment` | averagePrice, currentPrice | 18 | 4 |
| `Loan` | totalAmount, remainingAmount, monthlyEMI | 18 | 4 |
| `Loan` | interestRate | 9 | 6 |
| `Loan.Payment` | amount, principal, interest | stored in JSON as strings | |
| `RecurringPayment` | amount | 18 | 4 |
| `SavingsGoal` | target, current | 18 | 4 |
| `Transaction` | amount | 18 | 4 |
| `Transaction` | confidence | 3 | 2 unchanged |

Manual rollback, only if every widened money value still fits in `NUMERIC(15,2)` (`scale <= 2` and absolute value `< 10^13`). Otherwise refuse. Reverse quantity to `NUMERIC(15,8)` is safe after a successful V15 because the abort guaranteed scale ≤ 6. Do not put the down script in the Flyway folder.

```sql
-- Manual rollback skeleton. Run only after the fit check.
ALTER TABLE finance_app.transactions
    ALTER COLUMN amount TYPE numeric(15,2) USING amount::numeric(15,2);
-- Repeat per column altered in V15. Then drop extension only if document_chunks does not exist.
```

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

`MoneyStrings.plain(BigDecimal value, int scale)`:

1. Null in, null out, except on a NOT NULL column path where the service already rejects null.
2. `value.setScale(scale, RoundingMode.HALF_EVEN).toPlainString()`.
3. Scale 4 for money, 6 for quantity and FX, 6 for percentage-point rates.

`money.ts` exports:

- `money(value: string): Decimal` using decimal.js precision 28 and `Decimal.set({ rounding: Decimal.ROUND_HALF_EVEN })` for that call.
- `addMoney(a: string, b: string): string` returns `plain` scale 4.
- `formatMoney(amount: string, currency: string): string` quantizes for display only: INR and USD and EUR scale 2, JPY scale 0, anything else scale 2. Then `Intl.NumberFormat`. The stored string is not replaced by the display string.

`formatCurrency` in `utils.ts` delegates to `formatMoney`. Delete the `maximumFractionDigits: 0` behavior for ledger amounts. Axis labels may abbreviate (`L`, `k`) but the abbreviation input is a decimal string, not a float sum.

`signedTransactionImpact` returns a scale-4 string: income is absolute value, expense is the negation, unknown type is `0.0000`.

No Section 8 edge case is implemented here. This sub-phase only makes their later formulas safe. Edge 12's quantity scale rule is why the abort exists.

Jackson:

- Serializer writes a JSON string.
- Deserializer: if the token is a string, `new BigDecimal(text)`. If it is a number, `parser.getDecimalValue()`. If it is anything else, 400 at the controller boundary with `{ "error": "Money must be a decimal string" }`.
- Do not register this codec on `confidence` if that forces confidence to scale 4. Scope the codec to money fields with `@JsonSerialize` / `@JsonDeserialize` on the money properties, not a global `BigDecimal` module that also rewrites confidence. Confidence stays a number 0.00–1.00.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

No new routes. Existing finance routes keep their paths in `server/routes/finance.ts` and the Spring controllers under `backend/src/main/java/com/financetracker/controller/`.

Response change: money fields that were JSON numbers become JSON strings (`"1500.5000"` is acceptable; strip trailing zeros only in display, not in API output — always emit the scale).

Request change: clients send strings. Servers still accept a JSON number token for one release via `getDecimalValue()` so old sessions do not break. Document this in a code comment marked `ponytail:` with the ceiling "drop numeric-token input in Phase 2.1 once Playwright uses strings".

Error codes:

| Status | Body | When |
|---|---|---|
| 400 | `{ "error": "Money must be a decimal string" }` | Object, array, boolean, or non-decimal text |
| 400 | `{ "error": "Amount exceeds NUMERIC(18,4)" }` | More than 14 digits before the point or leftover scale after HALF_EVEN that still exceeds precision |
| 500 | `{ "error": "Server Error" }` | Existing handler in `server/index.ts` |

Auth, CSRF, and SSRF are unchanged in this sub-phase. Do not add a CSRF requirement yet (that is 1.3). Missing auth stays 401 from `server/middleware/auth.ts`.

Zod is not added in 1.1. Bean Validation on the existing entities stays. Add `@Digits(integer = 14, fraction = 4)` on money fields and `@Digits(integer = 12, fraction = 6)` on quantity.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

No HITL row is written. No AI route changes. Calculators that do not exist yet are not stubbed.

If V15 aborts on quantity scale, that is an operator stop, not an AI decision. Report the id and wait.

Citations: none.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No new route. Existing pages must keep their layout.

- Dark and light: do not change theme tokens. `SettingsPage.tsx` still toggles `preferences.theme`.
- Loading, empty, and error: do not add a second spinner. Leave `PageStates.tsx` as it is unless a money type change forces a compile fix inside it.
- Currency text uses `formatMoney`. A value of `0.0000` displays as a real zero in the account currency, not a blank.
- Copy does not use an em dash.
- Inputs that edit money (`TransactionsPage.tsx`, `BudgetsPage.tsx`, `LoansPage.tsx`, `SavingsPage.tsx`, `RecurringPage.tsx`, `InvestmentPage.tsx`, `BankAccountsPage.tsx`, `AddInvestmentModal.tsx`, `SmartAddModal.tsx`) submit strings. The input `value` is the string. Do not bind `value={Number(amount)}`.

Empty and error states already on those pages stay.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`MoneyStringsTest` (JUnit, no database):

- `new BigDecimal("1.00005").setScale(4, RoundingMode.HALF_EVEN)` is `1.0000` (the kept digit 0 is even).
- `new BigDecimal("1.00015").setScale(4, RoundingMode.HALF_EVEN)` is `1.0002` (the kept digit 1 is odd).
- Assert both plain strings. Do not use a value that already fits in the target scale as a rounding test.
- `format` plain string never uses exponent notation (`1E+2` is a failure).

`money.node-test.ts`:

- `addMoney('0.1000','0.2000') === '0.3000'`.
- `addMoney('0.10','0.20')` still scale 4 `0.3000`.
- A case that fails in IEEE-754: `addMoney('0.1000','0.2000')` is not produced via `0.1 + 0.2`.

### Property

100 random pairs of scale-4 strings in `[-1000000, 1000000]`, `addMoney` then `addMoney` of the negation returns `0.0000`.

### PostgreSQL

Not required to pass in 1.1's local loop if Docker is absent. The SQL itself raises on checksum failure. Phase 1.5 runs V15 on PostgreSQL 16. In 1.1, if PostgreSQL is reachable through `DB_URL`, apply Flyway and select `numeric_precision, numeric_scale` from `information_schema.columns` for `transactions.amount` and expect `18` and `4`.

Do not point this test at H2. H2 is not a valid witness for `NUMERIC` widen plus `scale()`.

### HTTP fixtures

None. No external API is added.

### Playwright

Run the existing smoke list, not a new journey:

```bash
npx playwright test e2e/login.spec.ts e2e/dashboard.spec.ts --project=chromium
```

The dashboard must render currency text that includes a decimal when the fixture amount is not a whole unit. If the demo seed is whole rupees, asserting "no crash and the transactions route renders" is the smoke. A new assertion that the transactions API response amount is a string belongs in a Node test against a booted middleware only when the stack is up. If the stack cannot boot, record that the browser pass was skipped and why. Do not mock the API inside the app.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd backend && mvn -B test -Dtest=MoneyStringsTest
cd packages/frontend && npx tsx --test src/lib/money.node-test.ts
npm run lint -w packages/frontend
cd server && npx tsc --noEmit
```

Checklist:

- [ ] V15 file exists and is the only new Flyway version.
- [ ] `transactions.confidence` is still `NUMERIC(3,2)`.
- [ ] Quantity migration aborts when scale > 6 (unit-tested with a SQL snippet comment and a Java parser test if the database is down; the SQL `RAISE` is present).
- [ ] JPA precision matches section 3.
- [ ] API emits money as JSON strings.
- [ ] `formatCurrency` no longer forces 0 fraction digits.
- [ ] `decimal.js` is the only new runtime dependency, in the two package.json files named above.
- [ ] `NVIDIA_MODEL` is still `meta/llama-3.3-70b-instruct`.
- [ ] No journal table was created.
- [ ] Frontend `tsc` is clean.
- [ ] No `console.log` added. `console.error` only in catch paths that already use it.
- [ ] Demo and login pages still build.

Stop. Wait for approval before Sub-Phase 1.2.
