# Sub-Phase 1.4 — Move AI, Stripe, quotes, mail, and MCP into Spring

**Depends on:** Sub-Phase 1.3 signed off. The browser already calls Spring for auth and finance.
**Flyway:** none.
**Does not start:** Deleting `server/` (1.5). HITL tables (1.6). Changing `meta/llama-3.3-70b-instruct`.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Port every Express route that is not already a pure proxy into Spring, using the map in `docs/audit/EXISTING_APP_AUDIT.md` section 12.1.
- `AiController` calls NVIDIA with `WebClient`. `POST /api/ai/chat-stream` returns an `SseEmitter`. The API key stays in the Spring environment.
- `BillingController` uses `stripe-java`. The webhook reads the raw body and checks `Stripe-Signature`.
- `QuoteController` calls Alpha Vantage through `SsrfGuard` and `WebClient`.
- SendGrid password mail, demo seed accounts, smart-add normalization, AI quota, sync-transaction cache, and MCP SSE move as specified below.
- Frontend files that still import `MIDDLEWARE_BASE` switch to `VITE_API_URL`.

### Out of scope

- Deleting the `server/` tree. After this sub-phase it must be unused, not yet removed.
- The six-role router and `GET /api/ai/preflight` (Phase 9).
- Replacing forecast and tax arithmetic. Port the current prompts. Numbers they emit stay a known defect until Phases 8 and 9.
- Removing `NSE_MOCK` from the dev profile (Phase 5 deletes it). Production with no `ALPHA_VANTAGE_API_KEY` returns 503 `{ "error": "Market data is not configured" }`.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect before writing the Java port

- `server/routes/ai.ts` (paths, model constant, stream loop, 405 on GET forecast)
- `server/routes/billing.ts` (checkout, portal, webhook, dev mock)
- `server/routes/investment.ts` (`NSE_MOCK`, symbol regex)
- `server/routes/auth.ts` (SendGrid mail helper)
- `server/lib/smartAddNormalize.ts`
- `server/lib/seedAccounts.ts` (five emails)
- `server/lib/subscriptionSync.ts`
- `server/middleware/aiQuota.ts`
- `server/routes/finance.ts` from `sync-transactions` through `MCP_ALLOWED_FIELDS`
- `backend/src/main/java/com/financetracker/controller/SubscriptionController.java`
- `backend/src/main/java/com/financetracker/service/AiUsageService.java`
- `backend/src/main/java/com/financetracker/config/AdminAccountTierSeeder.java`
- `packages/frontend/src/services/aiService.ts`
- `packages/frontend/src/services/billingService.ts`
- `packages/frontend/src/services/investmentService.ts`
- `packages/frontend/src/services/subscriptionService.ts`
- `packages/frontend/src/services/api.ts`
- `packages/frontend/src/components/AIOracle.tsx`
- `packages/frontend/src/context/FinanceContext.tsx`

### Create

- `backend/src/main/java/com/financetracker/ai/AiController.java`
- `backend/src/main/java/com/financetracker/ai/NvidiaClient.java`
- `backend/src/main/java/com/financetracker/ai/SmartAddNormalizer.java`
- `backend/src/main/java/com/financetracker/billing/BillingController.java`
- `backend/src/main/java/com/financetracker/billing/StripeWebhookFilter.java`
- `backend/src/main/java/com/financetracker/market/QuoteController.java`
- `backend/src/main/java/com/financetracker/notify/PasswordMailer.java`
- `backend/src/main/java/com/financetracker/sync/TransactionSyncController.java`
- `backend/src/main/java/com/financetracker/mcp/McpSseController.java`

### Modify

- The frontend service files listed above, `AIOracle.tsx`, `FinanceContext.tsx`, `api.ts`
- `AdminAccountTierSeeder.java` with the five seed emails from `server/lib/seedAccounts.ts`
- `SecurityConfig.java` to permit `POST /api/billing/webhook` and skip CSRF on that path
- `backend/pom.xml`: `com.stripe:stripe-java` and `spring-boot-starter-webflux` (HTTP client only; the server stays MVC)

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

No new Flyway version.

`TransactionSyncController` writes `finance_app.cache_entries` from V17. Key `txn_cache:<userId>`. TTL 3600 seconds. Reject more than 5000 rows or 1_000_000 bytes with 413. Redis blobs are not copied. The cache is not the ledger. Users re-sync.

Seed rows are `app_users` inserts from the Java seeder, idempotent, not a SQL migration.

Rollback is a code revert. There is no DDL to undo.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

Quota: `AiUsageService` consumes one unit in-process before an AI call. Do not HTTP-call localhost.

`SmartAddNormalizer` is a straight port of `server/lib/smartAddNormalize.ts`. Money it emits is a scale-4 string via `new BigDecimal(text)`.

Quote prices are scale-4 strings. Do not add them with `double`.

`NSE_MOCK` is served only when the active profile contains `dev` and `ALPHA_VANTAGE_API_KEY` is empty. Production returns 503. Phase 5 deletes the map.

Forecast and tax handlers may still ask the model for numbers. Do not add arithmetic. Section 8 edges are not implemented here.

