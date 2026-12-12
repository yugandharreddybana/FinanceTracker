# Phase 1 Sub-Phase 1.4 sign-off

**Scope:** Move AI, Stripe, quotes, mail, sync cache, and MCP into Spring. Frontend drops middleware base.
**Spec:** `docs/prompts/phase-01/subphase-1.4.md`
**Date:** 2026-12-12
**Branch:** `cursor/phase-01-7210`

## Deliverables

- [x] `AiController` + `NvidiaClient` (`meta/llama-3.3-70b-instruct`) with chat, stream (`SseEmitter`), insights, forecast, tax, process-input, categorize, analyze-file, oracle
- [x] `BillingController` + webhook raw-body filter; missing `Stripe-Signature` → 400
- [x] `QuoteController` via `SsrfGuard`; production without Alpha Vantage → 503; dev NSE mock for RELIANCE etc. with scale-4 string prices
- [x] `PasswordMailer` (SendGrid) + Spring `forgot-password` / `reset-password` OTP via `cache_entries`
- [x] `TransactionSyncController` on `cache_entries` with 5000-row / 1MB caps
- [x] `McpSseController` + `McpAllowlist` (`update_budget` drops `spent`)
- [x] Frontend: no `VITE_MIDDLEWARE_URL` / `MIDDLEWARE_BASE` / `getMiddlewareBase`
- [x] `server/` still on disk, unused by the SPA for these routes
- [x] `pom.xml`: `stripe-java` + `spring-boot-starter-webflux`

## Commands

```bash
cd backend && mvn -B test -Dtest=SmartAddNormalizerTest,NvidiaClientTest,QuoteControllerTest,McpAllowlistTest,CsrfCookieFilterTest
# Tests run: 10, Failures: 0

npm run lint -w packages/frontend
# tsc --noEmit, exit 0

rg -n "VITE_MIDDLEWARE_URL|MIDDLEWARE_BASE" packages/frontend/src
# no matches
```

## Stop

Wait for approval before Sub-Phase 1.5 (delete `server/`).
