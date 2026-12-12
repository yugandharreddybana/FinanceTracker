# Master Build Plan

**Product:** Unified Personal Finance Ecosystem (one-stop financial command center)
**Repository:** FinanceTracker
**Plan version:** Step 0, 2026-12-12, revised the same day to remove the Express middleware. Grounded in `docs/audit/EXISTING_APP_AUDIT.md` section 12.
**Status:** HITL pause. Phase 1.1 is not started.

This file is the architecture blueprint. Copy-paste execution prompts for Phase 1 live in `docs/prompts/phase-01/`. Prompts for Phases 2–11 are generated at the previous phase sign-off, against the files that exist then, and this PDF is rebuilt.

---

## 1. Executive architecture

### 1.1 Decisions

**AD-01. Shell stays Vite through Phase 9.** The audited frontend is React 19 + Vite 6 + React Router 7 + Tailwind 4 + Recharts, deployed from `packages/frontend`. Rewriting it to Next.js before the ledger is correct would fork every page. New UI ships in the existing SPA. A Next.js App Router move is allowed only after a Tier 2 HITL approval on checkpoint `BUILD_EXECUTION`, with route-parity Playwright tests. Until that approval, Next.js is not a dependency.

**AD-02. One datastore: Supabase PostgreSQL.** Schema `finance_app` is owned by Flyway under `backend/src/main/resources/db/migration/`. Runtime JDBC uses the Supabase transaction pooler (`DB_URL`, port 6543, `prepareThreshold=0`, `currentSchema=finance_app`). Flyway uses a direct connection (`DB_DIRECT_URL`, port 5432) because transaction-mode PgBouncer drops session state (`SET search_path`, advisory locks). Redis is not part of the target. Sessions, rate limits, job locks, and the TTL cache are tables.

**AD-03. Two runtimes only.** React in `packages/frontend` calls Spring Boot in `backend/` over HTTPS. Spring Boot reads and writes Supabase. There is no Express process, no `proxyToBackend()`, and no `server/` directory after Sub-Phase 1.5. Money mutations, journals, HITL, vault, NVIDIA calls, Stripe, and quotes run in Java with `BigDecimal` and `RoundingMode.HALF_EVEN`. The React app uses `decimal.js` for display and input checks and never treats a money field as a `number`. JSON money is a string on the wire.

**AD-04. LLMs do not do arithmetic.** Every figure shown in the UI or placed in a prompt comes from `finance_app.calculation_runs` or from a column written by Java. Forecast and tax numbers stay on the existing endpoints until Phases 8 and 9 replace the arithmetic. Phase 1.4 moves those endpoints from `server/routes/ai.ts` into `AiController` without changing the model string `meta/llama-3.3-70b-instruct`. Phase 9 changes that string and `CLAUDE.md` together.

**AD-05. Zero-loss migrations.** Flyway versions after V14 only add columns, add tables, or widen numeric types. Drops wait until the replacement phase has signed off and a row-count check matches. Each migration raises if a checksum drifts.

**AD-06. No new runtime mocks.** Tests use PostgreSQL and HTTP fixtures under `backend/src/test/resources/fixtures/`. The `NSE_MOCK` map is ported with the quote controller so the investments page keeps working, then removed from the production profile in Phase 5. Do not add another catalog like it.

**AD-07. Dependencies allowed only where the tree cannot do the job.**

| Package | Where | Why |
|---|---|---|
| `decimal.js` | `packages/frontend/` in Phase 1.1 | No fixed-precision decimal library is installed. Backend math is `BigDecimal`, which is already in the JDK. |
| `com.stripe:stripe-java` | `backend/pom.xml` in Phase 1.4 | Stripe is Node-only today. The webhook has to move with the middleware deletion. |
| `spring-boot-starter-webflux` | `backend/pom.xml` in Phase 1.4, client only | `WebClient` calls NVIDIA and Alpha Vantage. The HTTP server stays Spring MVC. `SseEmitter` is already in `spring-boot-starter-web`. |
| `lightweight-charts` | `packages/frontend/` in Phase 6 | Recharts cannot draw candlesticks. Not added before Phase 6. |
| Testcontainers PostgreSQL | `backend/` test scope in Phase 1.7 | H2 does not implement deferred constraint triggers or `NUMERIC` the way PostgreSQL does. |

Request bodies are checked with Jakarta Bean Validation (`spring-boot-starter-validation` is already a dependency). There is no Node process left to host Zod.

Python is not introduced.

