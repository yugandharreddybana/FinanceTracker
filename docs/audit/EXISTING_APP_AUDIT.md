# Existing App Audit

**Repository:** FinanceTracker (`yugandharreddybana/FinanceTracker`)
**Audit date:** 2026-12-12
**Git HEAD at audit:** `8222a08` on `main` (`fix: resolve audit issues — auth, subscriptions, demo, billing`)
**Working tree at audit start:** clean, branch `main` tracking `origin/main`
**Method:** Full tree walk (281 tracked-layout files excluding `node_modules`, `dist`, `target`), root and workspace `package.json`, `backend/pom.xml`, Flyway `V1`–`V14`, JPA entities, Express route registration, frontend router and sidebar, env templates, CI, and test layout.
**Graph:** `graphify-out/GRAPH_REPORT.md` is not in the repository. This audit is from the files on disk.

Classification labels:

| Label | Meaning |
|---|---|
| `KEEP_AS_IS` | Working, in scope, and safe to leave untouched in Phase 1 except for calls forced by a type change |
| `REFACTOR_UPGRADE` | Keep the module, file, and rows. Change precision, validation, or wiring in place |
| `REPLACE_WITH_MIGRATION` | The concept stays. Rows move into a new shape. Old rows are not deleted |
| `BUILD_NEW` | Not present. Later phases add it |

No application feature code is changed by this audit.

---

## 1. What is actually running

```
Browser (Vite SPA, React 19, React Router 7)
        |  VITE_MIDDLEWARE_URL  Authorization: Bearer or httpOnly cookies
        v
Express middleware  server/  (Railway, PORT, 0.0.0.0)
        |  JWT HS256 shared secret, system token for Node-to-Java
        v
Spring Boot 3.3 / Java 21  backend/  (Railway, port 8081 default)
        |
        v
PostgreSQL schema finance_app  (Supabase via DB_URL, Flyway, ddl-auto=validate)
```

Redis (`REDIS_URL`) is optional and used for refresh-token rotation and a sync-transaction cache. There is no second system of record for finance rows.

`server/index.ts` still logs that a missing `DATABASE_URL` falls back to a JSON user store. No `users.json` reader exists. `findUserByEmail` in `server/lib/auth.ts` calls Spring `GET /api/auth/find-user`. `pg` is a dependency of `server/package.json` and the repo root, and it is not used. Production still requires `DATABASE_URL` at boot and then ignores it.

Frontend never calls Spring directly (`packages/frontend/src/services/api.ts` uses only `VITE_MIDDLEWARE_URL`). Finance routes in `server/routes/finance.ts` are proxies. AI lives in `server/routes/ai.ts`. That split matches `CLAUDE.md` and stays.

The target brief names Next.js App Router. This repository is a Vite SPA (`packages/frontend/vite.config.ts`) deployed with `packages/frontend/vercel.json`. Phases 1 through 9 stay on Vite. A shell rewrite is a separate HITL build gate, not a silent Phase 1 task. See `docs/MASTER_BUILD_PLAN.md` decision AD-01.

---

## 2. Tech stack found

| Layer | Found | Evidence |
|---|---|---|
| Frontend | React 19, TypeScript 5.8, Vite 6, Tailwind 4, React Router 7, Redux Toolkit, Recharts 3, d3, motion, lucide, react-markdown, vite-plugin-pwa | `packages/frontend/package.json` |
| Routing | SPA tabs under `/app/*`, not file-based routes | `packages/frontend/src/App.tsx` |
| Middleware | Express 4, TypeScript, cookie-parser, express-rate-limit, ioredis, stripe, pg (unused) | `server/package.json`, `server/index.ts` |
| Backend | Spring Boot 3.3.0, Java 21, Spring Security, JPA, Flyway, WebAuthn (Yubico 2.5.4), Lombok | `backend/pom.xml` |
| Database | PostgreSQL, schema `finance_app`, Flyway V1–V14, Hibernate `validate` | `backend/src/main/resources/application.properties`, `db/migration/` |
| Test DB | H2 on the Spring test profile | `backend/src/test/resources/application-test.properties` |
| Cache | Redis optional | `server/lib/redis.ts`, `server/lib/auth.ts` |
| AI | One NVIDIA NIM chat model, `meta/llama-3.3-70b-instruct`, base `https://integrate.api.nvidia.com/v1` | `server/routes/ai.ts` |
| Markets | Alpha Vantage, else hardcoded NSE map | `server/routes/investment.ts` |
| Billing | Stripe checkout, portal, webhook | `server/routes/billing.ts` |
| Auth | HS256 JWT, 15 min access cookie `auth_token`, 7 day refresh cookie, WebAuthn, scrypt/hash via Spring `app_users` | `server/lib/auth.ts`, `AppUser.java` |
| E2E | Playwright, `baseURL` `http://localhost:5174`, webServer `npm run dev` | `playwright.config.ts` |
| CI | Env key lint, `tsc` on server, Vite build, `mvn compile`, secret grep | `.github/workflows/ci.yml` |
| Secrets CI | Gitleaks + TruffleHog | `.github/workflows/secrets.yml` |

