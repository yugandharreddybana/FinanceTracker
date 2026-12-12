-- Migration V16: Journal and snapshots
-- Creates ledger_accounts, journal_entries, journal_lines, calculation_runs, net_worth_snapshots
-- Adds a deferred constraint trigger that rejects unbalanced journal entries at commit.

CREATE TABLE IF NOT EXISTS finance_app.ledger_accounts (
    id          VARCHAR(255) NOT NULL,
    user_id     VARCHAR(255) NOT NULL,
    code        VARCHAR(255) NOT NULL,
    class       VARCHAR(32) NOT NULL,
    name        VARCHAR(255) NOT NULL,
    currency    VARCHAR(10) NOT NULL,
    deleted     BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at  TIMESTAMPTZ,
    PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_ledger_accounts_user_id ON finance_app.ledger_accounts (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_accounts_user_code ON finance_app.ledger_accounts (user_id, code);

CREATE TABLE IF NOT EXISTS finance_app.journal_entries (
    id             VARCHAR(255) NOT NULL,
    user_id        VARCHAR(255) NOT NULL,
    entry_date     TIMESTAMPTZ(6) NOT NULL,
    source_type    VARCHAR(32) NOT NULL,
    source_id      VARCHAR(255),
    memo           TEXT,
    currency       VARCHAR(10) NOT NULL,
    content_sha256 VARCHAR(64) NOT NULL,
    calculation_id VARCHAR(255),
    reversal_of    VARCHAR(255),
    source_type_orig VARCHAR(32),
    created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_journal_entries_user_id ON finance_app.journal_entries (user_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_entry_date ON finance_app.journal_entries (entry_date);
CREATE INDEX IF NOT EXISTS idx_journal_entries_source ON finance_app.journal_entries (source_type, source_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_entries_original ON finance_app.journal_entries (user_id, source_type, source_id) WHERE reversal_of IS NULL;

CREATE TABLE IF NOT EXISTS finance_app.journal_lines (
    id        VARCHAR(255) NOT NULL,
    entry_id  VARCHAR(255) NOT NULL,
    line_no   INTEGER NOT NULL,
    side      VARCHAR(8) NOT NULL,
    account_code VARCHAR(255) NOT NULL,
    amount    NUMERIC(18,4) NOT NULL,
    currency  VARCHAR(10) NOT NULL,
    PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_entry_id ON finance_app.journal_lines (entry_id);

CREATE TABLE IF NOT EXISTS finance_app.calculation_runs (
  id           VARCHAR(255) NOT NULL,
  domain       VARCHAR(64) NOT NULL,
  formula_version VARCHAR(64) NOT NULL,
  result_json  JSONB NOT NULL,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_calculation_runs_domain ON finance_app.calculation_runs (domain);

CREATE TABLE IF NOT EXISTS finance_app.net_worth_snapshots (
  id          VARCHAR(255) NOT NULL,
  user_id     VARCHAR(255) NOT NULL,
  snapshot_date TIMESTAMPTZ(6) NOT NULL,
  total_net_worth NUMERIC(18,4) NOT NULL,
  currency    VARCHAR(10) NOT NULL,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_net_worth_snapshots_user_id ON finance_app.net_worth_snapshots (user_id);

-- Deferred constraint trigger: reject unbalanced journal entries at commit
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
    IF debit_sum IS DISTINCT FROM credit_sum
       OR line_currency_count > 1
       OR EXISTS (
            SELECT 1 FROM finance_app.journal_lines
            WHERE entry_id = target AND currency IS DISTINCT FROM entry_currency
       ) THEN
        RAISE EXCEPTION 'journal entry % is not balanced', target
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER trg_journal_balanced
AFTER INSERT OR UPDATE OR DELETE ON finance_app.journal_lines
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION finance_app.enforce_journal_balance();