### 1.2 Runtime after Phase 1

```
Browser Vite SPA :5174  (Vercel in production)
  VITE_API_URL = Spring origin, https in production
  credentials: include
  cookies: auth_token, refresh_token (HttpOnly)
           csrf_token (readable, copied to X-CSRF-Token)
  Production cookies: SameSite=None; Secure
  Localhost cookies: SameSite=Lax
        |
        |  no Vite proxy, no Express
        v
Spring Boot :8081  bind 0.0.0.0:$PORT
  CORS: exact frontend origins, allowCredentials
  BigDecimal HALF_EVEN
  WebClient -> NVIDIA NIM (key only on this process)
  SseEmitter for /api/ai/chat-stream and /api/finance/mcp/sse
  Flyway via DB_DIRECT_URL (direct 5432)
  Hikari via DB_URL (transaction pooler 6543)
        |
        v
Supabase PostgreSQL schema finance_app
  pgvector enabled
```

`JAVA_ALLOWED_ORIGINS` becomes the browser origins (`http://localhost:5174` and the Vercel URL), not `http://localhost:4000`.

### 1.3 Module map (where it lands)

| Module | Phase | Builds on |
|---|---|---|
| A Cash, payslips, ingest, transfers | 2 | Phase 1 journal |
| D Cards, refunds, EMI, rewards | 3 | A + bank_accounts |
| F Subscriptions, trials, e-mandates | 4 | recurring_payments rows |
| B Investments, FIFO, XIRR | 5 | investments rows |
| C Trade engine | 6 | B prices, HITL tier 2 |
| E Insurance | 7 | vault, HITL ingestion, pgvector |
| G Goals + H Loans/tax | 8 | journal, lots, policies |
| AI router, chatbot, traces | 9 | calculation_runs, HITL |
| I Dashboard, alerts, backups | 10 | all modules |
| Self-improving grader | 11 | C + HITL checkpoint 5 |

### 1.4 Chatbot flow (Phase 9 behavior, contract frozen now)

Two surfaces, one pipeline:

1. **Quick drawer.** `CommandPalette.tsx` gains a finance mode on Ctrl/Cmd+K. It sends the active `/app/<tab>` id, the visible entity id if any, and the user text. It does not send raw rows. The server loads rows.
2. **Workspace.** Route `/app/chat` (and a later `/chat` alias if AD-01 is approved). Threads, pin, search, evidence inspector.

Pipeline, in order, no step skipped:

1. **Intent.** `FAST_ROUTER` returns a Zod object: modules, read tools, whether a write is requested, risk tier. On router failure, use `DEEP_REASONER` once, then refuse.
2. **Deterministic pass.** Java builds `VerifiedFinancialContext`: calculation ids, record ids, as-of timestamps, and the string `"missing"` for absent inputs. The model does not receive unrounded floats.
3. **External research.** Only if the intent needs a fact not in the database. Fetcher uses the SSRF allowlist from Phase 1.3. Each hit stores URL, retrieved-at, and content hash.
4. **Synthesis.** `DEEP_REASONER` may quote only ids and URLs from steps 2 and 3. Tools that write return a HITL proposal, not a committed row.
5. **Validator.** A Java checker scans the answer for numbers. Every number must equal a `calculation_runs.result_json` value or a cited external figure. On mismatch the user sees a refusal plus the missing id. The draft is stored, not shown as fact.

Stream: `POST /api/ai/chat-stream` returns `text/event-stream` from an `SseEmitter`. Events: `trace`, `token`, `card`, `hitl`, `error`, `done`. Phase 1.4 preserves the current event behavior while moving the handler off Express. Phase 9 adds the structured events if the ported stream is still a raw token pipe. The NVIDIA key never reaches the browser.

`GET /api/ai/preflight` (Phase 9) calls NVIDIA `GET /v1/models`, compares slugs in `ai_model_registry`, and returns per-role `ok | fallback | down`. The UI offers a one-click fallback that writes the registry through a Tier 1 HITL item.

Uploads: `DOC_PARSER` for PDF/CSV, `VISION_ANALYZER` for images. Parsed fields are proposals in checkpoint `DOCUMENT_INGESTION`, never auto-posted.

Memory: `ai_episodic_memory` stores summaries and record ids. A fresh-data rule: if the cited calculation is older than the latest journal line for that user, the tool reruns the calculation before answering.

### 1.5 HITL governance flow