Not installed: `zod`, `decimal.js`, `next`, TradingView Lightweight Charts, MSW, Testcontainers, `pgvector` usage. `KEY_ENCRYPTION_SECRET` is documented in `.env.example` and referenced by zero source files.

Money today:

- PostgreSQL money columns are `NUMERIC(15,2)`. Investment quantity is `NUMERIC(15,8)`. APR and loan interest are `NUMERIC(5,2)`. Transaction `confidence` is `NUMERIC(3,2)` (correct, not money).
- Java fields are `BigDecimal` (`BankAccount`, `Transaction`, `Budget`, `Loan`, `Investment`, `SavingsGoal`, `IncomeSource`, `RecurringPayment`).
- TypeScript money fields in `packages/frontend/src/types.ts` are `number`.
- `formatCurrency` in `packages/frontend/src/lib/utils.ts` formats with `maximumFractionDigits: 0`.
- `signedTransactionImpact` and `estimateNetWorthHistory` in `packages/frontend/src/lib/financeHelpers.ts` use IEEE-754 `number`. There is no persisted net-worth snapshot. The comment in that file says so.
- Forecast and tax copy are produced by the LLM in `server/routes/ai.ts` (`POST /api/ai/forecast`, `POST /api/ai/tax-suggestions`). That violates deterministic math. Those endpoints stay until Phase 8 and Phase 9 replace the arithmetic.

There is no double-entry journal, no `sum(debits) === sum(credits)` constraint, no statement SHA-256, no HITL queue, no pgvector table, no credit-card settlement state machine, no insurance vault, no payslip lines, no tax lots, no trade engine, no e-mandate register.

---

## 3. Runtime map

### 3.1 Express mounts (`server/index.ts`)

| Mount | Module | Role |
|---|---|---|
| `POST /api/billing/webhook` | `server/routes/billing.ts` | Stripe raw body, before JSON parser |
| `/api/auth` | `server/routes/auth.ts` | Register, login, demo-login, logout, me, email, password, family proxy, WebAuthn, audit proxy |
| `/api/finance` | `server/routes/finance.ts` | Auth + rate limit, then proxy to `${JAVA_BACKEND_URL}/api/finance` |
| `/api/ai` | `server/routes/ai.ts` | NVIDIA NIM |
| `/api/investment` | `server/routes/investment.ts` | Quotes |
| `/api/subscription` | `server/routes/subscription.ts` | Proxy `GET /me` |
| `/api/billing` | `server/routes/billing.ts` | Plans, checkout, portal |
| `GET /api/health` | `server/index.ts` | Java, AI key, database label |

Listen address is `0.0.0.0:$PORT` (default 4001). Body limit 256kb, 2mb on `/api/ai/analyze-file`.

### 3.2 Finance proxy paths (`server/routes/finance.ts`)

Proxied: transactions (GET, POST, PUT `/:id`, PATCH `/bulk`, POST `/bulk-delete`, DELETE `/:id`), accounts, budgets, loans, savings-goals, recurring-payments, income-sources, investments, user-profiles, `POST/GET /sync-transactions`, `GET /mcp/sse`, `POST /mcp/message`.

Spring has `GET /api/finance/dashboard/snapshot` (`DashboardController.java`). Express does not proxy it. The dashboard is computed in the browser.

