CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS finance_app.migration_reports (
    id          VARCHAR(64) PRIMARY KEY,
    version     VARCHAR(16) NOT NULL,
    report      JSONB NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- scale() on NUMERIC(15,8) reports the typmod scale (8), including trailing zeros.
-- trim_scale keeps significant fraction digits, so 1.50000000 fits scale 6.
-- A value that is not equal to trunc(value, 6) still aborts. Do not round it.
DO $$
DECLARE
    bad_id TEXT;
BEGIN
    SELECT i.id::text INTO bad_id
    FROM finance_app.investments i
    WHERE i.quantity IS NOT NULL
      AND scale(trim_scale(i.quantity)) > 6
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