Tables `hitl_action_queue` and `hitl_audit_log` (Phase 1.6). UI: `/app/approvals` calling Spring directly, and from Phase 9 an inline card in the chat stream.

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
| 8 | `BUILD_EXECUTION` | 2 | This program. Step 0 stops here |

Decision API (Phase 1.6): `POST /api/finance/hitl/{id}/approve`, `/edit`, `/reject` on Spring. The React page calls `VITE_API_URL` with the CSRF header. Edit sends the full replacement JSON. Spring stores `diff_json` computed in Java. `hitl_audit_log` is append-only via PostgreSQL rules, same pattern as `audit_logs`.

Tier 2 approve re-checks ownership with Bean Validation, re-runs the deterministic calculator, and posts the journal. It does not trust numbers inside `proposal_json`. Phase 1.6's approve handler records the decision and does not post. Later phases register the poster.

### 1.6 Existing app delta matrix

| Capability | Today | Target | Phase |
|---|---|---|---|
| Money type | `NUMERIC(15,2)`, JS `number` | `NUMERIC(18,4)` money, `NUMERIC(18,6)` units/NAV/FX, JSON strings | 1.1 |
| Ledger | Single `transactions.amount` | Balanced journal + transaction header projection | 1.2 |
| API hop | Browser to Express to Spring | Browser to Spring. `server/` deleted | 1.3, 1.4, 1.5 |
| Sessions | Redis or RAM refresh tokens in Express | `refresh_sessions` hash in Supabase, set by Spring | 1.3 |
| CSRF | None. Spring CSRF disabled | Double-submit cookie in Spring. `SameSite=None; Secure` in production | 1.3 |
| Secret storage | `KEY_ENCRYPTION_SECRET` unused | `secret_vault` AES-256-GCM in Spring | 1.3 |
| AI, Stripe, quotes | `server/routes/ai.ts`, `billing.ts`, `investment.ts` | `AiController` (`WebClient`, `SseEmitter`), `BillingController`, `QuoteController` | 1.4 |
| HITL | None | Queue, audit, `/app/approvals` calling Spring | 1.6 |
| Tests | `tsc`, H2 unit tests, Playwright UI | PostgreSQL 16 integration. No `server/test` | 1.7 |
| Statement ingest | None | SHA-256 + opening/credits/debits/closing | 2.1 |
| Payslips | Income source amount only | Gross-to-net lines | 2.2 |
| Reimbursements | None | Split + counterparty | 2.3 |
| Transfers / ATM | Could look like spend | Net-worth neutral postings | 2.4 |
| Net-worth history | Client float estimate | Immutable snapshots | 2.5 |
| Cards | `bank_accounts` credit columns | Vault, cycle, MAD/TAD, refunds, EMI, rewards | 3 |
| Subscriptions | `recurring_payments` | Trials, FX, e-mandate flags | 4 |
| Investments | Average price, mock quotes | Lots, XIRR, AMFI/Kite, CAS fallback | 5 |
| Trading | None | Two-name engine, MIS/CNC charges, 15:05 IST | 6 |
| Insurance | None | Policy vault, 80D, job-switch, nominees | 7 |
| Loans / tax / goals | Simple loan + LLM tax page | Reset schedule, FY 2026-27 engine, goals | 8 |
| AI | One model, LLM math | Six roles, five-stage pipeline, SSE | 9 |
| Command center | Dashboard widgets | 8 sections, alerts, encrypted backup | 10 |
| Calibration | None | Graders, rollback, 20-day paper gate | 11 |

---

## 2. Precision rules

| Kind | SQL | Examples | Round |
|---|---|---|---|
| Money | `NUMERIC(18,4)` | Amounts, balances, premiums, fees, tax, reward cash value, EMI | `HALF_EVEN` to scale 4 at persistence |
| Quantity, NAV, FX | `NUMERIC(18,6)` | MF units, NAV, FX rate, share quantity | `HALF_EVEN` to scale 6 |
| Rate (percentage points) | `NUMERIC(9,6)` | 8.500000 means 8.5 percent APR | `HALF_EVEN` to scale 6 |
| Confidence | `NUMERIC(3,2)` | Model confidence 0.00–1.00 | Unchanged. Not money |
| Intermediate | Java `MathContext(28, HALF_EVEN)` or decimal.js precision 28 | Products before the final round | Round only when writing a column or a `calculation_runs` output |

