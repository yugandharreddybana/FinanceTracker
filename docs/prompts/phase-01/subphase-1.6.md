# Sub-Phase 1.6 — HITL queue, model registry, and approvals inbox

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 1.5 gate is verified. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Build human-in-the-loop (HITL) proposals, atomic decisions, append-only audit, a read-only model registry, and `/app/approvals`. Reserve embeddings infrastructure for later producers.

## 2. Repository entry points

Inspect `server/routes/finance.ts`, `server/services/audit.ts`, `server/app.ts`, `prisma/schema.prisma`, `prisma/sql/constraints.sql`, `src/services/api.ts`, `src/App.tsx`, `src/components/AuditLogPage.tsx`, and existing app navigation. Add a scoped Express router and service, `HitlAction` and `HitlStatus` in `src/types.ts`, a frontend client using the shared auth client, and `src/components/ApprovalsPage.tsx` registered through `src/App.tsx` and `src/components/Sidebar.tsx`.

## 3. Database and migration

Use blueprint §§3.4–3.5 for tables, checks, indexes, append-only SQL rules and six seed rows. Add forward Prisma migrations. Seed the exact six roles, slugs and fallbacks in blueprint §3.4 using `ON CONFLICT (role) DO NOTHING`. Use `no_update_hitl_audit_log` and `no_delete_hitl_audit_log` rules so direct mutation attempts leave audit rows unchanged. Verify pgvector is installed and visible to the migration connection. Map the unspecified vector column with Prisma `Unsupported("vector")`, using migration SQL and parameterized SQL when a future phase needs it. Leave dimensions null, chunks empty, and HNSW for Phase 9.

Keep the original document-chunk uniqueness target scoped to source type, source ID and chunk index. Confirm how source IDs are namespaced before adding any tenant-specific change to this key. Before any manual rollback, protect the queue and its audit history. Keep the shared pgvector extension installed.

## 4. Deterministic behavior

Insert `PENDING` and `PROPOSED` audit together. An owner-scoped conditional update on `PENDING` and its audit insert share one transaction, so concurrent decisions cannot both succeed. Edit accepts full replacement JSON and computes `{ changed: [{ path, before, after }] }` server-side. Reject records an optional reason of up to 500 characters. Reserve `EXPIRED` for later scheduling. Validate decimal fields using 1.1; the decision service performs no financial calculation or journal posting.

Set `decided_at` and `decided_by` on each decision and audit the matching `APPROVED`, `EDITED_APPROVED`, or `REJECTED` event. Compute scalar-leaf diffs and validate proposal money fields `amount`, `price`, `quantity`, and `rate` for both original and edited proposals.

## 5. API and validation

Cookie auth and Zod validation on all routes. CSRF on mutations. Under `/api/finance/hitl`, `GET /` filters by status and returns `{ actions }`, `GET /:id` includes audit, `POST /` creates a proposal, and `POST /:id/approve`, `/edit`, `/reject` return the new status. `GET /api/finance/ai/models` returns the six registry rows. Use 400 for invalid inputs, 401 for missing auth, 404 for missing or foreign actions, and 409 for a repeated decision. Bound proposal and replacement JSON to 32 KiB. Proposal money fields require decimal strings even while Phase 1.1 accepts legacy numeric tokens on finance routes. Accept the eight checkpoint names in blueprint §1.5 and validate the risk tier against the policy, not solely client input.

Use `hitl_` IDs with 1–40 characters from `[A-Za-z0-9._-]` after the prefix. Proposal and decision responses include the ID and status, with the computed diff on edit. Preserve the error bodies `Tier 0 is not queued`, `Action is not pending`, `Proposal is too large`, and `Proposal money field is not a decimal string` in the normal error envelope.

## 6. HITL and AI

Tier 0 stays out of the queue. Tiers 1 and 2 require a human decision in Phase 1. Audit includes `citedCalcIds` and `citedRecordIds`. The default inbox is empty, including for demo users. There are no provider calls or financial apply handlers in this gate. Registry seeds stay inactive until Phase 9. Preserve the runtime model. Provide an authenticated inbox form to create a real `BUILD_EXECUTION` test proposal with a note.

## 7. Frontend behavior

Add Approvals to the existing Workspace navigation. Default to Pending and provide Approved and Rejected filters. Display proposals, citations, audit history, and decision controls. Reuse the app's loading, empty, error, retry, and theme patterns. Redact sensitive keys recursively before display and keep secrets out of persisted proposal payloads.

Use the copy “Approvals”, “Nothing is applied to your accounts until you approve it.”, “No calculation cited”, and “That edit is not valid JSON”. The empty state uses “No approvals” and “Proposals from imports and the assistant will wait here.” Render pretty JSON and use `ClipboardCheck` in Workspace navigation. Match the audit page’s light and dark borders, disable decisions while a request is pending, and omit CSRF headers on reads. Redact keys matching `/password|secret|token|plaintext/i`.

## 8. Required tests

On PostgreSQL verify append-only rules, two competing decisions, rollback when audit fails, owner isolation, six seeded roles, and zero journal/finance side effects. Add Playwright coverage for empty inbox, a real proposal, invalid edit, and a successful decision.

Use the demo-session helper on the actual app. Create a proposal from the inbox form, approve it, assert it leaves Pending and appears in Approved, and confirm the note does not appear as a transaction merchant. Validate `10.5000`, reject `1.2.3`, and check a single-leaf edit reports one path across 30 generated flat objects. Verify an unchanged or single-leaf edit reports the expected diff. Exercise randomized flat JSON objects and the no-op effect of direct audit UPDATE and DELETE attempts.

## 9. Verification and sign-off

Run `npm run db:migrate` on disposable pgvector PostgreSQL, `npm run lint`, `npm test`, and `npm run test:e2e -- e2e/approvals.spec.ts` after adding the spec. Sign off with audit, concurrency and ledger evidence.
