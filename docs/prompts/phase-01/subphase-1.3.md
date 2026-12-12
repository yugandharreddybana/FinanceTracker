# Sub-Phase 1.3 — Sessions, CSRF, vault, and the shared database

**Depends on:** Sub-Phases 1.1 and 1.2 signed off.
**Flyway:** `V17__sessions_vault_and_counters.sql`
**Does not start:** HITL UI, chatbot, broker connections.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Persist refresh sessions in `finance_app.refresh_sessions` as SHA-256 hashes. Redis may mirror them. Redis is not required to log in.
- Double-submit CSRF on Express for cookie-authenticated mutating requests.
- AES-256-GCM `secret_vault` API for the four purposes in the blueprint. No caller stores a broker token yet. The API and tests exist.
- Wire `DATABASE_URL` with the `pg` driver already in `server/package.json` to that same database. Remove the false JSON-store warning in `server/index.ts`.
- Add `zod` on Express for the auth bodies this sub-phase touches and for the vault routes.
- Add `server/lib/ssrf.ts` and tests. Do not fetch new hosts.
- Stop returning `passwordHash` from the session lookup path. Password check stays inside Spring login.

### Out of scope

- Enabling Spring CSRF (`SecurityConfig.java` stays `csrf` disabled). The browser does not call Spring.
- Rewriting every finance POST body to Zod. New routes and the auth routes listed below are in scope. Existing transaction proxies stay as they are.
- Removing `NSE_MOCK` (Phase 5).
- A settings UI for the vault beyond a hidden API. No button that claims a broker is connected.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `server/lib/auth.ts` (`createRefreshToken`, `verifyAndRotateRefreshToken`, `devRefreshTokens`, `cookieOptions`)
- `server/middleware/auth.ts`
- `server/routes/auth.ts`
- `server/index.ts` (CORS, `DATABASE_URL` warning, listen `0.0.0.0`)
- `server/lib/redis.ts`
- `backend/src/main/java/com/financetracker/controller/AuthController.java`
- `backend/src/main/java/com/financetracker/service/UserService.java`
- `backend/src/main/java/com/financetracker/config/SecurityConfig.java`
- `.env.example` (`KEY_ENCRYPTION_SECRET`, `DATABASE_URL`, `DB_URL`)
- `packages/frontend/src/services/api.ts` (where headers are attached)

### Modify

- `server/lib/auth.ts` so refresh tokens use PostgreSQL first.
- `server/middleware/auth.ts` to enforce CSRF after the user is known.
- `server/index.ts` boot check: in production, `DATABASE_URL` must connect and `select 1` from `finance_app.app_users` must succeed. Delete the JSON fallback sentence.
- `server/routes/auth.ts` request bodies validated by Zod.
- `packages/frontend/src/services/api.ts` and the auth client (search `credentials: 'include'` and login fetch in `packages/frontend/src`) to send `X-CSRF-Token` from the `csrf_token` cookie on mutating requests.
- `backend` auth find-user DTO: split a public session DTO from the password record.

### Create

- `backend/src/main/resources/db/migration/V17__sessions_vault_and_counters.sql`
- `server/lib/pg.ts` (single `Pool`, `search_path` `finance_app`)
- `server/lib/csrf.ts`
- `server/lib/ssrf.ts`
- `server/lib/vault.ts` (calls Spring; does not encrypt in two places)
- `backend/src/main/java/com/financetracker/security/SecretVault.java`
- `backend/src/main/java/com/financetracker/security/VaultService.java`
- `backend/src/main/java/com/financetracker/controller/VaultController.java`
- `server/routes/vault.ts` mounted at `/api/vault` from `server/index.ts` (not a finance proxy, because the body must be validated before it is stored; the handler still forwards to Spring with the user JWT)
- `packages/frontend/src/lib/csrf.ts`
- `server/test/csrf.test.ts` using `node:test` and `tsx`
- `server/test/ssrf.test.ts`
- `backend/src/test/java/com/financetracker/security/SecretVaultTest.java`

### Dependency

Add `zod` to `server/package.json` only. Reason: the server has no runtime schema library. Do not add Zod to the frontend in this sub-phase.

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

File `V17__sessions_vault_and_counters.sql` matches `docs/MASTER_BUILD_PLAN.md` section 3.3 exactly (`refresh_sessions`, `secret_vault`, `rate_limit_counters`, `job_locks`, `cache_entries`).

`VaultService` is the only writer of `secret_vault`. Express `pg.Pool` is the writer of `refresh_sessions` and, for the finance rate limiter replacement, `rate_limit_counters`.

Rate limiter: replace the in-memory `express-rate-limit` store on `financeRouter` with a small store that `INSERT ... ON CONFLICT` increments `hits` when `window_start` is inside the window, otherwise resets. Key is `finance:<ip>`. If `DATABASE_URL` is missing in development, keep the current memory store and log `console.error` once. In production, missing `DATABASE_URL` already aborts boot.

