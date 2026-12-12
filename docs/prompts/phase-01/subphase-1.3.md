# Sub-Phase 1.3 — Browser calls Spring: CORS, cookies, CSRF, Supabase

**Depends on:** Sub-Phases 1.1 and 1.2 signed off. `server/` still exists and may still be what production runs until this sub-phase's frontend switch is verified.
**Flyway:** `V17__sessions_vault_and_counters.sql`
**Does not start:** Moving NVIDIA or Stripe (that is 1.4). Deleting `server/` (that is 1.5). HITL UI (that is 1.6).

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Spring accepts the browser origin on port 5174 and the production Vercel origin. `allowCredentials` is true. No wildcard.
- Spring sets `auth_token` and `refresh_token` as HttpOnly cookies. Production: `SameSite=None; Secure`. Localhost: `SameSite=Lax`.
- Double-submit CSRF in a Spring filter. Cookie `csrf_token` is not HttpOnly. Header `X-CSRF-Token`.
- Refresh sessions stored as SHA-256 hashes in `finance_app.refresh_sessions`. No Redis.
- AES-256-GCM `secret_vault` API.
- Split Supabase URLs: `DB_URL` transaction pooler for Hikari, `DB_DIRECT_URL` direct 5432 for Flyway. Drop `connection-init-sql` `SET search_path` once `currentSchema=finance_app` is on `DB_URL`.
- Frontend auth and finance calls use `VITE_API_URL` (Spring). `credentials: 'include'`. Send the CSRF header on mutations.
- `SsrfGuard` Java class and unit tests. No new outbound fetch except the ones already inside Spring.
- Stop returning `passwordHash` from any browser-facing DTO. Password check stays in `UserService`.

### Out of scope

- Deleting `server/`. Leave it until 1.5 so you can diff behavior. Do not add routes to it.
- NVIDIA, Stripe, Alpha Vantage, SendGrid, MCP. Those callers still hit Express until 1.4. Auth and `/api/finance` CRUD must hit Spring in this sub-phase.
- Enabling session-based Spring CSRF (`JSESSIONID`). The filter is stateless.
- A Vite `server.proxy`. The browser must show the cross-origin call.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `backend/src/main/java/com/financetracker/config/SecurityConfig.java` (CSRF disabled, CORS defaults to `http://localhost:4000`)
- `backend/src/main/java/com/financetracker/config/JwtAuthenticationFilter.java`
- `backend/src/main/java/com/financetracker/controller/AuthController.java`
- `backend/src/main/java/com/financetracker/service/UserService.java`
- `backend/src/main/resources/application.properties` (single `DB_URL`, `connection-init-sql`)
- `backend/src/main/resources/application-dev.properties` (H2, Flyway off; do not make production use this)
- `server/lib/auth.ts` (cookie ages and refresh rules to preserve)
- `server/routes/auth.ts` (which routes the SPA actually calls)
- `packages/frontend/src/services/api.ts` (`VITE_MIDDLEWARE_URL`, `credentials`)
- `packages/frontend/vite.config.ts` (port 5174, no proxy)
- `packages/frontend/.env.example` and root `.env.example`
- `.env.example` keys `JAVA_ALLOWED_ORIGINS` and `DB_URL`

### Modify

- `SecurityConfig.java`, `JwtAuthenticationFilter.java`, `AuthController.java`, `UserService.java`
- `application.properties`
- `packages/frontend/src/services/api.ts` for `/api/auth` and `/api/finance` only
- `.env.example`, `packages/frontend/.env.example`

### Create

- `backend/src/main/resources/db/migration/V17__sessions_vault_and_counters.sql`
- `backend/src/main/java/com/financetracker/security/CsrfCookieFilter.java`
- `backend/src/main/java/com/financetracker/security/RefreshSessionService.java`
- `backend/src/main/java/com/financetracker/security/VaultService.java`
- `backend/src/main/java/com/financetracker/security/SecretVault.java`
- `backend/src/main/java/com/financetracker/controller/VaultController.java`
- `backend/src/main/java/com/financetracker/security/SsrfGuard.java`
- `packages/frontend/src/lib/csrf.ts`
- `backend/src/test/java/com/financetracker/security/SecretVaultTest.java`
- `backend/src/test/java/com/financetracker/security/CsrfCookieFilterTest.java`
- `backend/src/test/java/com/financetracker/security/SsrfGuardTest.java`

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