Stripe uses the existing price id env vars. The webhook updates `AppUser` in one transaction. There is no HTTP sync hop.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

Cookie session and CSRF from Sub-Phase 1.3 apply, except the webhook and `GET /api/ai/forecast`. Bean Validation is the schema. There is no Zod module.

| Method | Path | Behavior |
|---|---|---|
| POST | `/api/ai/process-input`, `/categorize`, `/analyze-file`, `/oracle`, `/insights`, `/chat`, `/forecast`, `/tax-suggestions` | Same shapes as `server/routes/ai.ts`. Missing key: 503 `{ "error": "AI service not configured" }` |
| GET | `/api/ai/forecast` | 405 `{ "error": "POST only" }` |
| POST | `/api/ai/chat-stream` | `text/event-stream` via `SseEmitter`, header `X-Accel-Buffering: no` |
| GET | `/api/billing/plans` | Public plan JSON matching the Express route |
| POST | `/api/billing/checkout`, `/portal` | Auth. Dev mock only when the Stripe key is unset and the profile is not production |
| POST | `/api/billing/webhook` | Raw body. Missing signature: 400 `{ "error": "Missing stripe-signature" }` |
| GET | `/api/investment/stock/{symbol}` | Symbol `^[A-Za-z0-9]{1,20}$` or 400 `{ "error": "Invalid symbol format" }` |
| GET | `/api/subscription/me` | Existing Spring route. Frontend stops using the proxy |
| POST, GET | `/api/finance/sync-transactions` | Caps above |
| GET | `/api/finance/mcp/sse` | `SseEmitter`. First event `endpoint`. Channel owner is the user id |
| POST | `/api/finance/mcp/message` | Field allowlist copied from `MCP_ALLOWED_FIELDS`. Unknown channel 404. Wrong owner 403 `{ "error": "Forbidden" }` |
| POST | `/api/auth/forgot-password` | Always 200 with a generic body. Send mail only when the user exists and both `SENDGRID_API_KEY` and `EMAIL_FROM` are set |

`WebClient` bases are `https://integrate.api.nvidia.com` and `https://www.alphavantage.co`. Both pass `SsrfGuard`. Chat timeout 30 seconds. Stream timeout 60 seconds. Do not follow a redirect to another host.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

No HITL table writes. A model tool that inserts a transaction must call `TransactionService`, which posts the journal from Sub-Phase 1.2. The model does not get a side door.

Citations are not enforced yet. Do not add new prompts that ask the model to invent totals beyond what `ai.ts` already asks.

One Java constant: `NVIDIA_MODEL = "meta/llama-3.3-70b-instruct"`.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No new page. Oracle, insights, billing, and quote refresh keep their layout and both themes.

- Delete `getMiddlewareBase` after every caller uses `getApiBase()`.
- `AIOracle.tsx` connects to `${VITE_API_URL}/api/finance/mcp/sse` with cookies. Do not put the JWT in the query string.
- Chat stream uses `fetch` with `credentials: 'include'`. One pending state. A 503 shows the `error` string.
- No em dash in new strings.
- A quote 503 uses the existing error state on `InvestmentPage.tsx`. Do not show a fake price in production.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`SmartAddNormalizerTest` matches the currency and savings helpers in `smartAddNormalize.ts`. Money output is a scale-4 string.

`NvidiaClientTest` asserts the JSON `model` field. The test double lives in `src/test`. No network.

`QuoteControllerTest`: production profile and a missing key return 503. A dev-profile mock for `RELIANCE` returns a string price.

`McpAllowlistTest`: `update_budget` drops `spent`.

### Property

Twenty random 3-letter codes follow the same accept or reject result as `normalizeCurrencyCode` in the TypeScript file.

### PostgreSQL

Not required for the port. Docker absence does not fail the sub-phase when the unit tests pass.

### HTTP fixtures

`backend/src/test/resources/fixtures/nvidia-chat-chunk.txt` holds one SSE chunk: `data: {"choices":[{"delta":{"content":"ok"}}]}`. The parser test reads it. Runtime code does not.

### Playwright

`e2e/subscription.spec.ts`. Request URLs use the Spring origin, not port 4001. If NVIDIA is unset, insights shows the empty or error state and does not throw.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd backend && mvn -B test -Dtest=SmartAddNormalizerTest,NvidiaClientTest,QuoteControllerTest,McpAllowlistTest,CsrfCookieFilterTest
npm run lint -w packages/frontend
rg -n "VITE_MIDDLEWARE_URL|MIDDLEWARE_BASE" packages/frontend/src
```

The search must print no matches.

Checklist:

- [ ] `NVIDIA_API_KEY` is read only in the backend.
- [ ] Model string is unchanged.
- [ ] Webhook rejects a missing signature.
- [ ] Production quotes do not return `NSE_MOCK`.
- [ ] Quota does not HTTP-call Spring from inside Spring.
- [ ] Seed emails match `server/lib/seedAccounts.ts`.
- [ ] MCP rejects another user's channel.
- [ ] Frontend has no middleware base URL.
- [ ] `server/` is still on disk.

Stop. Wait for approval before Sub-Phase 1.5.
