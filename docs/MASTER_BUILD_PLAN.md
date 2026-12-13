# Master Build Plan

**Product** Unified Personal Finance Ecosystem

**Repository** FinanceTracker

**Revision** 2026-12-13, consolidated React, Express, and Prisma architecture

**Status** Phase 1 in progress. The repo contains precision, ledger, auth, provider, and CI foundations. Validate each gate on the current branch before recording completion.

Use the [Phase 1 master prompt](prompts/phase-01/PHASE_01_MASTER.md) to resume work. The earlier audit and Phase 1.1 verification report record historical implementation evidence. The current code, Prisma migrations, and this plan govern new work.

The Phase 1 prompts carry forward the original business requirements. Existing behavior is the starting point for verification. When it differs from a requirement, the sub-phase prompt identifies the target and the current implementation path. Phase 1.5 covers runtime and deployment parity because Express remains the application server.

## 1. Executive architecture

### 1.1 Decisions

- **AD-01. React SPA.** Keep React 19, Vite, React Router, Tailwind, and Recharts in `src/`. Consider Next.js only at Phase 10.4 after `BUILD_EXECUTION` approval and route-parity evidence.
- **AD-02. PostgreSQL.** Prisma models in `prisma/schema.prisma` map to `finance_app`. `DATABASE_URL` configures the existing client. Track schema changes in `prisma/migrations/`, including PostgreSQL-specific SQL for pgvector, checks, partial indexes, rules, and deferred triggers. Verify the direct migration connection on hosted deployments using a pooler.
- **AD-03. Express is the application server.** Keep the shared Express app in `server/app.ts` and route/service modules in `server/`. Reuse Prisma transactions, shared decimal.js helpers and Zod for request validation. React sends credentialed same-origin API requests by default.
- **AD-04. Deterministic finance.** Finance modules compute values with shared decimal utilities. Later phases store outputs and provenance in calculation records. Phase 1 preserves the current AI endpoints and `meta/llama-3.3-70b-instruct`.
- **AD-05. Zero-loss migrations.** Add forward migrations to the existing Prisma history. Confirm deployed migration history before altering any baseline and verify data with row counts and exact sums.
- **AD-06. Test boundaries.** Use disposable PostgreSQL and provider HTTP fixtures. Retain the existing quote catalog for development only until the Phase 5 provider replacement. Unconfigured production quotes return 503.
- **AD-07. Reuse dependencies.** Use the installed decimal.js, Stripe SDK, Zod, Prisma, Node test runner, and Playwright. The PostgreSQL 16 pgvector CI service already exists. Evaluate `lightweight-charts` when candlesticks arrive in Phase 6.

### 1.2 Runtime

```text
Browser (React in src/)
  -> /api/* -> Express createApp() in server/app.ts
                 -> Prisma -> PostgreSQL 16 / finance_app
                 -> configured provider HTTP APIs

Local / Railway / Docker: appServer.ts
  Development mounts Vite middleware. Production serves dist/.
  This entry point starts demo bootstrap and schedulers.
Vercel: vercel.json serves dist/ and api/[...path].ts exports the same Express app.
```

`npm run dev` uses port 3000 unless `PORT` overrides it. `npm run build` generates Prisma Client, bundles the SPA, and compiles the Node server. `npm start` serves the compiled standalone app. The existing `VITE_MIDDLEWARE_URL` name is an optional Express origin override. Validate cookie and streaming behavior for any deployment using a separate origin.

### 1.3 Module map

| Responsibility | Entry points |
|---|---|
| SPA shell and screens | `src/App.tsx`, `src/components/` |
| HTTP and credentials | `src/services/api.ts`, `server/app.ts`, `server/middleware/` |
| Decimal math and transport | `shared/money.ts`, `server/lib/moneyInput.ts`, `src/lib/money.ts` |
| Finance and ledger | `server/routes/finance.ts`, `server/services/ledger.ts`, `server/services/resources.ts` |
| Auth and vault work | `server/routes/auth.ts`, `server/lib/cookies.ts`, `server/lib/secretBox.ts` |
| Integrations | `server/routes/ai.ts`, `server/routes/billing.ts`, `server/routes/investment.ts`, `server/services/mail.ts` |
| Schema and integration tests | `prisma/schema.prisma`, `prisma/migrations/`, `server/test/`, `e2e/` |

### 1.4 Chatbot flow (Phase 9 behavior, contract frozen now)

Two surfaces, one pipeline:

1. **Quick drawer.** `CommandPalette.tsx` gains a finance mode on Ctrl/Cmd+K. It sends the active `/app/<tab>` id, the visible entity id if any, and the user text. It does not send raw rows. The server loads rows.
2. **Workspace.** Route `/app/chat` (and a later `/chat` alias if AD-01 is approved). Threads, pin, search, evidence inspector.

Pipeline, in order, no step skipped:

1. **Intent.** `FAST_ROUTER` returns a Zod object: modules, read tools, whether a write is requested, risk tier. On router failure, use `DEEP_REASONER` once, then refuse.
2. **Deterministic pass.** The TypeScript service builds `VerifiedFinancialContext`: calculation ids, record ids, as-of timestamps, and the string `"missing"` for absent inputs. The model does not receive unrounded floats.
3. **External research.** Only if the intent needs a fact not in the database. Fetcher uses the SSRF allowlist from Phase 1.3. Each hit stores URL, retrieved-at, and content hash.
4. **Synthesis.** `DEEP_REASONER` may quote only ids and URLs from steps 2 and 3. Tools that write return a HITL proposal, not a committed row.
5. **Validator.** A TypeScript checker scans the answer for numbers. Every number must equal a `calculation_runs.result_json` value or a cited external figure. On mismatch the user sees a refusal plus the missing id. The draft is stored, not shown as fact.