Spring has `POST /api/finance/transactions/{id}/recategorise`. Express does not expose it.

### 3.3 AI routes (`server/routes/ai.ts`)

| Route | Notes |
|---|---|
| `POST /api/ai/process-input` | Smart add parse |
| `POST /api/ai/categorize` | Category label |
| `POST /api/ai/analyze-file` | Text only. Images return empty. Model is not multimodal |
| `POST /api/ai/oracle` | Tool-calling loop, temperature 0.3 |
| `POST /api/ai/insights` | Insight cards |
| `POST /api/ai/chat` | Chat completion |
| `POST /api/ai/chat-stream` | Stream, not a documented SSE event schema |
| `GET /api/ai/forecast` | 405 |
| `POST /api/ai/forecast` | LLM writes the projection |
| `POST /api/ai/tax-suggestions` | LLM writes tax figures |

No `GET /api/ai/preflight`. No Zod parse of model JSON. No citation validator. Model id is a constant, not `ai_model_registry`.

### 3.4 Auth routes (`server/routes/auth.ts`)

`POST /register`, `/login`, `/demo-login`, `/logout`, `GET /me`, `POST /verify-email`, `/forgot-password`, `/reset-password`, `/change-password`, `DELETE /account`, family CRUD proxy, WebAuthn register/login options and verify, `DELETE /webauthn/credentials`, audit log proxy.

Cookies: `auth_token`, `refresh_token`. `cookieOptions.secure` is `process.env.NODE_ENV === "production"`. `sameSite` is `lax`. Bearer header is also accepted (`server/middleware/auth.ts`). Spring CSRF is disabled (`SecurityConfig.java`) because the browser never calls Spring. There is no Express CSRF token.

Demo user `demo@yugifinance.com`. Email verification bypass requires `NODE_ENV=development` and `ALLOW_DEMO_EMAIL_VERIFICATION_BYPASS=true`.

Passwords live in `finance_app.app_users.password_hash` + `salt` + `hash_iterations`. Node does not store users.

### 3.5 Frontend routes (`packages/frontend/src/App.tsx`, `Sidebar.tsx`)

Public: `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/privacy`, `/terms`, `/security`, `/contact`.

Authenticated shell `/app/*` tabs: dashboard, transactions, accounts, budgets, savings, recurring, loans, networth, health, carbon, categories, insights, income, review, investments, forecasting, tax, reports, audit, family, settings.

Theme preference is `dark | light | glass` on `UserProfile.preferences` (`types.ts`). Settings toggles dark mode. Tailwind `dark:` variants exist (`PageStates.tsx` and others). There is no single app-wide loader component. `PageStates.tsx` has a skeleton, an error banner, and an empty state, used unevenly.

### 3.6 Spring controllers

`AuthController`, `WebAuthnController`, `TransactionController`, `BankAccountController`, `BudgetController`, `LoanController`, `SavingsGoalController`, `RecurringPaymentController`, `IncomeSourceController`, `InvestmentController`, `UserProfileController`, `FamilyAccountController`, `AuditLogController`, `DashboardController`, `SubscriptionController`, `HealthController`.

Schedulers: `BudgetRolloverScheduler`, `RecurringPaymentScheduler`, `InvestmentPriceRefreshScheduler`.

Services use `BigDecimal` in the entities inspected. `DashboardService` builds `DashboardSnapshot` in memory. It is not a table.

---

## 4. PostgreSQL tables (schema `finance_app`)

Flyway history: `V1__baseline.sql`, `V2__audit_idempotency_budget_period.sql`, `V3__soft_delete_invitation_income_sync.sql`, `V4__user_identity_unification.sql`, `V5__add_password_changed_at.sql`, `V6__canonicalize_emails.sql`, `V7__budget_soft_delete.sql`, `V8__performance_indexes.sql`, `V9__loan_soft_delete.sql`, `V10__constraints_and_indexes.sql`, `V11__app_user_soft_delete_and_precision.sql`, `V12__budget_categorization_integrity.sql`, `V13__subscriptions_and_ai_usage.sql`, `V14__repair_budget_soft_delete.sql`.

