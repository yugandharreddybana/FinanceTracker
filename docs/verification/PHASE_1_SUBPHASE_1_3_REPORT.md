# Phase 1 Sub-Phase 1.3 sign-off

**Scope:** Browser calls Spring (CORS, HttpOnly cookies, CSRF, vault, Supabase dual URLs). Also repairs Sub-Phase 1.1 / 1.2 gaps found after main merge.
**Spec:** `docs/prompts/phase-01/subphase-1.3.md`
**Date:** 2026-12-12
**Branch:** `cursor/csrf-security-1-3-7210`

## Gaps found in 1.1 and 1.2 (and fixes in this branch)

| Gap | Source | Fix |
|---|---|---|
| Frontend money fields reverted to `number` after pricing merge onto main | 1.1 regression | Restored string money types, `decimal.js`, `money.ts` helpers, and page/context math from `200f368` |
| `formatCurrency` forced 0 fraction digits (₹123.45 → ₹123) | 1.1 regression | `formatCurrency` delegates to `formatMoney` again |
| `decimal.js` removed to unblock npm ci after types reverted | 1.1 / CI | Re-added `decimal.js` with lockfile update |
| Demo account seeded as FREE → plan 403s emptied UI | Cross-cutting QA | `AdminAccountTierSeeder` sets `demo@yugifinance.com` to `ENTERPRISE` |
| `recurring_payments` date/column drift broke journal-era seed | 1.2 | Already repaired in `V17__sessions_vault_and_counters.sql` |

## Sub-Phase 1.3 deliverables

- [x] CORS allows `http://localhost:5174` (+ `127.0.0.1:5174`) and `FRONTEND_URL` entries. No wildcard. `allowCredentials=true`.
- [x] `auth_token` / `refresh_token` HttpOnly cookies. Prod: `SameSite=None; Secure`. Local: `SameSite=Lax`.
- [x] `csrf_token` cookie is not HttpOnly. Mutations require matching `X-CSRF-Token`. Bearer-only clients skip CSRF.
- [x] Refresh sessions stored as SHA-256 `token_hash` in `finance_app.refresh_sessions`.
- [x] AES-256-GCM vault API + `SsrfGuard` + unit tests (from prior commit on this branch).
- [x] Flyway uses `DB_DIRECT_URL`; Hikari uses pooler `DB_URL` with `currentSchema=finance_app` (no `SET search_path` init SQL).
- [x] Frontend auth + finance use `VITE_API_URL` + `credentials: 'include'` + CSRF helper. AI/family/audit still use `getMiddlewareBase()` until 1.4.
- [x] Auth responses use `AuthUserDto` (`uid` / `email` / `name`). `passwordHash` and `salt` are `@JsonIgnore` on `AppUser`.
- [x] `demo-login` on Spring `AuthController`.
- [x] No Vite proxy. `server/` not deleted and gained no new routes.
- [x] Forgot/reset OTP email remains on Express until 1.4 (SendGrid). Documented intentionally.

## Commands

```bash
cd backend && mvn -B test -Dtest=SecretVaultTest,CsrfCookieFilterTest,SsrfGuardTest,JournalBalanceTest,MoneyStringsTest,AdminAccountTierSeederTest
# Tests run: 31, Failures: 0

npm run lint -w packages/frontend
# tsc --noEmit, exit 0

cd packages/frontend && npx tsx --test src/lib/money.node-test.ts
# tests 4, pass 4
```

## Stop

Wait for approval before Sub-Phase 1.4. Do not deploy to Vercel until explicitly requested.
