-- Migration 20251212180003: Security tables - HITL queue, audit log, AI model registry, document chunks

-- HITL Action Queue
CREATE TABLE IF NOT EXISTS finance_app.hitl_action_queue (
    id             VARCHAR(255) NOT NULL,
    user_id        VARCHAR(255) NOT NULL,
    checkpoint     VARCHAR(40) NOT NULL,
    risk_tier      INTEGER NOT NULL,
    status         VARCHAR(20) NOT NULL,
    title          VARCHAR(200) NOT NULL,
    proposal_json  JSONB NOT NULL,
    edited_json    JSONB,
    diff_json      JSONB NOT NULL,
    cited_calc_ids TEXT[] NOT NULL DEFAULT '{}',
    cited_record_ids TEXT[] NOT NULL DEFAULT '{}',
    created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at     TIMESTAMPTZ(6),
    decided_by     VARCHAR(255),
    CONSTRAINT hitl_action_queue_pkey PRIMARY KEY (id),
    CONSTRAINT hitl_action_queue_risk_tier_check CHECK (risk_tier IN (0, 1, 2)),
    CONSTRAINT hitl_action_queue_status_check CHECK (status IN ('PENDING', 'APPROVED', 'EDITED_APPROVED', 'REJECTED', 'EXPIRED')),
    CONSTRAINT hitl_action_queue_checkpoint_check CHECK (checkpoint IN ('DOCUMENT_INGESTION', 'CHAT_WRITE', 'EXPENSE_RULE', 'TRADE_EXECUTION', 'AI_CALIBRATION', 'RULES_FRESHNESS', 'PLAN_MUTATION', 'BUILD_EXECUTION')),
    CONSTRAINT hitl_action_queue_decided_check CHECK (status = 'PENDING' OR decided_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_hitl_action_queue_user_id ON finance_app.hitl_action_queue (user_id);
CREATE INDEX IF NOT EXISTS idx_hitl_action_queue_status ON finance_app.hitl_action_queue (status);

-- HITL Audit Log
CREATE TABLE IF NOT EXISTS finance_app.hitl_audit_log (
    id          VARCHAR(255) NOT NULL,
    action_id   VARCHAR(255) NOT NULL,
    event       VARCHAR(32) NOT NULL,
    actor_id    VARCHAR(255) NOT NULL,
    payload     JSONB NOT NULL,
    created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT hitl_audit_log_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_hitl_audit_log_action_id ON finance_app.hitl_audit_log (action_id);

-- Append-only rules for hitl_audit_log
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_rules WHERE schemaname = 'finance_app' AND rulename = 'no_update_hitl_audit_log') THEN
        EXECUTE 'CREATE RULE no_update_hitl_audit_log AS ON UPDATE TO finance_app.hitl_audit_log DO INSTEAD NOTHING';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_rules WHERE schemaname = 'finance_app' AND rulename = 'no_delete_hitl_audit_log') THEN
        EXECUTE 'CREATE RULE no_delete_hitl_audit_log AS ON DELETE TO finance_app.hitl_audit_log DO INSTEAD NOTHING';
    END IF;
END $$;

-- AI Model Registry
CREATE TABLE IF NOT EXISTS finance_app.ai_model_registry (
    role             VARCHAR(32) NOT NULL,
    slug             VARCHAR(160) NOT NULL,
    fallback_slug    VARCHAR(160),
    embedding_dims   INTEGER,
    updated_at       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ai_model_registry_pkey PRIMARY KEY (role)
);

-- Seed AI model registry rows
INSERT INTO finance_app.ai_model_registry (role, slug, fallback_slug, embedding_dims, updated_at) VALUES
    ('FAST_ROUTER', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'perplexity-ai/perplexity-decider-v1.3', NULL, CURRENT_TIMESTAMP),
    ('DEEP_REASONER', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3-ultra-550b-a55b', NULL, CURRENT_TIMESTAMP),
    ('DOC_PARSER', 'nvidia/nemotron-3.5-parse', NULL, NULL, CURRENT_TIMESTAMP),
    ('VISION_ANALYZER', 'nvidia/nemotron-3.5-super-vl-120b-a12b', NULL, NULL, CURRENT_TIMESTAMP),
    ('EMBEDDER', 'nvidia/nemotron-3.5-embed-8b', NULL, NULL, CURRENT_TIMESTAMP),
    ('RERANKER', 'nvidia/nemotron-3.5-rerank-8b', NULL, NULL, CURRENT_TIMESTAMP)
ON CONFLICT (role) DO NOTHING;

-- Document Chunks (embedding stored as VARCHAR for now, pgvector ready in Phase 9)
CREATE TABLE IF NOT EXISTS finance_app.document_chunks (
    id             VARCHAR(255) NOT NULL,
    user_id        VARCHAR(255) NOT NULL,
    source_type    VARCHAR(40) NOT NULL,
    source_id      VARCHAR(64) NOT NULL,
    chunk_index    INTEGER NOT NULL,
    content        TEXT NOT NULL,
    embedding      VARCHAR(2000),
    embedding_model VARCHAR(160),
    created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT document_chunks_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_document_chunks_user_id ON finance_app.document_chunks (user_id);
CREATE INDEX IF NOT EXISTS idx_document_chunks_source ON finance_app.document_chunks (source_type, source_id);