`V1` creates `audit_logs.timestamp` as `VARCHAR(255)`. `AuditLog.java` maps `Instant`. No later migration alters that type. Phase 1.1 must detect the physical type and convert only when it is still text, aborting on unparseable values. If production was previously rewritten by Hibernate, the column may already be `timestamptz` and the step is a no-op.

| Table | Money / notable columns | Class | Why |
|---|---|---|---|
| `app_users` | Identity, password hash, soft delete, Stripe ids, `plan_tier` | `KEEP_AS_IS` | Unified login store. Do not split it |
| `authenticators` | WebAuthn credential, `sign_count` | `KEEP_AS_IS` | Working passwordless path |
| `bank_accounts` | `balance`, `credit_limit`, `min_payment` `NUMERIC(15,2)`, `apr` `NUMERIC(5,2)`, optimistic `version`, one primary account index | `REFACTOR_UPGRADE` | Widen precision in place. Deposit accounts stay. Credit rows gain a Phase 3 card vault. Do not drop the table |
| `budgets` | limits and `spent` `NUMERIC(15,2)`, period columns, unique `(user_id, lower(category), period_start)` where not deleted | `REFACTOR_UPGRADE` | Precision plus derived `spent` from the journal. Category uniqueness stays |
| `family_accounts` | JSONB members | `KEEP_AS_IS` | Out of the money kernel |
| `family_invitations` | Token, expiry, FK to family | `KEEP_AS_IS` | |
| `income_sources` | `amount` `NUMERIC(15,2)`, date columns | `REFACTOR_UPGRADE` | Precision now. Payslip lines are a new child table in Phase 2 |
| `investments` | `quantity` `NUMERIC(15,8)`, prices `NUMERIC(15,2)`, symbol index | `REPLACE_WITH_MIGRATION` | Position row stays as a projection. Cost basis moves to FIFO lots in Phase 5. Quantity scale 8 to 6 is not automatically lossless |
| `loans` | amounts `NUMERIC(15,2)`, `interest_rate` `NUMERIC(5,2)`, `payments` JSONB, soft delete | `REFACTOR_UPGRADE` | Precision and a real amortization schedule. JSON payment blobs are rewritten, not discarded |
| `recurring_payments` | `amount` `NUMERIC(15,2)`, `history` JSONB | `REPLACE_WITH_MIGRATION` | Rows migrate to subscriptions, trials, and e-mandates in Phase 4. Table remains until that phase signs off |
| `savings_goals` | `target`, `current_amount` `NUMERIC(15,2)`, hero index | `REFACTOR_UPGRADE` | Becomes life goals with linked assets in Phase 8. Rows stay |
| `transactions` | `amount` `NUMERIC(15,2)`, `idempotency_key`, `uq_tx_idempotency`, `transaction_date`, legacy `date` | `REPLACE_WITH_MIGRATION` | Header row stays. Balanced journal lines become the book of record in Phase 1.2. Legacy `date` is not dropped |
| `user_profiles` | `preferences` JSONB, timezone | `KEEP_AS_IS` | Theme and currency live here |
| `audit_logs` | Append-only rules `no_update_audit_logs`, `no_delete_audit_logs` | `REFACTOR_UPGRADE` | Keep the rules. Fix timestamp type if still varchar. This is not the HITL log |
| `ai_usage_monthly` | Integer counter, PK `(user_id, year_month)` | `KEEP_AS_IS` | Plan quota. Separate from AI observability |

No table uses `pgvector`. No table is `NUMERIC(18,4)` or `NUMERIC(18,6)`.

---

## 5. Frontend components

Paths are under `packages/frontend/src/components/` unless noted.

