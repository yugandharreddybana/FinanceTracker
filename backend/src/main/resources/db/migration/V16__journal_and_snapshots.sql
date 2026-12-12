-- Sub-Phase 1.2: ledger, journal, calculation_runs, net_worth_snapshots (writer later).
-- Backfill of historical transactions is V16.1 (JavaMigration) so category logic stays type-safe.

CREATE TABLE finance_app.ledger_accounts (
    id                  VARCHAR(64) PRIMARY KEY,
    user_id             VARCHAR(255) NOT NULL,
    code                VARCHAR(64) NOT NULL,
    name                VARCHAR(255) NOT NULL,
    account_class       VARCHAR(16) NOT NULL
        CHECK (account_class IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
    currency            CHAR(3) NOT NULL,
    linked_entity_type  VARCHAR(32),
    linked_entity_id    VARCHAR(255),
    is_system           BOOLEAN NOT NULL DEFAULT FALSE,
    deleted             BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, code)
);

CREATE TABLE finance_app.journal_entries (
    id               VARCHAR(64) PRIMARY KEY,
    user_id          VARCHAR(255) NOT NULL,
    entry_date       DATE NOT NULL,
    posted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source_type      VARCHAR(40) NOT NULL,
    source_id        VARCHAR(255) NOT NULL,
    memo             TEXT,
    currency         CHAR(3) NOT NULL,
    content_sha256   CHAR(64) NOT NULL,
    calculation_id   VARCHAR(64) NOT NULL,
    reversal_of      VARCHAR(64) REFERENCES finance_app.journal_entries(id)
);

CREATE UNIQUE INDEX uq_journal_original
    ON finance_app.journal_entries (user_id, source_type, source_id)
    WHERE reversal_of IS NULL;

CREATE TABLE finance_app.journal_lines (
    id          VARCHAR(64) PRIMARY KEY,
    entry_id    VARCHAR(64) NOT NULL REFERENCES finance_app.journal_entries(id),
    account_id  VARCHAR(64) NOT NULL REFERENCES finance_app.ledger_accounts(id),
    side        VARCHAR(6) NOT NULL CHECK (side IN ('DEBIT','CREDIT')),
    amount      NUMERIC(18,4) NOT NULL CHECK (amount > 0),
    currency    CHAR(3) NOT NULL,
    line_no     INTEGER NOT NULL CHECK (line_no >= 1),
    UNIQUE (entry_id, line_no)
);

CREATE INDEX idx_journal_lines_account ON finance_app.journal_lines (account_id);
CREATE INDEX idx_journal_entries_user_date ON finance_app.journal_entries (user_id, entry_date DESC);

CREATE TABLE finance_app.calculation_runs (
    id               VARCHAR(64) PRIMARY KEY,
    user_id          VARCHAR(255) NOT NULL,
    domain           VARCHAR(40) NOT NULL,
    formula_version  VARCHAR(32) NOT NULL,
    inputs_sha256    CHAR(64) NOT NULL,
    result_json      JSONB NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_calc_user_domain ON finance_app.calculation_runs (user_id, domain, created_at DESC);

CREATE TABLE finance_app.net_worth_snapshots (
    id             VARCHAR(64) PRIMARY KEY,
    user_id        VARCHAR(255) NOT NULL,
    as_of_date     DATE NOT NULL,
    currency       CHAR(3) NOT NULL,
    assets         NUMERIC(18,4) NOT NULL,
    liabilities    NUMERIC(18,4) NOT NULL,
    net            NUMERIC(18,4) NOT NULL,
    calculation_id VARCHAR(64) NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, as_of_date, currency),
    CHECK (net = assets - liabilities)
);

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
