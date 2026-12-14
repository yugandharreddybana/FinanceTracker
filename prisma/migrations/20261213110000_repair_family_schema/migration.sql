-- Repair migration: restore family tables and columns that the initial migration
-- created but which are absent from some already-provisioned databases.
CREATE TABLE IF NOT EXISTS "finance_app"."family_accounts" (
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

ALTER TABLE "finance_app"."user_profiles" ADD COLUMN IF NOT EXISTS "family_id" VARCHAR(255);

CREATE INDEX IF NOT EXISTS "idx_family_accounts_owner_id" ON "finance_app"."family_accounts"("owner_id");