`job_locks` and `cache_entries` are created and unused. That is intentional schema reservation. Do not add a dummy cron. Do not add a dummy cache call on the request path.

Rollback: `DROP TABLE` the five tables only if `secret_vault` is empty and you accept logging every user out (`refresh_sessions` drop). Document that in the PR. Do not ship the drop as a Flyway version.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

No money formulas.

**Refresh hash.** `token_hash = hex(sha256(rawToken))` with raw token 32 random bytes hex (64 chars), the same length `createRefreshToken` already uses. Lookup uses the hash. Compare with `crypto.timingSafeEqual` on the hash bytes, not on a SQL string built by concatenation. Use a parameterized query.

**Rotation.** On refresh: insert the new hash, delete the old hash, in one transaction. If the old hash is already gone, return null (reuse detection: also delete all hashes for that `user_id` and force login). Inactivity: if `now - last_activity_at > 3600 seconds`, delete and return null (same rule as the current Redis path). Expiry: `expires_at = created_at + 7 days`.

**Password-changed invalidation.** Keep the existing `passwordChangedAt` check in `verifyAndRotateRefreshToken`.

**CSRF.** On login, register, and demo-login success, set cookie `csrf_token` (not httpOnly, `sameSite=lax`, `secure` in production, `path=/`, 7 day max age) to 32 random bytes hex. Also return `csrfToken` in the JSON so a pure Bearer client can ignore it.

Mutating methods: POST, PUT, PATCH, DELETE.

Enforce when the request carries `auth_token` or `refresh_token` cookie. Compare header `X-CSRF-Token` to the cookie with `timingSafeEqual`. Mismatch: 403 `{ "error": "CSRF token missing or invalid" }`.

Skip CSRF when there is no auth cookie and the caller used `Authorization: Bearer`. Skip CSRF for `POST /api/billing/webhook` (Stripe signature is the authenticator). Skip CSRF for `GET`, `HEAD`, `OPTIONS`.

**Vault.** `AES/GCM/NoPadding`, 12 byte nonce from `SecureRandom`, 128 bit tag appended to ciphertext, AAD UTF-8 `userId|purpose|keyVersion`. Key: hex-decode `KEY_ENCRYPTION_SECRET`. Boot fails in production if it is not 64 hex chars. Development without the key: vault routes return 503 `{ "error": "Vault is not configured" }`. They do not store plaintext.

**SSRF allowlist.** `assertAllowedUrl(url)` parses with `new URL`. Reject non-https, reject username/password in the URL, reject hosts that are IP literals, reject hosts not in the allowlist. Default allowlist: `integrate.api.nvidia.com`. Extra hosts only from `SSRF_ALLOWLIST` comma-separated hostnames. No DNS resolution in 1.3 (that is a ceiling: a CNAME to a private host is not checked). Comment `ponytail:` in `ssrf.ts` naming that ceiling and the upgrade (resolve and reject private ranges before Phase 2 fetchers). Unit tests cover the parser rules. No live socket.

**Find-user.** `GET /api/auth/find-user` response used by `findUserByEmail` drops `passwordHash` and `salt`. Add `POST /api/auth/check-password` that accepts email, password, and the system JWT, and returns `{ "ok": true }` or 401. Login in `server/routes/auth.ts` calls `check-password` instead of comparing the hash in Node. If the hash compare currently happens in Spring `AuthController` already, keep that and only remove the hash from the find-user JSON. Read `AuthController.java` and `UserService.java` and keep a single compare implementation. Do not compare in both places.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

| Method | Path | Auth | Body | Success | Errors |
|---|---|---|---|---|---|
| POST | `/api/vault/secrets` | user JWT | `{ "purpose": "BROKER_TOKEN" \| "MARKET_DATA_KEY" \| "POLICY_ID" \| "STATEMENT_PASSWORD", "plaintext": string }` max 4000 chars | `{ "id": string }` | 400 validation, 401, 403 CSRF, 503 vault down |
| GET | `/api/vault/secrets` | user JWT | | `{ "secrets": [{ "id", "purpose", "createdAt" }] }` no ciphertext | 401 |
| DELETE | `/api/vault/secrets/{id}` | owner | | 204 | 404 `{ "error": "Secret not found" }` |

Zod:

```ts
export const vaultPutSchema = z.object({
  purpose: z.enum(['BROKER_TOKEN', 'MARKET_DATA_KEY', 'POLICY_ID', 'STATEMENT_PASSWORD']),
  plaintext: z.string().min(1).max(4000),
}).strict();
```

Auth Zod (strict objects, unknown keys fail 400 `{ "error": "Invalid request" }`):

