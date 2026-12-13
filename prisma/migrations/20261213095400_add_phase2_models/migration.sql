/*
  Warnings:

  - You are about to drop the column `embedding_dims` on the `ai_model_registry` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "finance_app"."ai_model_registry" DROP COLUMN "embedding_dims",
ADD COLUMN     "embedding_dimensions" INTEGER;

-- AlterTable
ALTER TABLE "finance_app"."cache_entries" ALTER COLUMN "payload" SET DATA TYPE JSON;

-- AlterTable
ALTER TABLE "finance_app"."hitl_audit_log" ALTER COLUMN "payload" SET DATA TYPE JSON;

-- AlterTable
ALTER TABLE "finance_app"."net_worth_snapshots" ADD COLUMN     "assets_total" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "calculation_run_id" VARCHAR(255),
ADD COLUMN     "liabilities_total" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN     "superseded_by_id" VARCHAR(255),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "finance_app"."refresh_sessions" ALTER COLUMN "last_activity_at" DROP DEFAULT;

-- CreateTable
CREATE TABLE "finance_app"."statement_imports" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "account_id" VARCHAR(255) NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "row_count" INTEGER NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "approval_id" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statement_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."credit_cards" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "bank_account_id" VARCHAR(255),
    "name" VARCHAR(160) NOT NULL,
    "issuer" VARCHAR(120) NOT NULL,
    "last4" VARCHAR(4) NOT NULL,
    "credit_limit" DECIMAL(18,4) NOT NULL,
    "current_balance" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unbilled_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "billing_day" INTEGER NOT NULL DEFAULT 1,
    "due_day" INTEGER NOT NULL DEFAULT 20,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."card_cycles" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "card_id" VARCHAR(255) NOT NULL,
    "statement_date" TIMESTAMPTZ(6) NOT NULL,
    "due_date" TIMESTAMPTZ(6) NOT NULL,
    "mad" DECIMAL(18,4) NOT NULL,
    "tad" DECIMAL(18,4) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "superseded_by_id" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."card_settlements" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "card_id" VARCHAR(255) NOT NULL,
    "source_account_id" VARCHAR(255) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "applied_to_mad" DECIMAL(18,4) NOT NULL,
    "applied_to_tad" DECIMAL(18,4) NOT NULL,
    "applied_to_unbilled" DECIMAL(18,4) NOT NULL,
    "overpayment" DECIMAL(18,4) NOT NULL,
    "forfeits_interest_free" BOOLEAN NOT NULL DEFAULT false,
    "journal_entry_id" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."card_refunds" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "card_id" VARCHAR(255) NOT NULL,
    "original_entry_id" VARCHAR(255) NOT NULL,
    "scenario" VARCHAR(32) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "journal_entry_id" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."card_emis" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "card_id" VARCHAR(255) NOT NULL,
    "principal" DECIMAL(18,4) NOT NULL,
    "outstanding_principal" DECIMAL(18,4) NOT NULL,
    "interest_rate" DECIMAL(10,4) NOT NULL,
    "tenure_months" INTEGER NOT NULL,
    "is_no_cost" BOOLEAN NOT NULL DEFAULT false,
    "subsidy_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "monthly_installment" DECIMAL(18,4) NOT NULL,
    "journal_entry_id" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_emis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."reward_rule_versions" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "card_id" VARCHAR(255) NOT NULL,
    "rules_json" JSONB NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reward_rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."card_addons" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "card_id" VARCHAR(255) NOT NULL,
    "holder_name" VARCHAR(160) NOT NULL,
    "last4" VARCHAR(4) NOT NULL,
    "sub_limit" DECIMAL(18,4),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_addons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."subscriptions" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "recurring_payment_id" VARCHAR(255),
    "name" VARCHAR(160) NOT NULL,
    "merchant" VARCHAR(160) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "cadence" VARCHAR(24) NOT NULL DEFAULT 'MONTHLY',
    "next_billing_date" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."subscription_charges" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "subscription_id" VARCHAR(255) NOT NULL,
    "merchant" VARCHAR(160) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "fx_rate" DECIMAL(18,6),
    "markup_amount" DECIMAL(18,4),
    "gst_amount" DECIMAL(18,4),
    "charge_date" TIMESTAMPTZ(6) NOT NULL,
    "match_hash" VARCHAR(64),
    "match_status" VARCHAR(24) NOT NULL DEFAULT 'UNMATCHED',
    "journal_entry_id" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."free_trials" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "service_name" VARCHAR(160) NOT NULL,
    "trial_ends_at" TIMESTAMPTZ(6) NOT NULL,
    "post_trial_amt" DECIMAL(18,4) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "free_trials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."e_mandates" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "merchant" VARCHAR(160) NOT NULL,
    "category" VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
    "max_amount" DECIMAL(18,4) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "flag" VARCHAR(32) NOT NULL DEFAULT 'OK',
    "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "e_mandates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."instrument_prices" (
    "id" VARCHAR(255) NOT NULL,
    "symbol" VARCHAR(64) NOT NULL,
    "source" VARCHAR(32) NOT NULL,
    "nav" DECIMAL(18,6) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "as_of_date" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instrument_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."tax_lots" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "symbol" VARCHAR(64) NOT NULL,
    "acquired_at" TIMESTAMPTZ(6) NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "open_quantity" DECIMAL(18,6) NOT NULL,
    "cost_per_unit" DECIMAL(18,4) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."lot_disposals" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "lot_id" VARCHAR(255) NOT NULL,
    "symbol" VARCHAR(64) NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "proceeds" DECIMAL(18,4) NOT NULL,
    "cost_basis" DECIMAL(18,4) NOT NULL,
    "realized_pnl" DECIMAL(18,4) NOT NULL,
    "disposed_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lot_disposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."corporate_actions" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "symbol" VARCHAR(64) NOT NULL,
    "action_type" VARCHAR(24) NOT NULL,
    "ratio" DECIMAL(18,6) NOT NULL,
    "effective_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."mf_orders" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "order_type" VARCHAR(24) NOT NULL,
    "source_scheme" VARCHAR(64) NOT NULL,
    "target_scheme" VARCHAR(64),
    "amount" DECIMAL(18,4) NOT NULL,
    "nav" DECIMAL(18,6),
    "cadence" VARCHAR(24),
    "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    "executed_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mf_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."settlement_instructions" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "symbol" VARCHAR(64) NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "trade_date" TIMESTAMPTZ(6) NOT NULL,
    "settle_date" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PENDING_SETTLEMENT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_instructions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_app"."pledges" (
    "id" VARCHAR(255) NOT NULL,
    "user_id" VARCHAR(255) NOT NULL,
    "symbol" VARCHAR(64) NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "lender" VARCHAR(120) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pledges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_statement_imports_user_id" ON "finance_app"."statement_imports"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_statement_imports_user_sha256" ON "finance_app"."statement_imports"("user_id", "sha256");

-- CreateIndex
CREATE INDEX "idx_credit_cards_user_id" ON "finance_app"."credit_cards"("user_id");

-- CreateIndex
CREATE INDEX "idx_card_cycles_user_card" ON "finance_app"."card_cycles"("user_id", "card_id");

-- CreateIndex
CREATE INDEX "idx_card_settlements_user_card" ON "finance_app"."card_settlements"("user_id", "card_id");

-- CreateIndex
CREATE INDEX "idx_card_refunds_user_card" ON "finance_app"."card_refunds"("user_id", "card_id");

-- CreateIndex
CREATE INDEX "idx_card_emis_user_card" ON "finance_app"."card_emis"("user_id", "card_id");

-- CreateIndex
CREATE INDEX "idx_reward_rule_versions_user_card" ON "finance_app"."reward_rule_versions"("user_id", "card_id");

-- CreateIndex
CREATE INDEX "idx_card_addons_user_card" ON "finance_app"."card_addons"("user_id", "card_id");

-- CreateIndex
CREATE INDEX "idx_subscriptions_user_id" ON "finance_app"."subscriptions"("user_id");

-- CreateIndex
CREATE INDEX "idx_subscription_charges_user_sub" ON "finance_app"."subscription_charges"("user_id", "subscription_id");

-- CreateIndex
CREATE INDEX "idx_free_trials_user_id" ON "finance_app"."free_trials"("user_id");

-- CreateIndex
CREATE INDEX "idx_e_mandates_user_id" ON "finance_app"."e_mandates"("user_id");

-- CreateIndex
CREATE INDEX "idx_instrument_prices_symbol" ON "finance_app"."instrument_prices"("symbol");

-- CreateIndex
CREATE UNIQUE INDEX "uq_instrument_prices_sym_src_date" ON "finance_app"."instrument_prices"("symbol", "source", "as_of_date");

-- CreateIndex
CREATE INDEX "idx_tax_lots_user_sym_date" ON "finance_app"."tax_lots"("user_id", "symbol", "acquired_at");

-- CreateIndex
CREATE INDEX "idx_lot_disposals_user_sym" ON "finance_app"."lot_disposals"("user_id", "symbol");

-- CreateIndex
CREATE INDEX "idx_corporate_actions_user_sym" ON "finance_app"."corporate_actions"("user_id", "symbol");

-- CreateIndex
CREATE INDEX "idx_mf_orders_user_id" ON "finance_app"."mf_orders"("user_id");

-- CreateIndex
CREATE INDEX "idx_settlement_instructions_user_sym" ON "finance_app"."settlement_instructions"("user_id", "symbol");

-- CreateIndex
CREATE INDEX "idx_pledges_user_sym" ON "finance_app"."pledges"("user_id", "symbol");

-- CreateIndex
CREATE INDEX "idx_net_worth_snapshots_current" ON "finance_app"."net_worth_snapshots"("user_id", "snapshot_date", "superseded_by_id");

-- AddForeignKey
ALTER TABLE "finance_app"."journal_lines" ADD CONSTRAINT "journal_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "finance_app"."journal_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