JSON money is a string matching `^-?\d{1,14}(\.\d{1,4})?$`. Quantity strings match `^-?\d{1,12}(\.\d{1,6})?$`. Jackson must read a numeric token with `getDecimalValue()` (exact token text) and must write `BigDecimal` as a JSON string. A `double` field is a defect.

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

`investments.quantity` is `NUMERIC(15,8)` today. Narrowing to scale 6 is not lossless. Phase 1.1 aborts if any row has more than 6 digits after the decimal point, and lists the ids. It does not round those rows silently.

---

## 3. Target PostgreSQL schema

Schema: `finance_app`. Extensions: `vector` (pgvector). Existing V1–V14 tables remain. New objects start at Flyway **V15**.

### 3.1 Phase 1 alters (V15, Sub-Phase 1.1)

Money columns widened in place (`USING col::numeric(18,4)`):

- `bank_accounts.balance`, `credit_limit`, `min_payment`
- `budgets.budget_limit`, `spent`, `rollover_amount`, `per_transaction_limit`
- `income_sources.amount`
- `investments.average_price`, `current_price`
- `loans.total_amount`, `remaining_amount`, `monthlyemi`
- `recurring_payments.amount`
- `savings_goals.target`, `current_amount`
- `transactions.amount`

Rates widened (`USING col::numeric(9,6)`):

- `bank_accounts.apr`
- `loans.interest_rate`

Quantity, abort-if-not-representable, then:

- `investments.quantity` → `NUMERIC(18,6)`

`transactions.confidence` stays `NUMERIC(3,2)`.

`audit_logs.timestamp`: if `data_type` is `character varying` or `text`, convert with `NULLIF(timestamp,'')::timestamptz`. If any row fails, raise. If already `timestamp with time zone`, skip.

`CREATE EXTENSION IF NOT EXISTS vector` runs in V15. If the role lacks permission, Flyway fails on purpose. Enable `vector` in the Supabase project before applying V15.

Pre and post checks inside V15: for each altered money column, `count(*)` and `sum(col)` are equal before and after (sum compared at scale 4). A mismatch raises.

JSONB money inside `loans.payments` and `recurring_payments.history` is rewritten by a Java migrator invoked from a Flyway Java callback or a one-shot `ApplicationRunner` guarded by a `schema_flags` row, not by a lossy SQL cast. Each numeric field becomes a scale-4 string. Unparseable values abort and leave the transaction rolled back.

Rollback (manual, not a Flyway version): reverse alters back to `NUMERIC(15,2)` only if every value still fits (`scale(col) <= 2` and `precision` fits). Otherwise refuse. Journal tables added later are dropped only if they contain zero rows, or if their backfill flag is cleared and the projection still matches `transactions`.

### 3.2 Ledger (V16, Sub-Phase 1.2)

```sql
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
```

Deferred constraint trigger `trg_journal_balanced` on `journal_lines` calls `finance_app.enforce_journal_balance()` and raises `check_violation` unless debits equal credits and currencies match the entry.

`calculation_runs`:

```sql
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
```

Id format: `calc_<domain>_<yyyyMMdd>_<8 hex>`. Domain is lowercase (`journal_post`, `xirr`, `emi`, `tax_fy2026`).

Backfill (same migration, one transaction): for each `transactions` row, post source_type `TRANSACTION`, source_id = transaction id.

- `type = expense`: debit `EXPENSE:<category or UNCATEGORIZED>`, credit `ASSET:BANK:<account or SUSPENSE>`.
- `type = income`: debit `ASSET:BANK:<account or SUSPENSE>`, credit `INCOME:<category or UNCATEGORIZED>`.
- Amount is `abs(amount)` at scale 4. Zero amounts are skipped and listed in the migration report table `finance_app.migration_reports`.
- Do not also journal `bank_accounts.balance`. That would double count. Balances stay checkpoints until Phase 2.5 compares them to the journal.

Historical transactions keep their ids and API shape. New writes in `TransactionService` post the journal in the same transaction. Failure rolls both back.

`content_sha256` is SHA-256 of UTF-8:

```
v1|userId|sourceType|sourceId|entryDate|currency|lineNo:side:accountCode:amount
```

lines sorted by `line_no`, amount in plain scale-4 form.

### 3.3 Security tables (V17, Sub-Phase 1.3)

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

### 3.4 HITL and model registry (V18, Sub-Phase 1.4)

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

Rules `no_update_hitl_audit_log` and `no_delete_hitl_audit_log` match the V2 pattern (`DO INSTEAD NOTHING`).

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

