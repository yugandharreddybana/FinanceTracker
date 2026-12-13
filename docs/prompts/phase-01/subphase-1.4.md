# Sub-Phase 1.4 — Provider integration parity

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 1.3 gate is verified. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Verify and repair integrations already hosted by Express: AI and streaming, Stripe, market quotes, mail, demo seed, MCP, and Smart Add. Preserve existing routes and response shapes.

## 2. Repository entry points

Inspect `server/routes/ai.ts`, `server/routes/billing.ts`, `server/routes/subscription.ts`, `server/routes/investment.ts`, `server/routes/finance.ts`, `server/services/mail.ts`, `server/services/users.ts`, `server/lib/smartAddNormalize.ts`, `src/services/aiService.ts`, `src/services/investmentService.ts`, `src/services/mcpClient.ts`, and `server/app.ts`.

## 3. Database and migration

Reuse existing subscription, usage, and user models. Document any genuine schema gap against the Phase 1 boundaries. Verify duplicate provider events and repeated demo bootstraps do not duplicate state.

Implement the original sync cache contract on the authenticated GET and POST routes. The current POST writes ledger-backed transactions and GET returns an empty list. Maintain the durable POST behavior and populate the owner-scoped cache with the synced payload. GET returns the current authenticated user’s cached transactions within the TTL and an empty list on expiration. Use a per-user `txn_cache:<userId>` key and a 3,600-second TTL. Reject inputs above 5,000 rows or 1,000,000 bytes with 413. Keep the cache separate from the durable transaction and journal writes now implemented by Express. Preserve those writes and their response contracts.

Use `ensureDemoUser` and the existing user/subscription services for idempotent application bootstrap. Verify the five original seed identities and tier assignments below. Seed the demo account when `DEMO_PASSWORD` is configured and the four tier fixtures only when the operator configures `ADMIN_SEED_PASSWORD`. Keep credentials environment-only. Reuse existing user IDs and verify the tier and email-verification state on repeat runs.

| Account | Plan tier |
|---|---|
| `demo@yugifinance.com` | `FREE` |
| `yugi@example.com` | `ENTERPRISE` |
| `free@yugifinance.com` | `FREE` |
| `pro@yugifinance.com` | `PRO` |
| `enterprise@yugifinance.com` | `ENTERPRISE` |

## 4. Deterministic behavior

Keep money normalization in the shared decimal path, including AI-extracted proposed amounts. Smart Add returns validated intent data for review and existing user-driven saves. Label stale and development catalog data according to the existing UI contract.

Consume one quota unit in-process before provider work. Use the existing Stripe price environment variables and update the affected user’s plan in one database transaction without forwarding to another process. Serialize quote prices as scale-4 strings. Allow fixture quotes only in development when the quote provider key is absent. In production, return 503 with `Market data is not configured` when quotes are unconfigured. Phase 5 owns replacement of the development catalog. Any Stripe checkout or portal fallback is development-only.

## 5. API and validation

Exercise `/api/ai/process-input`, `/api/ai/chat`, `/api/ai/chat-stream`, `/api/billing/checkout`, `/api/billing/portal`, `/api/billing/webhook`, `/api/investment/stock/:symbol`, `/api/finance/mcp/sse` and `/api/finance/mcp/message`. Verify auth, quotas, bounded payloads, CSRF for browser writes and exact raw bytes for Stripe signature verification. Preserve SSE framing and terminal/error behavior and stop upstream work when clients disconnect. Use configured provider hosts and credentials on the server.

Include `/api/ai/categorize`, `/analyze-file`, `/oracle`, `/insights`, `/forecast`, and `/tax-suggestions` under the AI prefix in the parity matrix. GET forecast returns 405 and unconfigured AI returns 503. Preserve public GET `/api/billing/plans` and the authenticated GET `/api/subscription/me`. Validate quote symbols with `^[A-Za-z0-9]{1,20}$`. Verify GET and POST `/api/finance/sync-transactions` and generic 200 responses for forgot-password. Mail only on a matching user and configured `SENDGRID_API_KEY` and `EMAIL_FROM`.

Use native Express SSE with `Content-Type: text/event-stream` and `X-Accel-Buffering: no`. Missing `Stripe-Signature` returns 400 `Missing stripe-signature`. Unconfigured AI returns 503 `AI service not configured` and GET forecast returns 405 `POST only`. MCP SSE sends `endpoint` first, binds the channel to the authenticated user and keeps credentials out of URLs. Enforce the message field allowlist, 404 for unknown channels, and 403 for another user’s channel. For AI SSE, verify buffering behavior and bounded provider timeouts against the original 30-second chat and 60-second stream targets.

## 6. HITL and AI

Keep `meta/llama-3.3-70b-instruct`. Preserve forecast and tax interfaces pending the deterministic replacement in later phases. AI output grants no new write or posting authority. Existing authenticated MCP transaction mutations must use the Phase 1.2 entry points in `server/services/ledger.ts`. Verify their journal behavior and leave new AI write tools for the planned later phase.

## 7. Frontend behavior

Reuse the credentialed frontend services. Verify loading, retry, streamed errors, and completed responses without changing the shell.

## 8. Required tests

Verify the model request field, scale-4 Smart Add money output, 20 generated currency codes against `normalizeCurrencyCode`, a successful development `RELIANCE` quote and an unconfigured production 503. MCP `update_budget` drops server-owned `spent`. Store a provider chunk fixture with `data: {"choices":[{"delta":{"content":"ok"}}]}` for the SSE parser. Use deterministic HTTP fixtures for success, timeout and malformed provider responses. Cover SSE completion/disconnect, signed and rejected Stripe payloads, quote failure, mail invocation, repeatable demo seed, MCP auth, and Smart Add normalization. Use sandbox billing fixtures and avoid external sends during tests.

## 9. Verification and sign-off

Run `npm run lint`, `npm test`, and `npm run test:e2e -- e2e/demo-account.spec.ts e2e/subscription.spec.ts`. Record integration checks by route, including whether each result came from fixtures or an actual supported runtime.
