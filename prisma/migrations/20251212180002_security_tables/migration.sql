-- Security tables for Phase 1.3: refresh sessions, secret vault, rate limiting, job locks, cache entries

-- Refresh sessions: durable refresh token storage with hashed tokens
CREATE TABLE IF NOT EXISTS finance_app.refresh_sessions (
    id             VARCHAR(255) NOT NULL,
    user_id        VARCHAR(255) NOT NULL,
    token_hash     VARCHAR(128) NOT NULL,
    email          VARCHAR(255) NOT NULL,
    display_name   VARCHAR(255),
    created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_activity_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at     TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT refresh_sessions_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_refresh_sessions_user_id ON finance_app.refresh_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_sessions_token_hash ON finance_app.refresh_sessions (token_hash);

-- Secret vault: encrypted per-user secrets with AES-256-GCM
CREATE TABLE IF NOT EXISTS finance_app.secret_vault (
    id          VARCHAR(255) NOT NULL,
    user_id     VARCHAR(255) NOT NULL,
    purpose     VARCHAR(64) NOT NULL,
    nonce       VARCHAR(255) NOT NULL,
    ciphertext  VARCHAR(255) NOT NULL,
    key_version INTEGER NOT NULL DEFAULT 1,
    created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT secret_vault_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_secret_vault_user_id ON finance_app.secret_vault (user_id);

-- Rate limit counters
CREATE TABLE IF NOT EXISTS finance_app.rate_limit_counters (
    bucket_key   VARCHAR(200) NOT NULL,
    window_start TIMESTAMPTZ(6) NOT NULL,
    hits         INTEGER NOT NULL DEFAULT 0,
    expires_at   TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT rate_limit_counters_pkey PRIMARY KEY (bucket_key)
);

-- Job locks for distributed locking
CREATE TABLE IF NOT EXISTS finance_app.job_locks (
    lock_name   VARCHAR(128) NOT NULL,
    owner       VARCHAR(128) NOT NULL,
    acquired_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at  TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT job_locks_pkey PRIMARY KEY (lock_name)
);

-- Cache entries with TTL
CREATE TABLE IF NOT EXISTS finance_app.cache_entries (
    cache_key   VARCHAR(200) NOT NULL,
    payload     JSONB NOT NULL,
    expires_at  TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT cache_entries_pkey PRIMARY KEY (cache_key)
);

CREATE INDEX IF NOT EXISTS idx_cache_entries_expires_at ON finance_app.cache_entries (expires_at);