Seed rows (not used by `AiController` until Phase 9, except that Phase 1.4 keeps calling `meta/llama-3.3-70b-instruct` directly):

| role | slug | fallback_slug |
|---|---|---|
| FAST_ROUTER | `nvidia/nemotron-3.5-lightning-30b-a3b` | `perplexity-ai/perplexity-decider-v1.3` |
| DEEP_REASONER | `moonshotai/kimi-k3.1-pro` | `nvidia/nemotron-3-ultra-550b-a55b` |
| DOC_PARSER | `nvidia/nemotron-3.5-parse` | null |
| VISION_ANALYZER | `nvidia/nemotron-3.5-super-vl-120b-a12b` | null |
| EMBEDDER | `nvidia/nemotron-3.5-embed-8b` | null |
| RERANKER | `nvidia/nemotron-3.5-rerank-8b` | null |

`embedding_dimensions` stays null until Phase 9 preflight probes one embedding and records the width. Do not guess it.

### 3.5 Embeddings (V19, Sub-Phase 1.4)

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

### 3.6 Snapshots (V16 includes the table, writer is Phase 2.5)

```sql
CREATE TABLE finance_app.net_worth_snapshots (
    id            VARCHAR(64) PRIMARY KEY,
    user_id       VARCHAR(255) NOT NULL,
    as_of_date    DATE NOT NULL,
    currency      CHAR(3) NOT NULL,
    assets        NUMERIC(18,4) NOT NULL,
    liabilities   NUMERIC(18,4) NOT NULL,
    net           NUMERIC(18,4) NOT NULL,
    calculation_id VARCHAR(64) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, as_of_date, currency),
    CHECK (net = assets - liabilities)
);
```

No UPDATE/DELETE rules: a wrong snapshot is reversed by inserting a replacement row for a new calculation, never by editing history. Phase 2.5 defines the replacement protocol for backdated edits (edge 9). The table is empty after Phase 1.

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
4. Flyway `ddl-auto` stays `validate`.
5. A down script lives in the phase prompt. It is not auto-applied.

---

## 4. Edge-case matrix (Section 8)

All 18 are mapped. Test files are created in the named sub-phase. Prompt files for Phases 2–11 are created when the prior phase signs off. The paths are reserved now so the matrix does not drift.

