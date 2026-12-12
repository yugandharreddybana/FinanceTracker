-- Applied after the Prisma baseline so partial indexes, checks, pgvector,
-- and append-only audit rules match Flyway V2–V15.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE UNIQUE INDEX IF NOT EXISTS uq_primary_bank_account
    ON finance_app.bank_accounts (user_id)
    WHERE is_primary = true AND deleted = false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_user_cat_period
    ON finance_app.budgets (user_id, lower(category), period_start)
    WHERE deleted = false;

CREATE INDEX IF NOT EXISTS idx_savings_goals_user_active
    ON finance_app.savings_goals (user_id) WHERE deleted = false;

CREATE INDEX IF NOT EXISTS idx_budgets_user_active
    ON finance_app.budgets (user_id) WHERE deleted = false;

CREATE INDEX IF NOT EXISTS idx_loans_user_active
    ON finance_app.loans (user_id) WHERE deleted = false;

CREATE INDEX IF NOT EXISTS idx_recurring_payments_due
    ON finance_app.recurring_payments (due_date) WHERE deleted = false AND status != 'CANCELLED';

CREATE INDEX IF NOT EXISTS idx_investments_user_active
    ON finance_app.investments (user_id) WHERE deleted = false;

CREATE INDEX IF NOT EXISTS idx_savings_goals_is_hero
    ON finance_app.savings_goals (is_hero) WHERE is_hero = true AND deleted = false;

ALTER TABLE finance_app.transactions
    DROP CONSTRAINT IF EXISTS transactions_confidence_range;
ALTER TABLE finance_app.transactions
    ADD CONSTRAINT transactions_confidence_range
    CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1));

ALTER TABLE finance_app.loans
    DROP CONSTRAINT IF EXISTS loans_tenure_range;
ALTER TABLE finance_app.loans
    ADD CONSTRAINT loans_tenure_range
    CHECK (tenure_years IS NULL OR (tenure_years >= 1 AND tenure_years <= 50));

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_rules WHERE schemaname = 'finance_app' AND rulename = 'no_update_audit_logs') THEN
        EXECUTE 'CREATE RULE no_update_audit_logs AS ON UPDATE TO finance_app.audit_logs DO INSTEAD NOTHING';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_rules WHERE schemaname = 'finance_app' AND rulename = 'no_delete_audit_logs') THEN
        EXECUTE 'CREATE RULE no_delete_audit_logs AS ON DELETE TO finance_app.audit_logs DO INSTEAD NOTHING';
    END IF;
END $$;