| Component | Class | Notes |
|---|---|---|
| `LandingPage.tsx` | `KEEP_AS_IS` | Public marketing |
| `LoginPage.tsx`, `SignupPage.tsx`, `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx` | `KEEP_AS_IS` | Auth UX works. CSRF header is added in Phase 1.3 without a visual redesign |
| `InfoPage.tsx` | `KEEP_AS_IS` | Privacy, terms, security, contact |
| `Sidebar.tsx`, `TopBar.tsx` | `REFACTOR_UPGRADE` | Add Approvals and later module links. Do not replace the shell in Phase 1 |
| `App.tsx` | `REFACTOR_UPGRADE` | Register new tabs only |
| `ErrorBoundary.tsx`, `Toast.tsx`, `DeleteModal.tsx`, `DemoModeBanner.tsx`, `PlanGate.tsx`, `UpgradeModal.tsx`, `PricingCards.tsx` | `KEEP_AS_IS` | |
| `PageStates.tsx` | `REFACTOR_UPGRADE` | Make this the only loader, empty, and error pattern |
| `Dashboard.tsx`, `NetWorthHero.tsx`, `RecentTransactions.tsx`, `SpendingPulse.tsx`, `SpendingTrends.tsx`, `CashFlowForecast.tsx` | `REFACTOR_UPGRADE` | Display decimal strings. Forecast numbers must come from code, not the LLM, in Phase 9 |
| `TransactionsPage.tsx`, `SmartAdd.tsx`, `SmartAddModal.tsx` | `REFACTOR_UPGRADE` | CRUD stays. Postings go through the journal after Phase 1.2 |
| `BankAccountsPage.tsx` | `REFACTOR_UPGRADE` | Deposit accounts. Card lifecycle is Phase 3 |
| `BudgetsPage.tsx` | `REFACTOR_UPGRADE` | |
| `SavingsPage.tsx`, `SavingsGoals.tsx` | `REFACTOR_UPGRADE` | |
| `RecurringPage.tsx` | `REPLACE_WITH_MIGRATION` | UI moves to subscriptions in Phase 4. Keep this page working until then |
| `LoansPage.tsx` | `REFACTOR_UPGRADE` | |
| `InvestmentPage.tsx`, `AddInvestmentModal.tsx` | `REPLACE_WITH_MIGRATION` | Phase 5 lots, XIRR, brokers. Page stays up on average-cost rows until then |
| `NetWorthPage.tsx` | `REFACTOR_UPGRADE` | Client-side float sum today |
| `IncomeAnalyticsPage.tsx` | `REFACTOR_UPGRADE` | Payslip decomposition is Phase 2, new UI on this route |
| `AIInsightsPage.tsx`, `AIInsightCard.tsx`, `AIOracle.tsx` | `REFACTOR_UPGRADE` | Phase 9 replaces the single-model path. Do not change the model string in Phase 1 |
| `ForecastingPage.tsx`, `TaxEnginePage.tsx` | `REPLACE_WITH_MIGRATION` | LLM-computed figures are removed in Phases 8 and 9. Pages stay as shells |
| `HealthScorePage.tsx`, `HealthScoreVitals.tsx` | `REFACTOR_UPGRADE` | Score must cite a `calculation_runs` id in Phase 10 |
| `CarbonFootprintPage.tsx` | `KEEP_AS_IS` | Not part of modules A–I. Leave it |
| `CategoriesPage.tsx` | `REFACTOR_UPGRADE` | Categories sit in profile preferences via `FinanceContext`, not a table |
| `MonthlyReview.tsx`, `ReportBuilderPage.tsx` | `REFACTOR_UPGRADE` | |
| `AuditLogPage.tsx` | `KEEP_AS_IS` | Reads append-only `audit_logs` |
| `FamilyPage.tsx` | `KEEP_AS_IS` | |
| `SettingsPage.tsx` | `REFACTOR_UPGRADE` | Theme toggle stays. Vault and backup actions arrive in later phases |
| `NotificationCenter.tsx`, `CommandPalette.tsx` | `REFACTOR_UPGRADE` | Command palette is the hook for Ctrl/Cmd+K chat in Phase 9 |
| `TiltCard.tsx` | `KEEP_AS_IS` | Presentational |

Context and services:

| File | Class | Notes |
|---|---|---|
| `context/FinanceContext.tsx` | `REFACTOR_UPGRADE` | Holds finance state and custom categories |
| `context/SubscriptionContext.tsx` | `KEEP_AS_IS` | |
| `store/financeSlice.ts`, `store/index.ts` | `REFACTOR_UPGRADE` | Money becomes string |
| `types.ts` | `REFACTOR_UPGRADE` | Single type source. Money fields are `number` |
| `services/api.ts` | `REFACTOR_UPGRADE` | Idempotency key storage exists (`ft_pending_tx_keys`) |
| `services/aiService.ts`, `lib/aiService.ts` | `REFACTOR_UPGRADE` | Two AI client files. Phase 9 picks one |
| `services/investmentService.ts`, `billingService.ts`, `subscriptionService.ts`, `currencyService.ts`, `mcpClient.ts` | `KEEP_AS_IS` | Until their phase |
| `lib/financeHelpers.ts`, `lib/utils.ts` | `REFACTOR_UPGRADE` | Float math and 0-decimal currency format |
| `lib/transactionParser.ts`, `lib/demoAccounts.ts`, `lib/planConfig.ts`, `lib/exportCsv.ts`, `lib/speechRecognition.ts` | `KEEP_AS_IS` | Parser is a deterministic pre-pass. It does not post the ledger |
| `constants/currencies.ts` | `KEEP_AS_IS` | |

`BUILD_NEW` UI (no file today): Approvals inbox, full-screen `/chat` workspace, credit-card vault, insurance vault, trade blotter, payslip editor, alert center, AI observability, backup panel. Routes are specified in the phase that builds them.

---

## 6. Backend and middleware files

| Path | Class | Notes |
|---|---|---|
| `backend/src/main/java/com/financetracker/model/*.java` money entities | `REFACTOR_UPGRADE` | `@Column(precision, scale)` must match `NUMERIC(18,4)` or `NUMERIC(18,6)` |
| `TransactionService.java` | `REPLACE_WITH_MIGRATION` | Create path must post a balanced journal in the same DB transaction |
| `DashboardService.java` | `REFACTOR_UPGRADE` | Snapshot from journal + checkpoints, not float maps |
| `BudgetService.java`, `LoanService.java`, `SavingsGoalService.java`, `IncomeSourceService.java`, `BankAccountService.java`, `RecurringPaymentService.java` | `REFACTOR_UPGRADE` | Precision and, later, module rules |
| `InvestmentService.java`, `InvestmentPriceRefreshScheduler.java` | `REPLACE_WITH_MIGRATION` | Phase 5 provider. Scheduler must not invent prices |
| `AuditLogService.java` | `KEEP_AS_IS` | |
| `AiUsageService.java`, `PlanLimitService.java`, `SubscriptionService.java` | `KEEP_AS_IS` | |
| `UserService.java`, `FamilyAccountService.java`, `WebAuthnService.java` | `KEEP_AS_IS` | |
| `JwtAuthenticationFilter.java`, `SecurityConfig.java`, `HibernateSchemaGuard.java` | `KEEP_AS_IS` | Do not enable Spring CSRF |
| `DemoSampleDataSeeder.java`, `AdminAccountTierSeeder.java` | `REFACTOR_UPGRADE` | Seed amounts must be `BigDecimal` strings. No new sample arrays in production request paths |
| `server/routes/ai.ts` | `REFACTOR_UPGRADE` | Phase 9. Phase 1 does not change `NVIDIA_MODEL` |
| `server/routes/finance.ts` | `REFACTOR_UPGRADE` | Add proxies for new Spring routes. Keep `proxyToBackend` pure |
| `server/routes/investment.ts` | `REPLACE_WITH_MIGRATION` | `NSE_MOCK` is a runtime price source when `ALPHA_VANTAGE_API_KEY` is unset. Phase 5 removes it from the production path. Missing key returns 503 with a staleness reason |
| `server/routes/auth.ts`, `server/middleware/auth.ts`, `server/lib/auth.ts` | `REFACTOR_UPGRADE` | CSRF, PostgreSQL refresh sessions, Zod on bodies |
| `server/lib/redis.ts` | `KEEP_AS_IS` | Optional accelerator after refresh tokens move to PostgreSQL |
| `server/index.ts` | `REFACTOR_UPGRADE` | Remove the false JSON-store warning once `DATABASE_URL` is the shared Postgres |
| `server/routes/billing.ts`, `server/routes/subscription.ts` | `KEEP_AS_IS` | |
| `server/lib/smartAddNormalize.ts`, `seedAccounts.ts`, `subscriptionSync.ts`, `frontendUrl.ts`, `env.ts` | `KEEP_AS_IS` | |

