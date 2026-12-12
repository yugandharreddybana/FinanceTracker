# TypeScript consolidation migration plan

This map is the contract for removing the Java Spring Boot service and the standalone Express middleware. The running app is one Node 22 process: Vite in development, static `dist/` in production, Prisma against PostgreSQL 16, and `/api/*` on the same origin.

Sub-Phase 1.1 numeric rules stay in force. Sub-Phase 1.2 (journal tables) is not started.

## Runtime home

| Old location | New location |
|---|---|
| `packages/frontend/src/**` | `src/**` |
| `packages/frontend/index.html`, `public/`, `vite.config.ts` | repository root |
| `server/index.ts` (port 4001, proxy) | `appServer.ts` (port 3000) and `server/app.ts` |
| `server/routes/ai.ts` | `server/routes/ai.ts` (same NVIDIA model, Prisma quota instead of a Java call) |
| `server/routes/finance.ts` `proxyToBackend` | `server/routes/finance.ts` + `server/services/*` |
| `server/routes/auth.ts` + `backend` `AuthController` | `server/routes/auth.ts` + `server/services/users.ts` |
| `backend/src/main/java/**` | deleted after the ports below |
| `backend/src/main/resources/db/migration/V1`–`V15` | `prisma/schema.prisma` final shape + `prisma/migrations/20251212180000_init` |
| Flyway partial indexes, checks, audit rules, `vector` | `prisma/sql/constraints.sql` appended to the init migration |
| Vercel `packages/frontend/vercel.json` / root `vercel.json` / `api/[...path].ts` | **removed** — no Vercel deployment target |
| Railway `server/` and `backend/` services | root `Dockerfile`, `railway.json`, `docker-compose.yml` (single Node 22 server) |

## Environment variables

