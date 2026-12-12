-- Sub-Phase 1.3: refresh sessions, secret vault, rate limits, job locks, cache.
-- Also repairs 1.2 schema drift on recurring_payments (date columns).

-- ---------------------------------------------------------------------------
-- 1.2 drift fix: recurring_payments last_failed_date / retry_count / due_date
-- ---------------------------------------------------------------------------
ALTER TABLE finance_app.recurring_payments
    ADD COLUMN IF NOT EXISTS last_failed_date DATE;

ALTER TABLE finance_app.recurring_payments
    ADD COLUMN IF NOT EXISTS retry_count INTEGER;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'finance_app'
          AND table_name = 'recurring_payments'
          AND column_name = 'due_date'
          AND data_type IN ('character varying', 'text', 'varchar')
    ) THEN
        ALTER TABLE finance_app.recurring_payments
            ALTER COLUMN due_date TYPE DATE
            USING CASE
                WHEN due_date IS NULL OR btrim(due_date::text) = '' THEN NULL
                WHEN due_date::text ~ '^\d{4}-\d{2}-\d{2}' THEN substring(due_date::text from 1 for 10)::date
                ELSE NULL
            END;
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Security tables (MASTER_BUILD_PLAN §3.3)
-- ---------------------------------------------------------------------------
CREATE TABLE finance_app.refresh_sessions (
    token_hash        CHAR(64) PRIMARY KEY,
    user_id           VARCHAR(255) NOT NULL,
    email             VARCHAR(255) NOT NULL,
    display_name      VARCHAR(255) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL,
    last_activity_at  TIMESTAMPTZ NOT NULL,
    expires_at        TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_refresh_user ON finance_app.refresh_sessions (user_id);

CREATE TABLE finance_app.secret_vault (
    id            VARCHAR(64) PRIMARY KEY,
    user_id       VARCHAR(255) NOT NULL,
    purpose       VARCHAR(64) NOT NULL
        CHECK (purpose IN ('BROKER_TOKEN','MARKET_DATA_KEY','POLICY_ID','STATEMENT_PASSWORD')),
    nonce         BYTEA NOT NULL,
    ciphertext    BYTEA NOT NULL,
    key_version   SMALLINT NOT NULL DEFAULT 1,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_vault_user_purpose ON finance_app.secret_vault (user_id, purpose);

CREATE TABLE finance_app.rate_limit_counters (
    bucket_key    VARCHAR(200) PRIMARY KEY,
    window_start  TIMESTAMPTZ NOT NULL,
    hits          INTEGER NOT NULL CHECK (hits >= 0),
    expires_at    TIMESTAMPTZ NOT NULL
);

CREATE TABLE finance_app.job_locks (
    lock_name    VARCHAR(128) PRIMARY KEY,
    owner        VARCHAR(128) NOT NULL,
    acquired_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ NOT NULL
);

CREATE TABLE finance_app.cache_entries (
    cache_key   VARCHAR(200) PRIMARY KEY,
    payload     JSONB NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_cache_expiry ON finance_app.cache_entries (expires_at);