Stream: `POST /api/ai/chat-stream` returns `text/event-stream` from Express. Events: `trace`, `token`, `card`, `hitl`, `error`, `done`. Phase 1.4 verifies the existing stream contract. Phase 9 adds any missing structured events. The NVIDIA key never reaches the browser.

`GET /api/ai/preflight` (Phase 9) calls NVIDIA `GET /v1/models`, compares slugs in `ai_model_registry`, and returns per-role `ok | fallback | down`. The UI offers a one-click fallback that writes the registry through a Tier 1 HITL item.

Uploads: `DOC_PARSER` for PDF/CSV, `VISION_ANALYZER` for images. Parsed fields are proposals in checkpoint `DOCUMENT_INGESTION`, never auto-posted.

Memory: `ai_episodic_memory` stores summaries and record ids. A fresh-data rule: if the cited calculation is older than the latest journal line for that user, the tool reruns the calculation before answering.

### 1.5 HITL governance flow

Tables `hitl_action_queue` and `hitl_audit_log` (Phase 1.6). UI: `/app/approvals` using the Express API, and from Phase 9 an inline card in the chat stream.

Risk tiers:

| Tier | Behavior |
|---|---|
| 0 | Read-only tool. No queue row |
| 1 | Auto-draft. Queue row `PENDING`. User may ignore. Applied only when confidence ≥ 0.90 and the checkpoint allows auto-draft. Default for Phase 1 is still human apply: nothing auto-applies |
| 2 | Blocking. No side effect until `APPROVED` or `EDITED_APPROVED` |

Checkpoint enum (stored value):

| # | Checkpoint | Tier | First used |
|---|---|---|---|
| 1 | `DOCUMENT_INGESTION` | 2 | Phase 2 statements, Phase 7 policies |
| 2 | `CHAT_WRITE` | 2 | Phase 9 |
| 3 | `EXPENSE_RULE` | 1 | Phase 2 |
| 4 | `TRADE_EXECUTION` | 2 | Phase 6. Shadow mode cannot skip it |
| 5 | `AI_CALIBRATION` | 2 | Phase 11 |
| 6 | `RULES_FRESHNESS` | 2 | Phase 11 rules monitor, Phase 4 mandate thresholds |
| 7 | `PLAN_MUTATION` | 2 | Phase 8 goals and tax regime choice |
| 8 | `BUILD_EXECUTION` | 2 | Phase reviews |

Decision API (Phase 1.6): `POST /api/finance/hitl/{id}/approve`, `/edit`, `/reject` on Express. The React page uses the existing API client and CSRF header. Edit sends full replacement JSON and the service stores its computed `diff_json`. `hitl_audit_log` is append-only via PostgreSQL rules, same pattern as `audit_logs`.

Tier 2 approve re-checks ownership and validates inputs with Zod, re-runs the deterministic calculator, and posts the journal. It does not trust numbers inside `proposal_json`. Phase 1.6's approve handler records the decision and does not post. Later phases register the poster.

### 1.6 Phase 1 starting point

| Area | Present in the repository | Gate |
|---|---|---|
| Precision | Prisma decimal columns and shared money helpers | 1.1 verifies API and legacy data |
| Ledger | Tables, deferred trigger, posting, reversal, backfill helper | 1.2 verifies posting paths and historical coverage |
| Security | Credentialed cookies, CSRF, JWT rotation via token version, secret sealing | 1.3 closes durable session and vault gaps |
| Integrations | Express AI, Stripe, quotes, mail, demo, MCP, and Smart Add | 1.4 verifies contract parity |
| Runtime | Standalone server and Vercel adapter | 1.5 verifies route and deploy parity |
| Approvals | Planned HITL queue, registry and inbox | 1.6 implements the gate |
| CI | Node runner and pgvector PostgreSQL service | 1.7 verifies critical invariants in CI |

## 2. Precision rules

| Kind | SQL | Examples | Round |
|---|---|---|---|
| Money | `NUMERIC(18,4)` | Amounts, balances, premiums, fees, tax, reward cash value, EMI | `HALF_EVEN` to scale 4 at persistence |
| Quantity, NAV, FX | `NUMERIC(18,6)` | MF units, NAV, FX rate, share quantity | `HALF_EVEN` to scale 6 |
| Rate (percentage points) | `NUMERIC(9,6)` | 8.500000 means 8.5 percent APR | `HALF_EVEN` to scale 6 |
| Confidence | `NUMERIC(3,2)` | Model confidence 0.00–1.00 | Unchanged. Not money |
| Intermediate | decimal.js precision 28 with `ROUND_HALF_EVEN` | Products before the final round | Round only when writing a column or a `calculation_runs` output |

JSON money is a string matching `^-?\d{1,14}(\.\d{1,4})?$`. Quantity strings match `^-?\d{1,12}(\.\d{1,6})?$`. Validate strings before converting to decimal.js or Prisma decimals. Phase 1.1 verifies transitional support for exact numeric tokens on the legacy finance inputs. Preserve token text before JavaScript number parsing and serialize money as decimal strings.