`V17__sessions_vault_and_counters.sql` is the DDL in `docs/MASTER_BUILD_PLAN.md` section 3.3: `refresh_sessions`, `secret_vault`, `rate_limit_counters`, `job_locks`, `cache_entries`.

`token_hash` is `char(64)` and is the only token column. Raw tokens are not stored.

Flyway runs on `spring.flyway.url=${DB_DIRECT_URL}`. Hikari stays on `spring.datasource.url=${DB_URL}`. If `DB_DIRECT_URL` is unset in production, boot fails. The H2 dev profile keeps Flyway disabled so local `mvn spring-boot:run` on that profile does not require Supabase. Document both URLs in `.env.example`.

Rollback: drop the five tables only when `secret_vault` is empty. Dropping `refresh_sessions` logs every user out. Do not put the drop in the Flyway folder.

`job_locks` and `cache_entries` have no writer yet. Do not insert dummy rows.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

No money formulas. No Section 8 edge is implemented here.

**Refresh hash.** `token_hash = hex(sha256(raw))`. Raw token is 32 random bytes, hex encoded. Compare with constant-time equality on the hash bytes after a parameterized lookup.

**Rotation.** Insert the new hash and delete the old hash in one transaction. If the old hash is already gone, delete every hash for that user and force login (reuse). If `now - last_activity_at > 3600 seconds`, delete and force login. `expires_at = created_at + 7 days`. Access cookie max age is 15 minutes, matching `server/lib/auth.ts`.

**Password change.** If `password_changed_at` is after the session `created_at`, revoke. The column already exists (`V5__add_password_changed_at.sql`).

**Vault.** AES-256-GCM, 12 byte nonce, 128 bit tag appended to the ciphertext, AAD `userId|purpose|keyVersion`. Key is hex `KEY_ENCRYPTION_SECRET` (64 hex chars). Production boot fails if it is missing or short. Development without the key: vault routes return 503 `{ "error": "Vault is not configured" }` and do not store plaintext.

**SSRF.** `SsrfGuard.allow(url)` accepts only `https`, rejects userinfo, rejects IP literals, and allows `integrate.api.nvidia.com` plus hosts in `SSRF_ALLOWLIST`. It does not resolve DNS in this sub-phase. Comment `ponytail:` naming that ceiling and the upgrade (resolve and reject private ranges before Phase 2 fetchers). No socket in the unit test.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

Browser base: `VITE_API_URL` (example `http://localhost:8081`). Paths stay the ones Spring already serves. Bean Validation is the runtime schema. There is no Zod package because there is no Node API after Phase 1.5.

| Method | Path | Success | Errors |
|---|---|---|---|
| POST | `/api/auth/login`, `/register`, `/demo-login` | Sets cookies. JSON `{ "user": {...} }` without `passwordHash`. Also sets `csrf_token` | 400 validation, 401 |
| POST | `/api/auth/logout` | Clears cookies | 204 |
| GET | `/api/auth/me` | `{ "user": ... }` | 401 |
| POST | `/api/vault/secrets` | `{ "id" }` | 400, 401, 403 CSRF, 503 |
| GET | `/api/vault/secrets` | Metadata only | 401 |
| DELETE | `/api/vault/secrets/{id}` | 204 | 404 `{ "error": "Secret not found" }` |
| * | `/api/finance/**` existing controllers | Unchanged bodies, money strings from 1.1 | 401, 403 CSRF on mutations |

`demo-login` is new on `AuthController`. It checks `DEMO_PASSWORD` against the demo user. If that user does not exist yet, return 503 `{ "error": "Demo user is not seeded" }`. Seeding moves in Sub-Phase 1.4. Do not create a second user store.

