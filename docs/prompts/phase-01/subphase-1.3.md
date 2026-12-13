# Sub-Phase 1.3 — Auth, refresh sessions, CSRF, and vault

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 1.2 gate is verified. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Keep the Express auth contract and implement the outstanding durable refresh-session and vault requirements from blueprint §3.3. Verify cookie behavior on the configured deployment shape.

## 2. Repository entry points

Inspect `server/app.ts`, `server/routes/auth.ts`, `server/middleware/auth.ts`, `server/middleware/csrf.ts`, `server/lib/cookies.ts`, `server/lib/jwt.ts`, `server/lib/secretBox.ts`, `src/services/api.ts`, `.env.example`, and `prisma/schema.prisma`.

## 3. Database and migration

Add models and a forward migration for missing security tables in blueprint §3.3. Tie refresh rows to the user, store only token hashes, and enforce atomic rotation, expiry and revocation. Review how existing token-version invalidation interacts with refresh-session rollout and document reauthentication if required. Keep the runtime `DATABASE_URL` contract. Use a direct migration connection when the deployment runtime uses a pooler and verify the chosen configuration before rollout.

Document the five Phase 1.3 tables from blueprint §3.3. Keep job locks and cache entries empty until a scoped caller needs them. Any rollback must first protect vault data and account for invalidated refresh sessions.

## 4. Deterministic behavior

Hash the opaque refresh credential with SHA-256 if introducing a replacement token format. Encrypt vault values with Node AES-256-GCM, a fresh 12-byte nonce, a 16-byte tag, and AAD binding the user, purpose and key version. Preserve compatibility with existing sealed values through an explicit migration or versioned reader. Prevent plaintext or raw credentials from reaching responses, audit or logs. Implement shared locks, cache and counters only where the scoped requirements call for them.

Generate opaque refresh credentials from 32 random bytes and store SHA-256 hex hashes only. Rotate atomically and retain enough revocation metadata to associate confirmed replay with its session owner. Revoke the user’s refresh sessions on confirmed replay or password change. Keep the one-hour idle limit and seven-day absolute expiry. Boot production with a valid 64-character hexadecimal vault key. When the vault is unavailable, return 503 `Vault is not configured` and store no plaintext. Decrypt failures return 500 `Vault decrypt failed` with redacted server logs. Check `AppUser.passwordChangedAt` against session creation and keep token-version invalidation consistent.

## 5. API and validation

Preserve `/api/auth/csrf`, login, demo login, refresh, logout and `/me`, plus password and WebAuthn flows. Keep HttpOnly auth cookies, `ft_csrf` plus `X-CSRF-Token`, and `credentials: 'include'`. Verify allowed-origin preflight and mutation enforcement. Use current same-origin/Lax defaults and Secure cookies in production. For a supported cross-site configuration, require `SameSite=None; Secure` and verify the actual browser session. Signed raw Stripe webhooks retain their CSRF exception. External provider traffic uses a restricted destination allowlist, bounded timeouts, and controlled redirects.

Keep the 15-minute access lifetime and seven-day refresh lifetime. Enforce the planned one-hour idle limit on durable sessions. Handle replay without treating a legitimate parallel refresh as an independent session. Test the chosen policy at that boundary.

Vault endpoints under `/api/vault/secrets` are owner-scoped. POST creates an entry and returns its ID. GET returns metadata only. DELETE `/:id` returns 204, or 404 for a missing or foreign ID. Use cookie auth and CSRF for writes. Preserve the consolidated CSRF middleware’s current mutation coverage, including pre-login bootstrap.

Use strict Zod bodies for the scoped auth payloads with 400 `Invalid request` for unexpected keys. Keep the original 8–200 character password bounds on password creation and change. Preserve the existing Express auth envelopes and status codes where clients rely on them. Exclude `passwordHash` from all browser responses. Validate new vault payloads with strict Zod objects and the blueprint purpose enum. Use `ALLOWED_ORIGINS` for exact credentialed origin matching. Verify auth error and cookie behavior through the configured Express deployment. For outbound integrations use HTTPS and a shared TypeScript destination check with exact provider hostnames. Reject credentials in URLs and IP-literal destinations. Use `SSRF_ALLOWLIST` for explicitly configured provider hosts, and apply the check before making calls in 1.4.

## 6. HITL and AI

Vault reads are server-side and never become AI prompt material. Preserve the Phase 1 model.

## 7. Frontend behavior

Reuse `src/services/api.ts` for bootstrap, auth retry and CSRF headers. Verify a browser session can refresh, sign out, and recover from expiration.

## 8. Required tests

Cover forged/missing CSRF, refresh rotation, old-token replay and concurrent refresh, logout, owner isolation, vault roundtrip and tampered or wrong-context decrypt, and redacted errors. Use local or disposable data. Exercise 50 generated plaintext round trips, different nonces for two seals of the same input, and a one-byte tamper rejection. Test CORS exact-origin matching and both missing and matching CSRF headers. Test the destination validator without network calls.

## 9. Verification and sign-off

Run `npm run db:migrate`, `npm run lint`, `npm test`, and `npm run test:e2e -- e2e/login.spec.ts e2e/comprehensive-auth.spec.ts`. Record session rollout and cookie assumptions.