Display: `formatCurrency` uses decimal.js, then `Intl` at the currency's minor units (INR 2, JPY 0, BHD 3). Display rounding does not write back.

FX: `dst = round_half_even(src * fx_rate, 4)` with `fx_rate` scale 6. The calculation id is stored on the journal line's entry.

Checksum for any statement or card cycle:

```
opening + credits - debits = closing
```

All four values scale 4. Inequality aborts the posting and opens a Tier 2 `DOCUMENT_INGESTION` item with the difference. It does not "plug" a suspense line unless the user approves that plug.

Journal invariant, enforced by a deferred constraint trigger:

```
sum(amount) FILTER (side = 'DEBIT') = sum(amount) FILTER (side = 'CREDIT')
```

per `entry_id`, and every line on that entry shares `currency`. Amounts are `> 0`. Sign is the side, not the number.

For legacy `investments.quantity` at `NUMERIC(15,8)`, guard narrowing with `scale(trim_scale(quantity)) <= 6` and a precision-fit check. Report rows that fail before conversion.

---

## 3. Target PostgreSQL schema

Use the `finance_app` schema defined in Prisma. The existing migrations establish the baseline and the journal. Add forward migrations for Phase 1 gaps and verify pgvector availability before creating embeddings.

### 3.1 Precision baseline and upgrade checks (Sub-Phase 1.1)

Money column targets for legacy upgrades (`USING col::numeric(18,4)`):

- `bank_accounts.balance`, `credit_limit`, `min_payment`
- `budgets.budget_limit`, `spent`, `rollover_amount`, `per_transaction_limit`
- `income_sources.amount`
- `investments.average_price`, `current_price`
- `loans.total_amount`, `remaining_amount`, `monthlyemi`
- `recurring_payments.amount`
- `savings_goals.target`, `current_amount`
- `transactions.amount`

Rate column targets for legacy upgrades (`USING col::numeric(9,6)`):

- `bank_accounts.apr`
- `loans.interest_rate`

Quantity, abort-if-not-representable, then:

- `investments.quantity` → `NUMERIC(18,6)`

`transactions.confidence` stays `NUMERIC(3,2)`.

`audit_logs.timestamp`: if `data_type` is `character varying` or `text`, convert with `NULLIF(timestamp,'')::timestamptz`. If any row fails, raise. If already `timestamp with time zone`, skip.

Verify pgvector on the target PostgreSQL instance. The baseline can continue when the extension is unavailable. Phase 1.6 requires it before creating `document_chunks`.

Pre and post checks for legacy upgrades for each altered money column, `count(*)` and `sum(col)` are equal before and after (sum compared at scale 4). A mismatch raises.

Normalize `loans.payments` and `recurring_payments.history` money fields to scale-4 strings only if legacy values require it. Preserve exact numeric text with SQL or a transactional TypeScript backfill. Unparseable or unrepresentable values abort and roll back.

For a manual rollback, reverse alters back to `NUMERIC(15,2)` only if every value still fits (`scale(col) <= 2` and `precision` fits). Otherwise refuse.

### 3.2 Ledger (Sub-Phase 1.2)

The existing shapes are defined by `prisma/migrations/20251212180001_journal_and_snapshots/migration.sql` and the corresponding Prisma models. The migration creates `ledger_accounts`, `journal_entries`, `journal_lines`, `calculation_runs`, and `net_worth_snapshots`. Journal lines reference ledger accounts by account code in the current design. Verify positive amounts, side validity, stable line order, owned accounts, matching currencies, and balanced entries, including on direct database writes where the invariant belongs in SQL.

Preserve the unique partial index on current original sources and the deferred `trg_journal_balanced`. Make any missing constraints forward changes. Reuse the posting and reversal functions in `server/services/ledger.ts`. Write transaction projection, balance changes and journal inside one Prisma transaction. Edits reverse and supersede the original, and deletes retain journal history. Preserve existing hash serialization for posted entries.

Backfill with `backfillJournalEntries(userId)` through an explicit operator workflow. Reconcile source rows, zeros and other skips, and projected debit and credit totals. Expense debits the expense account and credits its bank asset. Income debits its bank asset and credits the income account. Use the existing category and suspense fallbacks. Existing bank balances remain checkpoints. Repeated backfills leave the journal unchanged.

Use `CalculationRun` for each new or backfilled journal posting in Phase 1.2 with domain `journal_post` and version `journal_post_v1`. Extend the model for owner and input provenance using a forward migration as needed. Preserve compatibility with existing entries whose calculation ID is null. The canonical journal hash input for new entries is UTF-8 `v1|userId|sourceType|sourceId|entryDate|currency|lineNo:side:accountCode:amount`, with lines ordered by line number and amounts at scale 4. Retain existing stored hashes.

### 3.3 Security tables (Sub-Phase 1.3, target additions)

```sql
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
```

AES-256-GCM: key is 32 bytes from hex `KEY_ENCRYPTION_SECRET`. Nonce is 12 random bytes, stored beside the ciphertext. The GCM tag is appended to the ciphertext (16 bytes). AAD is `user_id|purpose|key_version`. Decrypt failure is a 500 with `{ "error": "Vault decrypt failed" }` and a server-side `console.error` without plaintext.

