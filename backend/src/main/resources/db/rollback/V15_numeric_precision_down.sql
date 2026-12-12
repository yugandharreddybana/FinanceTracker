-- Manual rollback for V15. Not a Flyway migration.
-- Refuses unless every widened money value still fits NUMERIC(15,2)
-- (significant scale <= 2 and absolute value < 10^13).
-- Quantity returns to NUMERIC(15,8) only when the integer part still fits
-- that type (7 digits). V15 only proved significant scale <= 6.
-- Do not drop vector when document_chunks exists.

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
    bad_id TEXT;
BEGIN
    FOREACH item IN ARRAY stmts LOOP
        tbl := split_part(item, '.', 1);
        col := split_part(item, '.', 2);
        bad_id := NULL;
        EXECUTE format(
            'SELECT id::text FROM finance_app.%I WHERE %I IS NOT NULL AND (scale(trim_scale(%I)) > 2 OR abs(%I) >= 10000000000000) LIMIT 1',
            tbl, col, col, col
        ) INTO bad_id;
        IF bad_id IS NOT NULL THEN
            RAISE EXCEPTION 'V15 rollback refused for %.% (example id %)', tbl, col, bad_id;
        END IF;
    END LOOP;

    bad_id := NULL;
    EXECUTE $q$
        SELECT id::text FROM finance_app.bank_accounts
        WHERE apr IS NOT NULL AND (scale(trim_scale(apr)) > 2 OR abs(apr) >= 1000)
        LIMIT 1
    $q$ INTO bad_id;
    IF bad_id IS NOT NULL THEN
        RAISE EXCEPTION 'V15 rollback refused for bank_accounts.apr (example id %)', bad_id;
    END IF;

    bad_id := NULL;
    EXECUTE $q$
        SELECT id::text FROM finance_app.loans
        WHERE interest_rate IS NOT NULL AND (scale(trim_scale(interest_rate)) > 2 OR abs(interest_rate) >= 1000)
        LIMIT 1
    $q$ INTO bad_id;
    IF bad_id IS NOT NULL THEN
        RAISE EXCEPTION 'V15 rollback refused for loans.interest_rate (example id %)', bad_id;
    END IF;

    bad_id := NULL;
    EXECUTE $q$
        SELECT id::text FROM finance_app.investments
        WHERE quantity IS NOT NULL AND abs(quantity) >= 10000000
        LIMIT 1
    $q$ INTO bad_id;
    IF bad_id IS NOT NULL THEN
        RAISE EXCEPTION 'V15 rollback refused for investments.quantity integer width (example id %)', bad_id;
    END IF;
END $$;

ALTER TABLE finance_app.bank_accounts
    ALTER COLUMN balance TYPE numeric(15,2) USING balance::numeric(15,2),
    ALTER COLUMN credit_limit TYPE numeric(15,2) USING credit_limit::numeric(15,2),
    ALTER COLUMN min_payment TYPE numeric(15,2) USING min_payment::numeric(15,2),
    ALTER COLUMN apr TYPE numeric(5,2) USING apr::numeric(5,2);
ALTER TABLE finance_app.budgets
    ALTER COLUMN budget_limit TYPE numeric(15,2) USING budget_limit::numeric(15,2),
    ALTER COLUMN spent TYPE numeric(15,2) USING spent::numeric(15,2),
    ALTER COLUMN rollover_amount TYPE numeric(15,2) USING rollover_amount::numeric(15,2),
    ALTER COLUMN per_transaction_limit TYPE numeric(15,2) USING per_transaction_limit::numeric(15,2);
ALTER TABLE finance_app.income_sources
    ALTER COLUMN amount TYPE numeric(15,2) USING amount::numeric(15,2);
ALTER TABLE finance_app.investments
    ALTER COLUMN average_price TYPE numeric(15,2) USING average_price::numeric(15,2),
    ALTER COLUMN current_price TYPE numeric(15,2) USING current_price::numeric(15,2),
    ALTER COLUMN quantity TYPE numeric(15,8) USING quantity::numeric(15,8);
ALTER TABLE finance_app.loans
    ALTER COLUMN total_amount TYPE numeric(15,2) USING total_amount::numeric(15,2),
    ALTER COLUMN remaining_amount TYPE numeric(15,2) USING remaining_amount::numeric(15,2),
    ALTER COLUMN monthlyemi TYPE numeric(15,2) USING monthlyemi::numeric(15,2),
    ALTER COLUMN interest_rate TYPE numeric(5,2) USING interest_rate::numeric(5,2);
ALTER TABLE finance_app.recurring_payments
    ALTER COLUMN amount TYPE numeric(15,2) USING amount::numeric(15,2);
ALTER TABLE finance_app.savings_goals
    ALTER COLUMN target TYPE numeric(15,2) USING target::numeric(15,2),
    ALTER COLUMN current_amount TYPE numeric(15,2) USING current_amount::numeric(15,2);
ALTER TABLE finance_app.transactions
    ALTER COLUMN amount TYPE numeric(15,2) USING amount::numeric(15,2);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_name = 'document_chunks'
    ) THEN
        DROP EXTENSION IF EXISTS vector;
    END IF;
END $$;