| # | Edge | Sub-phase | Prompt (when generated) | Test files |
|---|---|---|---|---|
| 1 | Card bill settlement. Liability transfer. FIFO apply cash to MAD, then TAD, then unbilled, then overpayment. Alert if a payment forfeits interest-free days | 3.2 | `docs/prompts/phase-03/subphase-3.2.md` | `backend/src/test/java/com/financetracker/edge/Edge01CardSettlementTest.java`, `e2e/edge/edge-01-card-settlement.spec.ts` |
| 2 | RBI three refund paths: merchant reversal, issuer chargeback, partial. Each path has its own journal, not a deleted purchase | 3.3 | `docs/prompts/phase-03/subphase-3.3.md` | `backend/src/test/java/com/financetracker/edge/Edge02CardRefundsTest.java`, `e2e/edge/edge-02-card-refunds.spec.ts` |
| 3 | Card EMI and no-cost EMI. Limit stays blocked by outstanding principal. No-cost subsidy is a separate income line, not a fake zero rate | 3.4 | `docs/prompts/phase-03/subphase-3.4.md` | `backend/src/test/java/com/financetracker/edge/Edge03CardEmiTest.java`, `e2e/edge/edge-03-card-emi.spec.ts` |
| 4 | Reward redemption, annual fee, add-on cards, billing-cycle edit. Cycle edit does not rewrite posted journals. It versions the cycle | 3.5 | `docs/prompts/phase-03/subphase-3.5.md` | `backend/src/test/java/com/financetracker/edge/Edge04RewardsAndCycleTest.java`, `e2e/edge/edge-04-rewards-cycle.spec.ts` |
| 5 | Internal transfer and ATM withdrawal. Transfer is asset-to-asset. ATM is asset-to-cash. Neither is an expense. Fees are a separate expense line | 2.4 | `docs/prompts/phase-02/subphase-2.4.md` | `backend/src/test/java/com/financetracker/edge/Edge05TransfersTest.java`, `e2e/edge/edge-05-transfers.spec.ts` |
| 6 | Split bills and reimbursements. Payer books the full expense and a receivable. Receipt settles the receivable. Net expense is the payer's share | 2.3 | `docs/prompts/phase-02/subphase-2.3.md` | `backend/src/test/java/com/financetracker/edge/Edge06SplitsTest.java`, `e2e/edge/edge-06-splits.spec.ts` |
| 7 | Failed UPI auto-reversal and merchant refund. Failure posts a reversing pair. A refund after success is a new entry, not a delete | 4.5 | `docs/prompts/phase-04/subphase-4.5.md` | `backend/src/test/java/com/financetracker/edge/Edge07UpiReversalTest.java`, `e2e/edge/edge-07-upi-reversal.spec.ts` |
| 8 | Salary gross-to-net. Payslip lines sum to gross. Deductions sum to gross minus net. Net posts to the bank asset | 2.2 | `docs/prompts/phase-02/subphase-2.2.md` | `backend/src/test/java/com/financetracker/edge/Edge08PayslipTest.java`, `e2e/edge/edge-08-payslip.spec.ts` |
| 9 | Backdated edit. Original journal is reversed. New journal uses the edited date. Snapshots on or after that date are superseded by new rows. Old snapshot rows stay | 2.5 | `docs/prompts/phase-02/subphase-2.5.md` | `backend/src/test/java/com/financetracker/edge/Edge09BackdatedSnapshotTest.java`, `e2e/edge/edge-09-backdated.spec.ts` |
| 10 | Subscription charge matches a ledger line by hash (merchant, amount, currency, date window). Unmatched charges stay `UNMATCHED` | 4.4 | `docs/prompts/phase-04/subphase-4.4.md` | `backend/src/test/java/com/financetracker/edge/Edge10SubscriptionMatchTest.java`, `e2e/edge/edge-10-subscription-match.spec.ts` |
| 11 | FX subscription and mid-cycle cancel. Charge stores FX rate scale 6 and INR amount scale 4, plus card forex markup and 18 percent GST as separate lines. Cancel prorates with `HALF_EVEN` | 4.3 | `docs/prompts/phase-04/subphase-4.3.md` | `backend/src/test/java/com/financetracker/edge/Edge11FxSubscriptionTest.java`, `e2e/edge/edge-11-fx-subscription.spec.ts` |
| 12 | Corporate actions and FIFO lots. Bonus, split, and merger rewrite lot quantities at scale 6. Disposal consumes oldest open lot | 5.2 | `docs/prompts/phase-05/subphase-5.2.md` | `backend/src/test/java/com/financetracker/edge/Edge12FifoCorporateActionsTest.java`, `e2e/edge/edge-12-fifo.spec.ts` |
| 13 | Dividends, MF switch, STP, SWP. Dividend is income. Switch is a disposal plus a purchase at the same NAV timestamp. STP/SWP are scheduled orders, not one blended lot | 5.3 | `docs/prompts/phase-05/subphase-5.3.md` | `backend/src/test/java/com/financetracker/edge/Edge13DividendAndSwitchTest.java`, `e2e/edge/edge-13-mf-orders.spec.ts` |
| 14 | T+1 settlement and pledged shares. Quantity is `PENDING_SETTLEMENT` until T+1. Pledged quantity cannot be sold. It remains in net worth | 5.4 | `docs/prompts/phase-05/subphase-5.4.md` | `backend/src/test/java/com/financetracker/edge/Edge14SettlementAndPledgeTest.java`, `e2e/edge/edge-14-pledge.spec.ts` |
| 15 | NSE holiday calendar, overnight event trap, auto square-off 15:05 IST. MIS positions flatten at 15:05 Asia/Kolkata on a trading day. A holiday has no session. An event after the cash close blocks new MIS until the next open | 6.5 | `docs/prompts/phase-06/subphase-6.5.md` | `backend/src/test/java/com/financetracker/edge/Edge15NseSessionTest.java`, `e2e/edge/edge-15-square-off.spec.ts` |
| 16 | Floating-rate reset and part-prepayment. EMI recalculates from the outstanding principal and the new rate. Prepayment cuts principal on that date. Schedule rows after the event are rewritten as new rows. Posted interest journals stay | 8.1 | `docs/prompts/phase-08/subphase-8.1.md` | `backend/src/test/java/com/financetracker/edge/Edge16LoanResetTest.java`, `e2e/edge/edge-16-loan-reset.spec.ts` |
| 17 | Insurance grace period, NCB reset, employer exit. Grace keeps cover with a warning. A claim in the year resets NCB. Employer exit starts the job-switch gap simulator and a Tier 2 alert | 7.4 | `docs/prompts/phase-07/subphase-7.4.md` | `backend/src/test/java/com/financetracker/edge/Edge17InsuranceExitTest.java`, `e2e/edge/edge-17-insurance.spec.ts` |
| 18 | Goal-linked asset drift and redemption. Drift is target minus linked value, both scale 4. Redemption posts a journal and reduces the link. The goal progress uses the calculation id | 8.4 | `docs/prompts/phase-08/subphase-8.4.md` | `backend/src/test/java/com/financetracker/edge/Edge18GoalDriftTest.java`, `e2e/edge/edge-18-goal-drift.spec.ts` |