Refresh token raw value is never stored. `token_hash = hex(sha256(raw))`.

### 3.4 HITL and model registry (Sub-Phase 1.6, target additions)

```sql
CREATE TABLE finance_app.hitl_action_queue (
    id               VARCHAR(64) PRIMARY KEY,
    user_id          VARCHAR(255) NOT NULL,
    checkpoint       VARCHAR(40) NOT NULL CHECK (checkpoint IN (
        'DOCUMENT_INGESTION','CHAT_WRITE','EXPENSE_RULE','TRADE_EXECUTION',
        'AI_CALIBRATION','RULES_FRESHNESS','PLAN_MUTATION','BUILD_EXECUTION')),
    risk_tier        SMALLINT NOT NULL CHECK (risk_tier IN (0,1,2)),
    status           VARCHAR(20) NOT NULL CHECK (status IN (
        'PENDING','APPROVED','EDITED_APPROVED','REJECTED','EXPIRED')),
    title            VARCHAR(200) NOT NULL,
    proposal_json    JSONB NOT NULL,
    edited_json      JSONB,
    diff_json        JSONB NOT NULL,
    cited_calc_ids   TEXT[] NOT NULL DEFAULT '{}',
    cited_record_ids TEXT[] NOT NULL DEFAULT '{}',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at       TIMESTAMPTZ,
    decided_by       VARCHAR(255),
    CHECK (status = 'PENDING' OR decided_at IS NOT NULL),
    CHECK (risk_tier < 2 OR status = 'PENDING' OR decided_by IS NOT NULL)
);
CREATE INDEX idx_hitl_user_status ON finance_app.hitl_action_queue (user_id, status, created_at DESC);

CREATE TABLE finance_app.hitl_audit_log (
    id          VARCHAR(64) PRIMARY KEY,
    action_id   VARCHAR(64) NOT NULL REFERENCES finance_app.hitl_action_queue(id),
    event       VARCHAR(32) NOT NULL,
    actor_id    VARCHAR(255) NOT NULL,
    payload     JSONB NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Rules `no_update_hitl_audit_log` and `no_delete_hitl_audit_log` match the existing audit rule pattern (`DO INSTEAD NOTHING`).

```sql
CREATE TABLE finance_app.ai_model_registry (
    role                   VARCHAR(32) PRIMARY KEY CHECK (role IN (
        'FAST_ROUTER','DEEP_REASONER','DOC_PARSER','VISION_ANALYZER','EMBEDDER','RERANKER')),
    slug                   VARCHAR(160) NOT NULL,
    fallback_slug          VARCHAR(160),
    embedding_dimensions   INTEGER,
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Seed rows stay inactive until Phase 9. The current Express AI route keeps calling `meta/llama-3.3-70b-instruct`.

| role | slug | fallback_slug |
|---|---|---|
| FAST_ROUTER | `nvidia/nemotron-3.5-lightning-30b-a3b` | `perplexity-ai/perplexity-decider-v1.3` |
| DEEP_REASONER | `moonshotai/kimi-k3.1-pro` | `nvidia/nemotron-3-ultra-550b-a55b` |
| DOC_PARSER | `nvidia/nemotron-3.5-parse` | null |
| VISION_ANALYZER | `nvidia/nemotron-3.5-super-vl-120b-a12b` | null |
| EMBEDDER | `nvidia/nemotron-3.5-embed-8b` | null |
| RERANKER | `nvidia/nemotron-3.5-rerank-8b` | null |

`embedding_dimensions` stays null until Phase 9 preflight probes one embedding and records the width. Do not guess it.

### 3.5 Embeddings (Sub-Phase 1.6, target addition)

```sql
CREATE TABLE finance_app.document_chunks (
    id              VARCHAR(64) PRIMARY KEY,
    user_id         VARCHAR(255) NOT NULL,
    source_type     VARCHAR(40) NOT NULL,
    source_id       VARCHAR(64) NOT NULL,
    chunk_index     INTEGER NOT NULL CHECK (chunk_index >= 0),
    content         TEXT NOT NULL,
    embedding       vector,
    embedding_model VARCHAR(160),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_type, source_id, chunk_index)
);
CREATE INDEX idx_chunks_user ON finance_app.document_chunks (user_id);
```

`embedding` uses pgvector's unspecified dimension so Phase 1 does not freeze a wrong width. HNSW index is Phase 9, after every row for a model shares one dimension. Phase 1 inserts zero chunks.

### 3.6 Snapshots (table exists, writer is Phase 2.5)

Use the existing `NetWorthSnapshot` model and extend it with an additive migration in Phase 2.5 for asset and liability totals, calculation provenance, and replacement tracking. Check `net = assets - liabilities` at scale 4. Preserve previous snapshots when backdated edits require recalculation. Multiple historical versions for the same user, day and currency must coexist while the read path resolves a single current result.

### 3.7 Later-phase tables (DDL in that phase, shapes frozen here)

Names are reserved. Phase 1 must not create them.

**Phase 2.** `statement_imports` (file_sha256 CHAR(64), opening, credits, debits, closing, all `NUMERIC(18,4)`, status), `statement_lines`, `payslips`, `payslip_lines` (earning/deduction, amount scale 4), `reimbursement_splits`, `categories`.

**Phase 3.** `credit_cards` (moved from credit-type `bank_accounts`), `card_cycles` (mad, tad, due_date), `card_settlements`, `card_refunds` (scenario `MERCHANT_REVERSAL | ISSUER_CHARGEBACK | PARTIAL`), `card_emis` (principal blocked, no-cost subsidy), `reward_rule_versions` (JSONB rules, effective dates), `card_addons`.

**Phase 4.** `subscriptions`, `subscription_charges`, `free_trials` (alert at 72h and 24h), `e_mandates` (limit scale 4, flag `MANUAL_AFA_REQUIRED` when general limit > 15000.0000 INR or insurance/MF/card mandate > 100000.0000 INR).

**Phase 5.** `tax_lots`, `lot_disposals`, `corporate_actions`, `mf_orders` (switch, STP, SWP), `instrument_prices` (NAV scale 6), `pledges`, `settlement_instructions` (T+1).

**Phase 6.** `trade_plans` (product `MIS | CNC`, three targets, stop, score 0–100, status `SHADOW | PENDING_HITL | LIVE | REJECTED`), `trade_charges` (brokerage, STT, DP), `nse_holidays`, `market_data_snapshots`.

**Phase 7.** `policies` (kind `PERSONAL | EMPLOYER_GROUP | EMPLOYER_VOLUNTARY_TOPUP | FAMILY_FLOATER`), `policy_premiums` (payer `SELF | EMPLOYER`, gst_rate), `nominees`, `coverage_links`.

**Phase 8.** `loan_rate_resets`, `loan_prepayments`, `tax_profiles` (regime `OLD | NEW`, fy), `goals`, `goal_asset_links`, `fx_rates`.

**Phase 9.** `chat_threads`, `chat_messages`, `ai_tool_traces`, `external_citations`.

**Phase 10.** `alerts`, `backup_exports` (ciphertext).

**Phase 11.** `trade_grades`, `strategy_versions`, `ai_episodic_memory`, `advisor_feedback`, `rules_freshness`.

### 3.8 Zero-loss rules for every later migration

1. Copy rows before altering meaning. Example: each credit `bank_accounts` row inserts a `credit_cards` row with the same id, then the bank row stays as a liability link until Phase 3 tests prove balances match.
2. `sum` of money columns before and after, at scale 4, must match.
3. Soft-deleted rows migrate too, with `deleted` preserved.
4. Keep Prisma models and applied migration SQL aligned. Test from both an empty database and representative existing data.
5. Document recovery and rollback prerequisites. Keep data-bearing schema changes forward-only by default.

---

## 4. Edge-case matrix

Later-phase prompt and test paths are planned destinations. Reuse current test files when they already cover a case. Verify regulatory and provider assumptions when implementing the corresponding phase.

All 18 are mapped. Test files are created in the named sub-phase. Prompt files for Phases 2–11 are created when the prior phase signs off. The paths are reserved now so the matrix does not drift.

| # | Edge | Sub-phase | Prompt (when generated) | Test files |
|---|---|---|---|---|
| 1 | Card bill settlement. Liability transfer. FIFO apply cash to MAD, then TAD, then unbilled, then overpayment. Alert if a payment forfeits interest-free days | 3.2 | `docs/prompts/phase-03/subphase-3.2.md` | `server/test/edge-01-card-settlement.test.ts`, `e2e/edge/edge-01-card-settlement.spec.ts` |
| 2 | RBI three refund paths: merchant reversal, issuer chargeback, partial. Each path has its own journal, not a deleted purchase | 3.3 | `docs/prompts/phase-03/subphase-3.3.md` | `server/test/edge-02-card-refunds.test.ts`, `e2e/edge/edge-02-card-refunds.spec.ts` |
| 3 | Card EMI and no-cost EMI. Limit stays blocked by outstanding principal. No-cost subsidy is a separate income line, not a fake zero rate | 3.4 | `docs/prompts/phase-03/subphase-3.4.md` | `server/test/edge-03-card-emi.test.ts`, `e2e/edge/edge-03-card-emi.spec.ts` |
| 4 | Reward redemption, annual fee, add-on cards, billing-cycle edit. Cycle edit does not rewrite posted journals. It versions the cycle | 3.5 | `docs/prompts/phase-03/subphase-3.5.md` | `server/test/edge-04-rewards-and-cycle.test.ts`, `e2e/edge/edge-04-rewards-cycle.spec.ts` |
| 5 | Internal transfer and ATM withdrawal. Transfer is asset-to-asset. ATM is asset-to-cash. Neither is an expense. Fees are a separate expense line | 2.4 | `docs/prompts/phase-02/subphase-2.4.md` | `server/test/edge-05-transfers.test.ts`, `e2e/edge/edge-05-transfers.spec.ts` |
| 6 | Split bills and reimbursements. Payer books the full expense and a receivable. Receipt settles the receivable. Net expense is the payer's share | 2.3 | `docs/prompts/phase-02/subphase-2.3.md` | `server/test/edge-06-splits.test.ts`, `e2e/edge/edge-06-splits.spec.ts` |
| 7 | Failed UPI auto-reversal and merchant refund. Failure posts a reversing pair. A refund after success is a new entry, not a delete | 4.5 | `docs/prompts/phase-04/subphase-4.5.md` | `server/test/edge-07-upi-reversal.test.ts`, `e2e/edge/edge-07-upi-reversal.spec.ts` |
| 8 | Salary gross-to-net. Payslip lines sum to gross. Deductions sum to gross minus net. Net posts to the bank asset | 2.2 | `docs/prompts/phase-02/subphase-2.2.md` | `server/test/edge-08-payslip.test.ts`, `e2e/edge/edge-08-payslip.spec.ts` |
| 9 | Backdated edit. Original journal is reversed. New journal uses the edited date. Snapshots on or after that date are superseded by new rows. Old snapshot rows stay | 2.5 | `docs/prompts/phase-02/subphase-2.5.md` | `server/test/edge-09-backdated-snapshot.test.ts`, `e2e/edge/edge-09-backdated.spec.ts` |
| 10 | Subscription charge matches a ledger line by hash (merchant, amount, currency, date window). Unmatched charges stay `UNMATCHED` | 4.4 | `docs/prompts/phase-04/subphase-4.4.md` | `server/test/edge-10-subscription-match.test.ts`, `e2e/edge/edge-10-subscription-match.spec.ts` |
| 11 | FX subscription and mid-cycle cancel. Charge stores FX rate scale 6 and INR amount scale 4, plus card forex markup and 18 percent GST as separate lines. Cancel prorates with `HALF_EVEN` | 4.3 | `docs/prompts/phase-04/subphase-4.3.md` | `server/test/edge-11-fx-subscription.test.ts`, `e2e/edge/edge-11-fx-subscription.spec.ts` |
| 12 | Corporate actions and FIFO lots. Bonus, split, and merger rewrite lot quantities at scale 6. Disposal consumes oldest open lot | 5.2 | `docs/prompts/phase-05/subphase-5.2.md` | `server/test/edge-12-fifo-corporate-actions.test.ts`, `e2e/edge/edge-12-fifo.spec.ts` |
| 13 | Dividends, MF switch, STP, SWP. Dividend is income. Switch is a disposal plus a purchase at the same NAV timestamp. STP/SWP are scheduled orders, not one blended lot | 5.3 | `docs/prompts/phase-05/subphase-5.3.md` | `server/test/edge-13-dividend-and-switch.test.ts`, `e2e/edge/edge-13-mf-orders.spec.ts` |
| 14 | T+1 settlement and pledged shares. Quantity is `PENDING_SETTLEMENT` until T+1. Pledged quantity cannot be sold. It remains in net worth | 5.4 | `docs/prompts/phase-05/subphase-5.4.md` | `server/test/edge-14-settlement-and-pledge.test.ts`, `e2e/edge/edge-14-pledge.spec.ts` |
| 15 | NSE holiday calendar, overnight event trap, auto square-off 15:05 IST. MIS positions flatten at 15:05 Asia/Kolkata on a trading day. A holiday has no session. An event after the cash close blocks new MIS until the next open | 6.5 | `docs/prompts/phase-06/subphase-6.5.md` | `server/test/edge-15-nse-session.test.ts`, `e2e/edge/edge-15-square-off.spec.ts` |
| 16 | Floating-rate reset and part-prepayment. EMI recalculates from the outstanding principal and the new rate. Prepayment cuts principal on that date. Schedule rows after the event are rewritten as new rows. Posted interest journals stay | 8.1 | `docs/prompts/phase-08/subphase-8.1.md` | `server/test/edge-16-loan-reset.test.ts`, `e2e/edge/edge-16-loan-reset.spec.ts` |
| 17 | Insurance grace period, NCB reset, employer exit. Grace keeps cover with a warning. A claim in the year resets NCB. Employer exit starts the job-switch gap simulator and a Tier 2 alert | 7.4 | `docs/prompts/phase-07/subphase-7.4.md` | `server/test/edge-17-insurance-exit.test.ts`, `e2e/edge/edge-17-insurance.spec.ts` |
| 18 | Goal-linked asset drift and redemption. Drift is target minus linked value, both scale 4. Redemption posts a journal and reduces the link. The goal progress uses the calculation id | 8.4 | `docs/prompts/phase-08/subphase-8.4.md` | `server/test/edge-18-goal-drift.test.ts`, `e2e/edge/edge-18-goal-drift.spec.ts` |

Phase 1 tests that protect the kernel these edges sit on:

| Test | Sub-phase | File |
|---|---|---|
| Numeric widen checksum | 1.1 | `server/test/numeric-precision-migration.test.ts` |
| Quantity scale abort | 1.1 | same class, method `abortsWhenQuantityScaleExceedsSix` |
| Journal balance trigger | 1.2 | `server/test/journal-balance.test.ts` |
| Transaction backfill equality | 1.2 | `server/test/transaction-backfill.test.ts` |
| CSRF and vault roundtrip | 1.3 | `server/test/secret-vault.test.ts`, `server/test/csrf-cookie-filter.test.ts` |
| HITL tier 2 does not apply itself | 1.6 | `server/test/hitl-gate.test.ts` |
| PostgreSQL harness | 1.7 | `server/test/postgres-integration.test.ts` |

---

## 5. Cross-phase interface contracts

Later phases call these. They do not invent parallel money paths.

**C1. Money JSON.** Money, rates and quantities use plain decimal strings. Validate scale and precision at the boundary and preserve numeric confidence fields. Handle transitional numeric tokens on the scoped legacy inputs as specified in Phase 1.1.

**C2. Posting.** Extend the existing ledger service for new source types. Pass source metadata, positive balanced lines and the deterministic calculation ID into the transactional posting path. Keep the transaction DTO stable.

**C3. Reversal.** Use `reverseEntry` in `server/services/ledger.ts` to post swapped sides with a reversal reference and preserve history.

**C4. HITL.** Proposals return a queue ID. Phase 1 records decisions and audit only. Later phases register a validated apply handler for the owning checkpoint.

**C5. Citations.** AI can cite calculation IDs, journal entries, HITL actions and external URL plus retrieval time. Vault plaintext stays server-side.

**C6. Idempotency.** `POST /api/finance/transactions` accepts `X-Idempotency-Key`. Verify one original across retries and preserve source uniqueness at the database layer.

**C7. Auth.** Use the credentialed frontend client and existing Express auth and CSRF middleware. Same-origin `/api` is the default. Auth cookies are HttpOnly and Secure in production. Same-origin uses Lax. If a supported deployment requires cross-site cookies, verify `SameSite=None; Secure`, credentialed CORS, and browser behavior together. Mutations use `ft_csrf` and `X-CSRF-Token`. See 1.3 for refresh sessions and deployment checks.

**C8. Time.** Business calendars use `Asia/Kolkata`. Database timestamps are `timestamptz` UTC. NSE square-off is 15:05 IST. Intraday grade is 15:40 IST. Swing grade is 15:45 IST.

**C9. Tax constants (Phase 8, frozen).** FY 2026-27. Equity intraday is slab income. Equity STCG is 20 percent. Equity LTCG is 12.5 percent on gains above INR 125000.0000. Section 80D applies in the old regime only and excludes premiums the employer paid. Advance tax uses the statutory quarterly dates for that FY. The engine writes a `calculation_runs` row. The LLM may explain it and may not recompute it.

**C10. Trade constants (Phase 6, frozen).** Score below 78 refuses a plan. Product is `MIS` or `CNC`. Three targets plus one stop, all prices scale 4. CNC plans that cannot clear DP charges on the stated capital are refused. Default mode is `SHADOW`. Live promotion requires 20 NSE trading days and checkpoint `TRADE_EXECUTION`.

**C11. Mandate constants (Phase 4, frozen).** General e-mandate above INR 15000.0000, or insurance, MF, or card mandate above INR 100000.0000, is stored as `MANUAL_AFA_REQUIRED`. The app does not collect AFA. It flags the row.

**C12. Model constant.** Keep `meta/llama-3.3-70b-instruct` in `server/routes/ai.ts` until Phase 9.

**C13. Runtime.** Put new API routes in `server/routes/`, business logic in `server/services/`, and migration models and SQL under `prisma/`. Share the same Express route tree across supported entry points.

## 6. Roadmap

Phase 1 builds on the consolidated stack. Verify each sub-phase against its prompt and stop for `BUILD_EXECUTION` review before moving on. Generate later-phase prompts against the repo at the corresponding sign-off.

### Phase 1. Finance kernel and runtime verification

| Sub-phase | Scope | Sign-off |
|---|---|---|
| 1.1 | Decimal precision, legacy data, pgvector readiness | Exact round trips and zero-loss checks |
| 1.2 | Journal, reversal and backfill | Atomic ledger changes, balanced commit and repeatable history import |
| 1.3 | Cookie auth, CSRF, durable refresh and vault | Refresh lifecycle and provider security verified |
| 1.4 | Express provider integration parity | AI SSE, Stripe, quotes, mail, demo, MCP, and Smart Add contracts |
| 1.5 | Consolidated runtime | Local and deployment routes, SPA and cookies verified |
| 1.6 | HITL, audit, model registry, document chunks | Owner-scoped atomic decisions and no journal side effects |
| 1.7 | PostgreSQL and Playwright CI | Real database invariants and browser smoke verified |

Phase 1 excludes later feature modules, the Phase 9 model rollout, and frontend framework changes.

### Phase 2. Module A

| Sub-phase | Scope | Edges |
|---|---|---|
| 2.1 | Statement and CSV import, SHA-256, reconciliation, HITL on mismatch | checksum law |
| 2.2 | Payslip gross-to-net | 8 |
| 2.3 | Splits and reimbursements | 6 |
| 2.4 | Transfers and ATM | 5 |
| 2.5 | Backdated edits and snapshot writer | 9 |

Contract in: C2, C3. Contract out: `statement_imports` ids that Phase 3 and Phase 4 match against.

### Phase 3. Module D

| Sub-phase | Scope | Edges |
|---|---|---|
| 3.1 | Card vault migrated from credit `bank_accounts`, cycles | |
| 3.2 | Settlement FIFO MAD, TAD, unbilled, overpayment | 1 |
| 3.3 | Three refund scenarios | 2 |
| 3.4 | EMI and no-cost EMI | 3 |
| 3.5 | Rewards rules JSONB, fees, add-ons, cycle versioning | 4 |

### Phase 4. Module F

| Sub-phase | Scope | Edges |
|---|---|---|
| 4.1 | Migrate `recurring_payments` into `subscriptions` | |
| 4.2 | Free-trial shield T-72h and T-24h | |
| 4.3 | FX charge, markup, 18 percent GST, mid-cycle cancel | 11 |
| 4.4 | Match charges to journal lines | 10 |
| 4.5 | Failed UPI reversal and merchant refund | 7 |

Mandate thresholds from C11 land in 4.2 as data, enforced in 4.5's payment flag.

### Phase 5. Module B

| Sub-phase | Scope | Edges |
|---|---|---|
| 5.1 | `MarketDataProvider`, AMFI NAV, Kite session with morning re-auth, staleness badge. Remove `NSE_MOCK` from production | |
| 5.2 | FIFO lots and corporate actions | 12 |
| 5.3 | Dividends, switch, STP, SWP | 13 |
| 5.4 | T+1 and pledges | 14 |
| 5.5 | Newton-Raphson XIRR, MF overlap, SIP step-up. Result only via `calculation_runs` | |

XIRR: solve `NPV(r) = 0`, `r_{n+1} = r_n - NPV/NPV'`, stop when `|NPV| <= 0.0001` money units or after 100 iterations. Failure returns a calculation row with `converged: false` and the UI says the rate is unavailable.

### Phase 6. Module C

| Sub-phase | Scope | Edges |
|---|---|---|
| 6.1 | Holiday calendar, provider fallback to EOD swing | |
| 6.2 | MIS vs CNC charge engine, DP fee guardrail | |
| 6.3 | Score, two names, three targets, stop, circuit breaker at 78 | |
| 6.4 | HITL confirm, shadow default | |
| 6.5 | 15:05 IST square-off and overnight trap | 15 |

`lightweight-charts` is added in 6.1 with the reason in AD-07.

### Phase 7. Module E

| Sub-phase | Scope | Edges |
|---|---|---|
| 7.1 | Policy tables and vault encryption for policy numbers | |
| 7.2 | PDF/HR booklet parse into HITL proposals, chunk insert | |
| 7.3 | GST 0 percent on individual health and life, 18 percent on group and motor. 80D link flags employer-paid amounts as ineligible | |
| 7.4 | Grace, NCB, employer exit simulator | 17 |
| 7.5 | Nominee audit across policies, bank, and (when present) folios | |

### Phase 8. Modules G and H

| Sub-phase | Scope | Edges |
|---|---|---|
| 8.1 | Loan schedule, floating reset, part-prepayment | 16 |
| 8.2 | FY 2026-27 tax engine, old vs new, advance tax | C9 |
| 8.3 | Goals, inflation corpus, required SIP | |
| 8.4 | Asset links, drift, redemption | 18 |
| 8.5 | Multi-currency travel budgets | |

`ForecastingPage.tsx` and `TaxEnginePage.tsx` stop displaying LLM-invented totals in 8.2 and 8.3. Narrative text may remain if every number is a citation.

### Phase 9. AI

| Sub-phase | Scope |
|---|---|
| 9.1 | Preflight against `GET /v1/models`, registry fallback, embedding width |
| 9.2 | Five-stage pipeline and numeric validator |
| 9.3 | SSE drawer and `/app/chat` |
| 9.4 | Read tools and HITL-gated write tools |
| 9.5 | Memory, traces, observability counters |

Update `server/routes/ai.ts` and `CLAUDE.md` together when the live model set changes.

### Phase 10. Module I

| Sub-phase | Scope |
|---|---|
| 10.1 | Eight-section command dashboard fed by calculation ids |
| 10.2 | Alert center: SIP/EMI/subscription balance guard, card dues, trials, trade triggers, renewals, budget burn |
| 10.3 | Encrypted backup export and restore drill |
| 10.4 | Optional Next.js migration, only after checkpoint `BUILD_EXECUTION` approval. Otherwise this sub-phase is an explicit keep-Vite sign-off |

### Phase 11. Calibration

| Sub-phase | Scope |
|---|---|
| 11.1 | Dual-horizon grader at 15:40 and 15:45 IST |
| 11.2 | Weekly strategy proposal, Tier 2, one-click rollback to the previous `strategy_versions` row |
| 11.3 | `ai_episodic_memory` and advisor feedback ledger |
| 11.4 | External rules freshness (cards, RBI mandates, tax) as checkpoint `RULES_FRESHNESS` |
| 11.5 | Paper-trading promotion after 20 trading days |

---

## 7. Phase 1 prompt index

| Prompt | Scope |
|---|---|
| [Phase 1 master prompt](prompts/phase-01/PHASE_01_MASTER.md) | Order, boundaries, verification |
| [1.1](prompts/phase-01/subphase-1.1.md) | Decimal precision and transport |
| [1.2](prompts/phase-01/subphase-1.2.md) | Journal and backfill |
| [1.3](prompts/phase-01/subphase-1.3.md) | Auth, sessions, CSRF, vault |
| [1.4](prompts/phase-01/subphase-1.4.md) | Provider integration parity |
| [1.5](prompts/phase-01/subphase-1.5.md) | Consolidated runtime |
| [1.6](prompts/phase-01/subphase-1.6.md) | HITL and approvals inbox |
| [1.7](prompts/phase-01/subphase-1.7.md) | Real PostgreSQL CI |

## 8. PDF build

Run `npm run docs:pdf` to compile the current plan and prompts into `docs/MASTER_BUILD_PLAN.pdf`. Audits and prior verification reports remain available in `docs/audit/` and `docs/verification/`.

## 9. Resume Phase 1

Start with the earliest gate that lacks evidence from the current stack. The archived 1.1 report is useful for reconstructing historical data cases. Verify those cases using the current Prisma, PostgreSQL, Express, and React paths, record the result, and only implement missing work.
