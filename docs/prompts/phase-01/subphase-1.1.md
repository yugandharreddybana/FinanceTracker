# Sub-Phase 1.1 — Money precision and decimal transport

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start by reconciling the current branch with the acceptance criteria. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Verify the consolidated precision baseline and close gaps in validation, transport, or legacy data conversion. The historical Phase 1.1 report records earlier work. Establish current evidence before marking this gate complete.

## 2. Repository entry points

Inspect `prisma/schema.prisma`, `prisma/migrations/20251212180000_init/migration.sql`, `prisma/sql/constraints.sql`, `shared/money.ts`, `server/lib/moneyInput.ts`, `server/services/resources.ts`, `server/services/loans.ts`, `server/services/ledger.ts`, `src/types.ts`, `src/lib/money.ts`, and `src/services/api.ts`. Reuse the shared and UI money helpers.

## 3. Database and migration

Use blueprint §3.1 for the target fields. Verify money `NUMERIC(18,4)`, quantity `NUMERIC(18,6)`, rates `NUMERIC(9,6)`, unchanged confidence, and audit timestamps. Before altering a populated column, capture row and non-null counts and exact sums. Abort any quantity narrowing when `scale(trim_scale(quantity)) > 6` or the integer part would exceed the new precision. Preserve JSONB keys and array order when normalizing `loans.payments` and `recurring_payments.history`. Convert numeric JSON values directly from PostgreSQL text if needed to avoid JavaScript number parsing. Abort an unrepresentable value and make reruns idempotent. Record pgvector availability and distinguish a missing extension from a money conversion failure. Preserve existing data and migration history.

Normalize `amount`, `principal`, and `interest` in each loan payment, and `amount` in each recurring history entry. Check any existing completion marker before replaying. Record counts and completion in `migration_reports` in the same transaction as conversion. Report IDs for quantities that fail preflight, and keep the legacy `transactions.date` column for the next gate. Enable pgvector when the database supports it and verify zero embedding rows.

Before a manual precision rollback, confirm significant scale and integer width for every affected value. Also verify the original quantity width before narrowing its integer range. Preserve data and stop the rollback if any value would change.

## 4. Deterministic behavior

Use decimal.js precision 28 with half-even at the persistence boundary. Keep currency display rounding separate. Reuse `formatCurrency` delegation to `formatMoney`, including decimal input to abbreviated chart-axis formatting. Preserve optional-field null semantics. `signedTransactionImpact` produces the absolute scale-4 income, the negated absolute expense, and `0.0000` for unknown types. Verify overflow after rounding and significant fractional digits before any migration narrowing.

## 5. API and validation

Use the existing `/api/finance` routes. Money, quantities, and rates in DTOs are plain decimal strings. Return the established 400 error shape for malformed values, JSON numbers outside the scoped legacy inputs, and precision overflow. Verify 14 money integer digits, 12 quantity integer digits, and 3 rate integer digits against their column scales. Keep confidence numeric. Return 400 `{ "error": "Money must be a decimal string" }` for invalid money tokens and 400 `{ "error": "Amount exceeds NUMERIC(18,4)" }` for money overflow. Use the analogous scale and precision for quantity and rates. Preserve the existing auth and CSRF wiring.

Preserve the original plan’s transitional numeric-token compatibility on the finance fields it covered. The current helper accepts strings only, so treat this as a gap to verify. For those legacy JSON numbers, capture their exact token text at the scoped JSON parsing boundary before Express converts them to JavaScript numbers. Convert that text with decimal.js and keep all outbound money as strings. Existing React callers continue sending strings. Cover both inputs plus objects, arrays, booleans and overflow. The original sunset is Phase 2.1, after the relevant Playwright clients send strings. Confidence remains a JSON number in the `0.00–1.00` range.

## 6. HITL and AI

No new approval or model behavior. A failed quantity preflight is an operator stop. Report the affected IDs and leave the transaction rolled back.

## 7. Frontend behavior

Keep forms, reducers, and finance totals on exact decimals. Use existing formatting helpers for minor units and convert to numbers only at chart/display adapter boundaries where required.

Check money forms, including Smart Add and investment modals, for string-valued inputs and string submission. Verify zero displays as zero with the currency’s minor-unit rules and both existing themes render without duplicate loaders.

## 8. Required tests

Test tie rounding, negative and zero values, max precision, overflow, invalid type, and `0.1 + 0.2`. On real PostgreSQL, compare old/new counts and sums and exercise both lossless and rejected quantity samples. Verify serialized responses and legacy JSON normalization where relevant. Run the existing login and dashboard smoke tests.

Use 100 seeded pairs of scale-4 strings in `[-1000000, 1000000]`, checking that a sum plus its negation is `0.0000`. On PostgreSQL, inspect `information_schema.columns` to confirm `transactions.amount` is `(18,4)`. Verify fractional display on the dashboard when the fixture contains a fractional amount.

Include tie vectors `1.00005 → 1.0000` and `1.00015 → 1.0002`, plain non-exponential serialization, and randomized addition/subtraction checks.

## 9. Verification and sign-off

Run `npm run db:generate`, `npm run db:migrate` against a disposable database, `npm run lint`, `npm test`, and `npm run test:e2e -- e2e/login.spec.ts e2e/dashboard.spec.ts`. Sign off with the affected field inventory, migration evidence, and exact request/response examples.