Phase 1 tests that protect the kernel these edges sit on:

| Test | Sub-phase | File |
|---|---|---|
| Numeric widen checksum | 1.1 | `backend/src/test/java/com/financetracker/precision/NumericPrecisionMigrationTest.java` |
| Quantity scale abort | 1.1 | same class, method `abortsWhenQuantityScaleExceedsSix` |
| Journal balance trigger | 1.2 | `backend/src/test/java/com/financetracker/ledger/JournalBalanceTest.java` |
| Transaction backfill equality | 1.2 | `backend/src/test/java/com/financetracker/ledger/TransactionBackfillTest.java` |
| CSRF and vault roundtrip | 1.3 | `backend/src/test/java/com/financetracker/security/SecretVaultTest.java`, `backend/src/test/java/com/financetracker/security/CsrfCookieFilterTest.java` |
| HITL tier 2 does not apply itself | 1.4 | `backend/src/test/java/com/financetracker/hitl/HitlGateTest.java` |
| PostgreSQL harness | 1.5 | `backend/src/test/java/com/financetracker/support/PostgresIntegrationTest.java` |

---

## 5. Cross-phase interface contracts

Later phases call these. They do not invent parallel money paths.

**C1. Money JSON.** Outputs are strings. Inputs accept a string or a JSON number token parsed with `getDecimalValue()`. Reject `NaN`, exponents that do not fit the scale, and objects.

**C2. Posting.** `JournalService.post(PostingCommand)` is the only insert path into `journal_lines`. Modules pass `source_type`, `source_id`, lines, and a `calculation_id` created by `CalculationService.record(...)`.

**C3. Reversal.** `JournalService.reverse(entryId, reason)` posts a new entry with `reversal_of` set and swapped sides. It does not delete lines.

**C4. HITL.** `HitlService.propose(...)` returns the queue id. Tier 2 callers stop. The approve handler in the owning module is registered by checkpoint. Phase 1 registers no financial approve handler except a no-op self-test proposal used by `HitlGateTest`.

**C5. Citations.** AI prompts may include `calculation_id`, `journal_entries.id`, `hitl_action_queue.id`, and external `{url, retrieved_at}`. They may not include raw vault plaintext.

**C6. Idempotency.** Header `X-Idempotency-Key` is read by `TransactionController` (Express only forwards it today). Journal originals are unique on `(user_id, source_type, source_id)`.

**C7. Auth.** The browser calls Spring only, at `VITE_API_URL`, with `credentials: 'include'`. Spring sets HttpOnly `auth_token` and `refresh_token`. Production uses `SameSite=None; Secure` because Vercel and Railway are different sites. Localhost uses `SameSite=Lax`. CSRF is the double-submit cookie enforced in Spring. There is no system JWT and no Express hop. `find-user` is not a browser route.

**C8. Time.** Business calendars use `Asia/Kolkata`. Database timestamps are `timestamptz` UTC. NSE square-off is 15:05 IST. Intraday grade is 15:40 IST. Swing grade is 15:45 IST.

**C9. Tax constants (Phase 8, frozen).** FY 2026-27. Equity intraday is slab income. Equity STCG is 20 percent. Equity LTCG is 12.5 percent on gains above INR 125000.0000. Section 80D applies in the old regime only and excludes premiums the employer paid. Advance tax uses the statutory quarterly dates for that FY. The engine writes a `calculation_runs` row. The LLM may explain it and may not recompute it.

**C10. Trade constants (Phase 6, frozen).** Score below 78 refuses a plan. Product is `MIS` or `CNC`. Three targets plus one stop, all prices scale 4. CNC plans that cannot clear DP charges on the stated capital are refused. Default mode is `SHADOW`. Live promotion requires 20 NSE trading days and checkpoint `TRADE_EXECUTION`.