---

## 7. Environment variables

From `.env.example` and `packages/frontend/.env.example`. Nothing in this audit prints secret values.

| Variable | Where | Class | Notes |
|---|---|---|---|
| `VITE_MIDDLEWARE_URL` | Frontend | `KEEP_AS_IS` | Only public base URL |
| `VITE_AGENT_DEBUG` | Frontend | `KEEP_AS_IS` | Off by default |
| `PORT`, `NODE_ENV` | Express | `KEEP_AS_IS` | |
| `JWT_SECRET` | Express + Spring `jwt.secret` | `KEEP_AS_IS` | Shared HS256 |
| `KEY_ENCRYPTION_SECRET` | Documented, unused | `BUILD_NEW` | Phase 1.3 AES-256-GCM vault. 32-byte hex |
| `NVIDIA_API_KEY` | `server/routes/ai.ts` | `KEEP_AS_IS` | Role slugs are Phase 9 |
| `GEMINI_API_KEY` | Documented | `KEEP_AS_IS` | Not the active model. Do not add `VITE_GEMINI_*` |
| `ALPHA_VANTAGE_API_KEY` | Investment route | `REPLACE_WITH_MIGRATION` | Phase 5 provider interface |
| `DATABASE_URL` | Express boot check only | `REFACTOR_UPGRADE` | Must be the same database as `DB_URL` |
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | Spring | `KEEP_AS_IS` | Supabase pooler, `prepareThreshold=0` |
| `DDL_AUTO` | Spring | `KEEP_AS_IS` | Must stay `validate` |
| `JAVA_BACKEND_URL` | Express | `KEEP_AS_IS` | Default `http://localhost:8081` |
| `JAVA_ALLOWED_ORIGINS` | Spring CORS | `KEEP_AS_IS` | Middleware origin only |
| `FRONTEND_URL`, `ALLOWED_ORIGINS` | Express CORS | `KEEP_AS_IS` | |
| `COOKIE_DOMAIN` | Auth cookies | `KEEP_AS_IS` | |
| `REDIS_URL` | Refresh + sync cache | `REFACTOR_UPGRADE` | Optional after Phase 1.3 |
| `SENDGRID_API_KEY`, `EMAIL_FROM` | Password reset | `KEEP_AS_IS` | |
| `ALLOW_DEMO_EMAIL_VERIFICATION_BYPASS` | Auth | `KEEP_AS_IS` | Dev only |
| `ADMIN_SEED_PASSWORD`, `DEMO_PASSWORD` | Seed | `KEEP_AS_IS` | Server-side |
| `DEBUG_PROXY`, `STRICT_PROXY_RATE_LIMIT`, `STRICT_AI_RATE_LIMIT` | Proxy | `KEEP_AS_IS` | |
| `INVESTMENT_MOCK_JITTER` | Quotes | `REPLACE_WITH_MIGRATION` | Leaves with the mock catalog |
| Stripe price and webhook vars | Billing | `KEEP_AS_IS` | |
| `SUBSCRIPTION_SYNC_SECRET` | Billing dev mock | `KEEP_AS_IS` | Dev mock must stay off when `NODE_ENV=production` |
| `FINANCE_TRACKER_AGENT_DEBUG` | Spring | `KEEP_AS_IS` | Default off |

Phase 9 will add slug overrides (`AI_MODEL_FAST_ROUTER` and siblings). They are `BUILD_NEW` and must not be required in Phase 1.

---

## 8. Tests and CI

| Path | What it does | Class |
|---|---|---|
| `server/test/api.test.ts` | In-memory array asserts. Imports `vitest`, which is not a server dependency. `server` test script is `npm run build` (`tsc` only). This file does not run | `REPLACE_WITH_MIGRATION` |
| `backend/src/test/java/.../PlanLimitServiceTest.java`, `PlanLimitsConfigTest.java`, `AdminAccountTierSeederTest.java`, `DiagnosticTest.java` | Unit tests on H2 | `KEEP_AS_IS` |
| `e2e/*.spec.ts`, `e2e/comprehensive/*.spec.ts` | Playwright against the Vite app. 17 spec files. Auth, demo, subscription, route matrix | `KEEP_AS_IS` |
| `playwright.config.ts` | Chromium, Firefox, WebKit. Spring is not started by `webServer` | `REFACTOR_UPGRADE` |
| `.github/workflows/ci.yml` | Does not run `mvn test` or Playwright | `REFACTOR_UPGRADE` |
| `.github/workflows/secrets.yml` | Secret scan | `KEEP_AS_IS` |