- login: `{ email: string email, password: string min 8 max 200 }`
- register: email, password, name min 1 max 120
- forgot-password: `{ email }`
- reset-password: `{ token: string min 10 max 200, password }`
- change-password: `{ oldPassword, newPassword }`

Do not log the Zod error input.

CSRF failures are 403. Validation failures are 400. Vault decrypt failure is 500 `{ "error": "Vault decrypt failed" }` and `console.error` with the id only.

Rate limit rows use the existing finance limiter thresholds in `server/routes/finance.ts` (production 200 per 15 minutes). Status 429 body stays `{ "error": "Too many requests, please try again later" }`.

`ID_PATTERN` applies to vault ids. Generate `sec_` + 22 url-safe chars.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

No HITL. Vault writes are user-initiated API calls, not model proposals. Phase 6 and Phase 7 will wrap broker tokens and policy ids in checkpoint `DOCUMENT_INGESTION` or `TRADE_EXECUTION` before they call this API from a chatbot. The API itself stays available to the logged-in user.

SSRF helper is the contract Phase 9 fetchers must call. A fetcher that uses raw `fetch` on a model-supplied URL is a defect.

No citations.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

No new page. Login, signup, demo login, logout, and password screens keep their layout and both themes.

- After login, the CSRF cookie is set by the server. The client reads `csrf_token` and sends `X-CSRF-Token` on later mutations. If the cookie is missing, the mutation shows the existing toast or inline error with the server `error` string.
- Do not put the CSRF token in `localStorage`.
- Do not render vault plaintext anywhere.
- Do not add a "connect broker" button.
- Loading: the buttons that already disable while the auth request is in flight stay the only loader.
- Empty and error: unchanged copy, no em dash.

`api.ts` helper `financeHeaders()` adds the CSRF header for POST, PUT, PATCH, DELETE when `document.cookie` contains `csrf_token`. GET stays without it.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`SecretVaultTest` (JUnit, no database): encrypt and decrypt a string, AAD mismatch throws, wrong key throws, nonce is 12 bytes, ciphertext differs for two encrypts of the same text.

`ssrf.test.ts`:

- `https://integrate.api.nvidia.com/v1/models` allowed.
- `http://integrate.api.nvidia.com/v1` rejected.
- `https://user:pass@integrate.api.nvidia.com/` rejected.
- `https://127.0.0.1/` rejected.
- `https://evil.example/nvidia` rejected.
- `https://integrate.api.nvidia.com.evil.com/` rejected.

`csrf.test.ts`: feed the pure compare function equal tokens, different lengths, and a missing header. Different lengths must not throw out of `timingSafeEqual`; return false.

### Property

50 random plaintexts length 1–200. Decrypt(encrypt(x)) equals x. Flipping one ciphertext byte fails decrypt.

### PostgreSQL

When `FT_PG_TEST=true`, insert a refresh hash and rotate it: old hash gone, new hash present, reuse of the old raw token deletes the user's remaining rows. Skipped otherwise. Phase 1.5 enables it.

### HTTP fixtures

None. Do not call NVIDIA. The SSRF test does not open a socket.

### Playwright

`e2e/login.spec.ts` and `e2e/signup.spec.ts`. Login must still reach the dashboard. A mutation after login (open transactions if the suite already does, or the existing demo path) must not 403. If it 403s, the client is not sending the header: fix the client.

Add `e2e/csrf-cookie.spec.ts` only if you can do it without a secret in the repo: log in through the UI, then `page.evaluate` a `fetch` POST to `/api/vault/secrets` without the header and expect 403. With the header copied from the cookie, a 503 is acceptable when the vault key is unset in the e2e environment. 401 is not, because the user just logged in.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd server && npx tsc --noEmit
cd server && npx tsx --test test/csrf.test.ts test/ssrf.test.ts
cd backend && mvn -B test -Dtest=SecretVaultTest,JournalBalanceTest,MoneyStringsTest
npm run lint -w packages/frontend
```

Checklist:

- [ ] Production boot refuses a missing or non-connecting `DATABASE_URL`.
- [ ] Log line about a JSON user store is gone.
- [ ] Refresh works with Redis stopped (manual or test).
- [ ] Raw refresh token is not in the table.
- [ ] `passwordHash` is not in `findUserByEmail`'s JSON.
- [ ] Cookie mutation without CSRF returns 403.
- [ ] Bearer-only mutation without a cookie is not blocked by CSRF.
- [ ] Stripe webhook route does not require CSRF.
- [ ] Spring CSRF is still disabled.
- [ ] Vault stores no plaintext column.
- [ ] `zod` is the only new runtime dependency.
- [ ] `NSE_MOCK` is untouched (still present, still a known issue for Phase 5).
- [ ] No HITL table yet.

Stop. Wait for approval before Sub-Phase 1.4.