**C11. Mandate constants (Phase 4, frozen).** General e-mandate above INR 15000.0000, or insurance, MF, or card mandate above INR 100000.0000, is stored as `MANUAL_AFA_REQUIRED`. The app does not collect AFA. It flags the row.

**C12. Model constant.** Until Phase 9, runtime chat uses `meta/llama-3.3-70b-instruct` only, from `AiController` after Phase 1.4.

**C13. Middleware is gone after Phase 1.5.** Later phases add controllers under `backend/src/main/java/com/financetracker/`. They do not recreate `server/`. A path that still contains `VITE_MIDDLEWARE_URL` or `proxyToBackend` is a failed sign-off.

---

## 6. Roadmap

Phases 2 to 11 each have 3 to 5 sub-phases. Phase 1 has seven because the middleware cutover is part of the kernel. A sub-phase is independently testable and stops for HITL before the next one starts. Prompts under `docs/prompts/phase-01/` are the Phase 1 execution source. Later prompt directories are created at sign-off.

### Phase 1. Kernel and middleware removal (prompts exist)

| Sub-phase | Scope | Sign-off |
|---|---|---|
| 1.1 | V15 precision, pgvector extension, decimal strings from Spring, `decimal.js` in React | Checksums match. Frontend `tsc` clean. Playwright smoke still logs in through the current middleware (it is not deleted yet) |
| 1.2 | V16 journal and backfill inside Spring. No new Express route | Trigger rejects imbalance. Backfill debits equal credits |
| 1.3 | Browser calls Spring for auth and finance. CORS, HttpOnly cookies, CSRF, Supabase `DB_URL` / `DB_DIRECT_URL`, vault, refresh sessions | Login from Vite on port 5174 sets cookies. A mutation without `X-CSRF-Token` is 403. Flyway uses the direct URL |
| 1.4 | Move AI (`WebClient` + `SseEmitter`), Stripe, quotes, SendGrid, seeds, MCP SSE, and smart-add normalization into Spring. Point every frontend service at `VITE_API_URL` | Chat stream emits SSE. Stripe webhook verifies a signature. No frontend file reads `VITE_MIDDLEWARE_URL` |
| 1.5 | Delete `server/`, the root workspace entry, the middleware Railway start, and the Node CI job. Update `CLAUDE.md` | `rg` finds no `server/` directory and no `proxyToBackend`. `npm run docs:pdf` still works |
| 1.6 | V18 HITL + registry, V19 `document_chunks`, `/app/approvals` | Tier 2 approve writes no journal line. The page calls Spring |
| 1.7 | Testcontainers PostgreSQL 16 with pgvector, CI job | `mvn test` on PostgreSQL covers the journal trigger and the audit-log rule |

Out of Phase 1: card lifecycle, broker sync, tax engine rewrite, the six-role router, Next.js, changing `NVIDIA_MODEL`.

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

This phase updates `AiController` and `CLAUDE.md` together when the live model set changes. `server/routes/ai.ts` does not exist after Phase 1.5.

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

| File | Role |
|---|---|
| `docs/prompts/phase-01/PHASE_01_MASTER.md` | Order, boundaries, contracts |
| `docs/prompts/phase-01/subphase-1.1.md` | Precision |
| `docs/prompts/phase-01/subphase-1.2.md` | Journal |
| `docs/prompts/phase-01/subphase-1.3.md` | Direct Spring auth, CORS, CSRF, Supabase pooler |
| `docs/prompts/phase-01/subphase-1.4.md` | AI, Stripe, quotes, SSE moved into Spring |
| `docs/prompts/phase-01/subphase-1.5.md` | Delete `server/` |
| `docs/prompts/phase-01/subphase-1.6.md` | HITL |
| `docs/prompts/phase-01/subphase-1.7.md` | PostgreSQL test harness |

Each sub-phase file contains the nine sections required by the v6 brief.

---

## 8. PDF build

`scripts/build-plan-pdf.ts` compiles this file, `docs/audit/EXISTING_APP_AUDIT.md`, and `docs/prompts/**/*.md` into `docs/MASTER_BUILD_PLAN.pdf` with a table of contents, tables, diagram blocks, and page numbers. It imports Playwright only. It does not import Express, and it keeps working after `server/` is deleted.

```bash
npm run docs:pdf
```

Re-run that command at every phase sign-off after the next phase's prompts are written.

---

## 9. Step 0 stop

Phase 1.1 is not authorized by this document. The next action is a human approval of the Phase 1 split, then execution of `docs/prompts/phase-01/subphase-1.1.md` only.