| Old | New |
|---|---|
| `JWT_SECRET` (shared with Java) | `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` |
| none | `CSRF_SECRET` (HMAC for the double-submit cookie) |
| `JAVA_BACKEND_URL`, `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `DDL_AUTO`, `JAVA_ALLOWED_ORIGINS` | removed |
| `DATABASE_URL` | still the Postgres URL, now the only database |
| `KEY_ENCRYPTION_SECRET` | AES-256-GCM key for WebAuthn public keys (`server/lib/secretBox.ts`) |
| `REDIS_URL` | removed. Lockouts, reset tokens, and email verification tokens are Postgres tables |
| `VITE_MIDDLEWARE_URL` | optional. Empty means same-origin `/api` |
| `NVIDIA_API_KEY`, Stripe, SendGrid, `ALPHA_VANTAGE_API_KEY`, `DEMO_PASSWORD` | unchanged names |

`app_users.token_version` is new. Refresh rotation increments it. Access and refresh JWTs carry the version, so the previous refresh token fails after rotation without a session table.

Tables that replace Redis, not present in Flyway V1–V15: `password_resets`, `email_verifications`, `webauthn_challenges`, `login_lockouts`.

## Numeric columns (after V15)

| Columns | Type |
|---|---|
| money (`balance`, `amount`, `budget_limit`, `spent`, prices, loan amounts, savings target/current, …) | `NUMERIC(18,4)` |
| `bank_accounts.apr`, `loans.interest_rate` | `NUMERIC(9,6)` |
| `investments.quantity` | `NUMERIC(18,6)` |
| `transactions.confidence` | `NUMERIC(3,2)` |
| JSON money inside `loans.payments` and `recurring_payments.history` | decimal strings |
| `vector` extension | created; no embedding rows |

JSON responses use `decimal.js` `toFixed` strings. Request bodies that send a JSON number for money are rejected.

## Tables

| Flyway table | Prisma model | Notes |
|---|---|---|
| `app_users` | `AppUser` | PBKDF2-HMAC-SHA512, 600000 iterations, hex salt stored as UTF-8 (same as `PasswordUtils`) |
| `authenticators` | `Authenticator` | public key sealed with AES-256-GCM |
| `bank_accounts` | `BankAccount` | soft delete, `version` optimistic lock, one primary per user |
| `budgets` | `Budget` | `budget_limit` JSON name `limit`; `spent` is server-owned |
| `family_accounts` | `FamilyAccount` | soft delete, JSON members |
| `family_invitations` | `FamilyInvitation` | FK to family, cascade |
| `income_sources` | `IncomeSource` | legacy `date` column kept |
| `investments` | `Investment` | `current_price` not client-writable on update |
| `loans` | `Loan` | server amortisation, soft delete, `monthlyemi` |
| `recurring_payments` | `RecurringPayment` | soft delete, `history` JSON strings, `last_failed_date`, `retry_count` |
| `savings_goals` | `SavingsGoal` | `current_amount` recomputed from transactions, capped at target |
| `transactions` | `Transaction` | legacy `date` plus `transaction_date`, `uq_tx_idempotency` |
| `user_profiles` | `UserProfile` | |
| `audit_logs` | `AuditLog` | `UPDATE`/`DELETE` rules do nothing (append-only) |
| `ai_usage_monthly` | `AiUsageMonthly` | |
| `migration_reports` | `MigrationReport` | |

Partial indexes kept in SQL: `uq_primary_bank_account`, `uq_budget_user_cat_period`, active-row indexes from V3/V7/V8/V9/V10.

## HTTP routes

Browser paths that used to hit Express and then Java now hit the Prisma service directly.

| Method | Path | New module |
|---|---|---|
| GET | `/api/health` | `server/app.ts` (`SELECT 1`) |
| GET | `/api/auth/csrf` | `server/routes/auth.ts` |
| POST | `/api/auth/register`, `/login`, `/demo-login`, `/refresh`, `/logout` | `server/services/users.ts` |
| GET | `/api/auth/me` | auth route |
| POST | `/api/auth/forgot-password`, `/reset-password`, `/change-password`, `/verify-email` | users service. Reset requires a token. The old Java reset that accepted only an email is not exposed |
| DELETE | `/api/auth/account` | `purgeUser` (hard-delete finance rows, append a purge audit row, do not rewrite old audit rows) |
| POST/GET/DELETE | `/api/auth/family...` and `/api/finance/family...` | `server/services/family.ts` |
| GET/POST | `/api/auth/audit/logs` and `/api/finance/audit-logs` | `server/services/audit.ts` |
| WebAuthn register/login | `/api/auth/webauthn/*` | `server/services/webauthn.ts` |
| CRUD | `/api/finance/accounts` | `server/services/resources.ts` |
| CRUD | `/api/finance/budgets` | resources. `spent` ignored from the client |
| CRUD | `/api/finance/savings-goals` | resources. `current` ignored from the client |
| CRUD | `/api/finance/transactions` plus bulk, recategorise, sync | `server/services/ledger.ts` |
| CRUD | loans, income, investments, recurring | `loans.ts`, `resources.ts` |
| GET | `/api/finance/dashboard/snapshot` | `dashboardSnapshot` |
| GET/POST | `/api/finance/mcp/sse`, `/mcp/message` | finance route. In-memory SSE map is single-process |
| POST | `/api/ai/*` | `server/routes/ai.ts`. Quota via `ai_usage_monthly` |
| GET | `/api/investment/stock/:symbol` | decimal string price. Catalog fallback when Alpha Vantage is unset |
| GET/POST | `/api/billing/plans`, `/checkout`, `/portal`, `/webhook` | Stripe. No dev checkout mock |
| GET/POST/PUT | `/api/subscription/me`, `/consume-ai`, `/sync` | `server/services/subscription.ts` |

Plan gates match `PlanLimitsConfig`: FREE cannot create loans, recurring payments, investments, income sources, or families. GET of those collections still returns 403, and the SPA treats that message as an empty list so the dashboard can load.

## Transaction rules carried over

- Amount must be a positive decimal string, at most `1000000.0000`.
- Idempotency key (`X-Idempotency-Key` or generated UUID) is unique per user. A replay returns the original row and does not move the balance twice.
- Missing account resolves to the primary account. A named account is rewritten to the bank id and the transaction currency follows the account.
- Expense subtracts the absolute amount from the account; income adds it. The account row updates only when `version` still matches.
- Expense rows add to `budgets.spent` when category, currency, and period match, and reject amounts above `per_transaction_limit`.
- Savings `current_amount` is the sum of non-voided linked transactions, capped at the target. Crossing the target appends `SAVINGS_GOAL_COMPLETED`.
- Delete is a hard delete of the transaction after the balance and budget are reversed. Other entities soft-delete.
- `POST /sync-transactions` updates rows that already exist. It creates a row only when the payload has no id. It voids missing rows only when `voidMissing` is true, so the SPA's debounced full-list post cannot duplicate optimistic ids.

## Schedulers

`server/jobs/schedulers.ts` starts from `appServer.ts` (not from tests):

- 00:01 UTC: due recurring payments, idempotency key `rec-{id}-{date}`
- minute 0 of each hour: monthly budget rollover for users whose local time is the 1st at 00:00
- weekdays 21:00 UTC: Alpha Vantage price refresh into `current_price` when the key is set

## Deleted

- `backend/` (Java, Flyway sources, Maven)
- `packages/frontend/` (moved to `src/`)
- standalone `server/package.json`, `server/index.ts`, Redis client, Java proxy helpers
- `db_inspector.mjs` and `db_migrator.mjs` (they contained a live database URL and must not ship)
- `vercel.json` and `api/[...path].ts` (Vercel serverless adapter — deploy via Railway/Docker only)

## Not in this change

Sub-Phase 1.2 journal tables, transfers, and statement import are intentionally absent.