Auth DTOs use `@JsonIgnoreProperties(ignoreUnknown = false)`. Extra keys return 400 `{ "error": "Invalid request" }`. Password length is 8 to 200.

CSRF: enforced when an auth cookie is present, on POST, PUT, PATCH, DELETE. Missing or mismatched token: 403 `{ "error": "CSRF token missing or invalid" }`. A request with `Authorization: Bearer` and no auth cookie skips CSRF.

CORS allowed origins: `http://localhost:5174` and every origin in `FRONTEND_URL`. Headers include `X-CSRF-Token`, `Authorization`, `Content-Type`, `X-Idempotency-Key`. `Allow-Credentials: true`.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

No HITL row. No NVIDIA call. Vault writes are the logged-in user's own API calls.

`SsrfGuard` is what Sub-Phase 1.4 `WebClient` calls must use before opening a URL. The NVIDIA host is still passed through the guard.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No new page. Login, signup, demo, logout, and the finance pages keep their layout and both themes.

- `getApiBase()` in `packages/frontend/src/services/api.ts` reads `VITE_API_URL`. Production requires `https`. Dev default `http://localhost:8081`.
- Finance and auth fetches use that base, `credentials: 'include'`, and on mutations `X-CSRF-Token` from the `csrf_token` cookie via `packages/frontend/src/lib/csrf.ts`. Do not store the token in `localStorage`.
- `ForgotPasswordPage.tsx` and `ResetPasswordPage.tsx` use the same auth base.
- AI, billing, investment, and subscription URLs stay on `VITE_MIDDLEWARE_URL` until Sub-Phase 1.4. Keep that helper named `getMiddlewareBase()` so 1.4 can delete it. Do not point those paths at Spring yet.
- One loader: the buttons that already disable during submit.
- Errors show the server `error` string. No em dash.
- Do not render vault plaintext.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`SecretVaultTest`: roundtrip, AAD mismatch throws, wrong key throws, two encrypts of the same text differ.

`CsrfCookieFilterTest` with `MockMvc`: cookie present, header missing, POST returns 403. Matching header is not 403.

`SsrfGuardTest`: allow `https://integrate.api.nvidia.com/v1/models`. Reject `http://`, userinfo, `127.0.0.1`, and `integrate.api.nvidia.com.evil.com`.

### Property

50 random plaintexts. Decrypt(encrypt(x)) equals x. One flipped ciphertext byte fails.

### PostgreSQL

When `FT_PG_TEST=true` (turned on in Sub-Phase 1.7), rotate a refresh hash and assert the old hash is gone. Skipped otherwise.

### HTTP fixtures

None. No NVIDIA call.

### Playwright

`e2e/login.spec.ts` with Vite on 5174 and Spring on 8081. Login reaches the dashboard. A finance mutation is not rejected with 403.

If Spring is not running, say so. Do not point this test at Express and claim the sub-phase passed. Do not add a stub API.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd backend && mvn -B test -Dtest=SecretVaultTest,CsrfCookieFilterTest,SsrfGuardTest,JournalBalanceTest,MoneyStringsTest
npm run lint -w packages/frontend
```

Checklist:

- [ ] Browser origin 5174 is allowed. A wildcard origin is not.
- [ ] No Vite proxy was added.
- [ ] Production session cookies are `HttpOnly`, `Secure`, `SameSite=None`.
- [ ] CSRF cookie is not HttpOnly. A mismatch returns 403.
- [ ] `passwordHash` is absent from login and `/me` JSON.
- [ ] `spring.flyway.url` is `DB_DIRECT_URL`.
- [ ] Runtime URL documents port 6543, `prepareThreshold=0`, and `currentSchema=finance_app`.
- [ ] `SET search_path` init SQL is gone from the pooler path.
- [ ] `server/` was not deleted and gained no new routes.
- [ ] AI and billing frontend calls still use the middleware base, on purpose, until 1.4.

Stop. Wait for approval before Sub-Phase 1.4.
