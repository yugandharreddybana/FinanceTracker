-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "finance_app";

-- CreateTable
CREATE TABLE "finance_app"."app_users" (
    "id" VARCHAR(255) NOT NULL,
    "username" VARCHAR(255),
    "email" VARCHAR(255),
    "display_name" VARCHAR(255),
    "password_hash" VARCHAR(255),
    "salt" VARCHAR(255),
    "hash_iterations" INTEGER DEFAULT 600000,
    "email_verified" BOOLEAN DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "password_changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted" BOOLEAN DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),
    "plan_tier" VARCHAR(20) NOT NULL DEFAULT 'FREE',
    "stripe_customer_id" VARCHAR(255),
    "stripe_subscription_id" VARCHAR(255),
    "subscription_status" VARCHAR(32),
    "current_period_end" TIMESTAMPTZ(6),
    "billing_currency" VARCHAR(3),
    "token_version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "app_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."authenticators" (
    "credential_id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255),
    "public_key" TEXT,
    "sign_count" BIGINT NOT NULL DEFAULT 0,
    "transports" VARCHAR(255),

    CONSTRAINT "authenticators_pkey" PRIMARY KEY ("credential_id")
);

-- CreateTable
CREATE TABLE "finance_app"."bank_accounts" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "type" VARCHAR(255),
    "balance" DECIMAL(18,4),
    "version" BIGINT NOT NULL DEFAULT 0,
    "bank" VARCHAR(255),
    "color" VARCHAR(255),
    "currency" VARCHAR(10),
    "last_synced" TIMESTAMPTZ(6),
    "credit_limit" DECIMAL(18,4),
    "due_date" VARCHAR(255),
    "apr" DECIMAL(9,6),
    "min_payment" DECIMAL(18,4),
    "card_network" VARCHAR(255),
    "card_number_last4" VARCHAR(255),
    "is_joint" BOOLEAN,
    "is_primary" BOOLEAN,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."budgets" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "category" VARCHAR(255),
    "budget_limit" DECIMAL(18,4),
    "spent" DECIMAL(18,4),
    "currency" VARCHAR(10),
    "color" VARCHAR(255),
    "emoji" VARCHAR(255),
    "due_date" VARCHAR(255),
    "rollover_enabled" BOOLEAN,
    "rollover_amount" DECIMAL(18,4),
    "per_transaction_limit" DECIMAL(18,4),
    "period_type" VARCHAR(20) DEFAULT 'MONTHLY',
    "period_start" DATE,
    "period_end" DATE,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."family_accounts" (
    "id" VARCHAR(255) NOT NULL,
    "owner_id" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255),
    "members" JSONB,
    "shared_accounts" JSONB,
    "shared_budgets" JSONB,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "family_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."family_invitations" (
    "id" VARCHAR(64) NOT NULL,
    "family_id" VARCHAR(255) NOT NULL,
    "inviter_id" VARCHAR(64) NOT NULL,
    "invitee_email" VARCHAR(255) NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),

    CONSTRAINT "family_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."income_sources" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "source" VARCHAR(255) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "frequency" VARCHAR(255),
    "currency" VARCHAR(10),
    "color" VARCHAR(255),
    "date" VARCHAR(255),
    "last_received_date" DATE,
    "next_payment_date" DATE,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "income_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."investments" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "symbol" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255),
    "type" VARCHAR(255),
    "quantity" DECIMAL(18,6) NOT NULL,
    "average_price" DECIMAL(18,4) NOT NULL,
    "current_price" DECIMAL(18,4),
    "currency" VARCHAR(10),
    "last_updated" TIMESTAMPTZ(6),
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "investments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."loans" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255),
    "total_amount" DECIMAL(18,4),
    "remaining_amount" DECIMAL(18,4),
    "interest_rate" DECIMAL(9,6),
    "tenure_years" INTEGER,
    "monthlyemi" DECIMAL(18,4),
    "start_date" VARCHAR(255),
    "end_date" VARCHAR(255),
    "category" VARCHAR(255),
    "currency" VARCHAR(10),
    "color" VARCHAR(255),
    "payments" JSONB,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."recurring_payments" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "frequency" VARCHAR(255),
    "category" VARCHAR(255),
    "currency" VARCHAR(10),
    "due_date" DATE,
    "day_of_month" INTEGER,
    "status" VARCHAR(255),
    "payment_method" VARCHAR(255),
    "description" VARCHAR(255),
    "history" JSONB,
    "last_failed_date" DATE,
    "retry_count" INTEGER DEFAULT 0,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "recurring_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."savings_goals" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "target" DECIMAL(18,4) NOT NULL,
    "current_amount" DECIMAL(18,4),
    "deadline" VARCHAR(255),
    "currency" VARCHAR(10),
    "emoji" VARCHAR(255),
    "is_hero" BOOLEAN,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "savings_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."transactions" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "account" VARCHAR(255),
    "amount" DECIMAL(18,4),
    "type" VARCHAR(255),
    "category" VARCHAR(255),
    "merchant" VARCHAR(255),
    "date" VARCHAR(255),
    "status" VARCHAR(255),
    "currency" VARCHAR(10),
    "savings_goal_id" VARCHAR(255),
    "ai_tag" VARCHAR(255),
    "confidence" DECIMAL(3,2),
    "idempotency_key" VARCHAR(64),
    "transaction_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."user_profiles" (
    "id" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255),
    "email" VARCHAR(255),
    "family_id" VARCHAR(255),
    "role" VARCHAR(255),
    "avatar" TEXT,
    "timezone" VARCHAR(64),
    "preferences" JSONB,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."audit_logs" (
    "id" VARCHAR(255) NOT NULL,
    "action" VARCHAR(255),
    "entity_id" VARCHAR(255),
    "entity_type" VARCHAR(255),
    "user_id" VARCHAR(255),
    "user_name" VARCHAR(255),
    "details" TEXT,
    "timestamp" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."ai_usage_monthly" (
    "user_id" VARCHAR(255) NOT NULL,
    "year_month" VARCHAR(7) NOT NULL,
    "usage_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_monthly_pkey" PRIMARY KEY ("user_id","year_month")
);

-- CreateTable
CREATE TABLE "finance_app"."migration_reports" (
    "id" VARCHAR(64) NOT NULL,
    "version" VARCHAR(16) NOT NULL,
    "report" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "migration_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."password_resets" (
    "id" VARCHAR(64) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."email_verifications" (
    "id" VARCHAR(64) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."webauthn_challenges" (
    "id" VARCHAR(64) NOT NULL,
    "user_id" VARCHAR(255),
    "email" VARCHAR(255),
    "challenge" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webauthn_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."login_lockouts" (
    "email" VARCHAR(255) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_lockouts_pkey" PRIMARY KEY ("email")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_users_username_key" ON "finance_app"."app_users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "app_users_email_key" ON "finance_app"."app_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "app_users_stripe_customer_id_key" ON "finance_app"."app_users"("stripe_customer_id");

-- CreateIndex
CREATE INDEX "authenticators_user_id_idx" ON "finance_app"."authenticators"("user_id");

-- CreateIndex
CREATE INDEX "idx_bank_accounts_user_id" ON "finance_app"."bank_accounts"("user_id");

-- CreateIndex
CREATE INDEX "idx_budgets_user_id" ON "finance_app"."budgets"("user_id");

-- CreateIndex
CREATE INDEX "idx_budgets_category" ON "finance_app"."budgets"("category");

-- CreateIndex
CREATE INDEX "idx_family_accounts_owner_id" ON "finance_app"."family_accounts"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "family_invitations_token_key" ON "finance_app"."family_invitations"("token");

-- CreateIndex
CREATE INDEX "idx_family_invitations_token" ON "finance_app"."family_invitations"("token");

-- CreateIndex
CREATE INDEX "idx_family_invitations_invitee" ON "finance_app"."family_invitations"("invitee_email", "status");

-- CreateIndex
CREATE INDEX "idx_income_sources_user_id" ON "finance_app"."income_sources"("user_id");

-- CreateIndex
CREATE INDEX "idx_investments_user_id" ON "finance_app"."investments"("user_id");

-- CreateIndex
CREATE INDEX "idx_investments_symbol" ON "finance_app"."investments"("symbol");

-- CreateIndex
CREATE INDEX "idx_loans_user_id" ON "finance_app"."loans"("user_id");

-- CreateIndex
CREATE INDEX "idx_recurring_payments_user_id" ON "finance_app"."recurring_payments"("user_id");

-- CreateIndex
CREATE INDEX "idx_savings_goals_user_id" ON "finance_app"."savings_goals"("user_id");

-- CreateIndex
CREATE INDEX "idx_tx_user_idempotency" ON "finance_app"."transactions"("user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "idx_tx_user_category_date" ON "finance_app"."transactions"("user_id", "category", "transaction_date");

-- CreateIndex
CREATE INDEX "idx_transactions_user_id_date" ON "finance_app"."transactions"("user_id", "transaction_date" DESC);

-- CreateIndex
CREATE INDEX "idx_transactions_date" ON "finance_app"."transactions"("transaction_date");

-- CreateIndex
CREATE INDEX "idx_transactions_category" ON "finance_app"."transactions"("category");

-- CreateIndex
CREATE INDEX "idx_transactions_type" ON "finance_app"."transactions"("type");

-- CreateIndex
CREATE INDEX "idx_transactions_account" ON "finance_app"."transactions"("account");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tx_idempotency" ON "finance_app"."transactions"("user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "idx_user_profiles_email" ON "finance_app"."user_profiles"("email");

-- CreateIndex
CREATE INDEX "idx_audit_logs_entity" ON "finance_app"."audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "idx_audit_logs_timestamp" ON "finance_app"."audit_logs"("timestamp");

-- CreateIndex
CREATE INDEX "idx_ai_usage_year_month" ON "finance_app"."ai_usage_monthly"("year_month");

-- CreateIndex
CREATE UNIQUE INDEX "password_resets_token_hash_key" ON "finance_app"."password_resets"("token_hash");

-- CreateIndex
CREATE INDEX "password_resets_email_idx" ON "finance_app"."password_resets"("email");

-- CreateIndex
CREATE UNIQUE INDEX "email_verifications_token_hash_key" ON "finance_app"."email_verifications"("token_hash");

-- CreateIndex
CREATE INDEX "email_verifications_email_idx" ON "finance_app"."email_verifications"("email");

-- CreateIndex
CREATE INDEX "webauthn_challenges_challenge_idx" ON "finance_app"."webauthn_challenges"("challenge");

-- AddForeignKey
ALTER TABLE "finance_app"."family_invitations" ADD CONSTRAINT "family_invitations_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "finance_app"."family_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Flyway V2-V15 constraints, pgvector, append-only audit
-- Applied after the Prisma baseline so partial indexes, checks, pgvector,
-- and append-only audit rules match Flyway V2–V15.

DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION WHEN OTHERS THEN
    -- pgvector not available in this environment; continuing without it.
    -- Embedding features that require pgvector are disabled until it is installed.
END $$;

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