`npm test` at the root runs server `tsc` and frontend `tsc`. It does not execute behavioral tests.

Phase 1.5 adds a PostgreSQL 16 integration job. H2 remains for pure unit tests that do not touch SQL dialect features (`NUMERIC`, deferred triggers, `pgvector`).

---

## 9. Security findings that Phase 1 must close

1. Refresh tokens live in Redis or process memory (`server/lib/auth.ts`). A restart or a second Railway instance drops or splits sessions. Phase 1.3 stores `sha256(token)` in PostgreSQL.
2. Cookie session has no CSRF token. `sameSite=lax` blocks cross-site POST. It does not block a compromised subdomain or a future `sameSite=none` deploy. Phase 1.3 adds a double-submit token on cookie-authenticated mutations. Bearer-only callers (no cookie) are exempt. Spring CSRF stays off.
3. `KEY_ENCRYPTION_SECRET` is unused. Broker tokens and policy ids cannot be stored yet. Phase 1.3 adds `secret_vault` and refuses to persist those secrets in plaintext columns.
4. `server/routes/investment.ts` returns hardcoded prices on the production path when the API key is absent. That is a runtime mock. Removal is Phase 5 so Phase 1 does not break the investments page without a replacement provider. The audit records it as a known violation, not as permission to add more mocks.
5. LLM endpoints emit tax and forecast numbers. Phase 8 and Phase 9 move arithmetic into `calculation_runs`.
6. `audit_logs` is append-only. HITL decisions need a second append-only table so build approvals are not mixed with entity edit strings.
7. `find-user` returns `passwordHash` to the middleware system token. Phase 1.3 stops putting the hash in the JSON body used for session checks. Login still verifies the password inside Spring.

---

## 10. Delta against the v6 brief (short)

| Brief item | This repo |
|---|---|
| Double-entry, SHA-256 statement hash, reconciliation | Idempotency key only. Single signed `amount` |
| `NUMERIC(18,4)` / `NUMERIC(18,6)`, decimal.js | `NUMERIC(15,2)` / `NUMERIC(15,8)`, JS `number` |
| pgvector, job locks, TTL cache, net-worth snapshots | None |
| Six NIM roles, preflight, five-stage pipeline | One chat model |
| HITL queue, three risk tiers, eight checkpoints | None |
| Chat drawer + `/chat` workspace | `AIOracle.tsx` on the insights flow, `CommandPalette.tsx` without a finance chat |
| Modules B–H (lots, trade engine, card vault, insurance, mandates, goals, Indian tax engine) | Partial CRUD for accounts, budgets, loans, goals, recurring, investments |
| Module I command center | `Dashboard.tsx` overview, not the eight-section center |
| Next.js | Vite |
| Playwright PDF plan compiler | Not present before Step 0 |

Preserved on purpose: auth, WebAuthn, family, Stripe tiers, Flyway history, soft delete, budget uniqueness, primary-account uniqueness, audit-log rules, proxy boundary, NVIDIA model constant until Phase 9 updates `server/routes/ai.ts` and `CLAUDE.md` together.

---

## 11. Phase 1 consequence

Phase 1 is the kernel only:

1. Precision migration and decimal transport.
2. Balanced journal beside existing transaction headers, with a reversible backfill.
3. CSRF, AES-256-GCM vault, PostgreSQL refresh sessions, shared `DATABASE_URL`.
4. HITL tables and an empty Approvals inbox.
5. Real PostgreSQL tests and a ban on new runtime mocks.

Credit cards, trades, insurance, tax math, and the multi-model router are later phases. Their tables are specified in `docs/MASTER_BUILD_PLAN.md` so Phase 1 migrations do not block them and do not pretend to implement them.
