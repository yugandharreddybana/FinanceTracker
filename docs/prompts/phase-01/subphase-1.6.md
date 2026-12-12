# Sub-Phase 1.6 — HITL queue, model registry, and approvals inbox

**Depends on:** Sub-Phase 1.5 signed off. The browser calls Spring only. `server/` is gone.
**Flyway:** `V18__hitl_and_model_registry.sql`, `V19__document_chunks.sql`
**Does not start:** Chatbot rewrite, trade execution, document parsing, applying proposals to the ledger.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Create `hitl_action_queue`, append-only `hitl_audit_log`, `ai_model_registry` with six seed rows, and empty `document_chunks`.
- `HitlService.propose` and decision endpoints on Spring. Tier 2 approve records the decision and does not call `JournalService`.
- Page `/app/approvals` calling `VITE_API_URL` with the CSRF header.
- Sidebar entry.
- Registry seed only. `AiController` keeps `meta/llama-3.3-70b-instruct`.

### Out of scope

- Auto-applying any financial proposal.
- `GET /api/ai/preflight` (Phase 9).
- Inserting document chunks or an HNSW index.
- Setting `embedding_dimensions`. Leave it null.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `backend/src/main/resources/db/migration/V2__audit_idempotency_budget_period.sql` (rule pattern)
- `backend/src/main/java/com/financetracker/model/AuditLog.java`
- `backend/src/main/java/com/financetracker/controller/AuditLogController.java`
- `packages/frontend/src/components/AuditLogPage.tsx`
- `packages/frontend/src/components/Sidebar.tsx`
- `packages/frontend/src/App.tsx`
- `packages/frontend/src/components/PageStates.tsx`
- `packages/frontend/src/types.ts`
- `packages/frontend/src/services/api.ts`
- `packages/frontend/src/lib/csrf.ts`
- `docs/MASTER_BUILD_PLAN.md` sections 1.5, 3.4, and 3.5

### Modify

- `Sidebar.tsx`: add Approvals in the Workspace section.
- `App.tsx`: render the page for tab `approvals`.
- `types.ts`: add `HitlAction` and `HitlStatus`.

### Create

- `backend/src/main/resources/db/migration/V18__hitl_and_model_registry.sql`
- `backend/src/main/resources/db/migration/V19__document_chunks.sql`
- `backend/src/main/java/com/financetracker/hitl/HitlAction.java`
- `backend/src/main/java/com/financetracker/hitl/HitlAuditEntry.java`
- `backend/src/main/java/com/financetracker/hitl/AiModelRegistryEntry.java`
- `backend/src/main/java/com/financetracker/hitl/HitlService.java`
- `backend/src/main/java/com/financetracker/hitl/HitlController.java`
- `backend/src/main/java/com/financetracker/hitl/DocumentChunk.java`
- `packages/frontend/src/components/ApprovalsPage.tsx`
- `packages/frontend/src/services/hitlService.ts`
- `backend/src/test/java/com/financetracker/hitl/HitlGateTest.java`

`hitlService.ts` uses `getApiBase()` and the CSRF helper. It does not call a second host.

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

V18 is the DDL in blueprint section 3.4, plus the six seed rows and the append-only rules:

```sql
INSERT INTO finance_app.ai_model_registry (role, slug, fallback_slug) VALUES
    ('FAST_ROUTER', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'perplexity-ai/perplexity-decider-v1.3'),
    ('DEEP_REASONER', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3-ultra-550b-a55b'),
    ('DOC_PARSER', 'nvidia/nemotron-3.5-parse', NULL),
    ('VISION_ANALYZER', 'nvidia/nemotron-3.5-super-vl-120b-a12b', NULL),
    ('EMBEDDER', 'nvidia/nemotron-3.5-embed-8b', NULL),
    ('RERANKER', 'nvidia/nemotron-3.5-rerank-8b', NULL)
ON CONFLICT (role) DO NOTHING;
```

Create rules `no_update_hitl_audit_log` and `no_delete_hitl_audit_log` with the same `pg_rules` existence check V2 uses.

V19 is blueprint section 3.5. Raise if the `vector` extension is missing.

No HNSW index. `embedding` stays an unspecified `vector`.

Rollback: drop rules and tables only if the queue is empty or you have exported it. Do not drop `vector`.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

No money math. If `proposal_json` contains `amount`, `price`, `quantity`, or `rate`, validate it with the Phase 1.1 decimal patterns. Invalid: 400 `{ "error": "Proposal money field is not a decimal string" }`. Do not evaluate the amount.

**Propose.** Insert `PENDING`, audit event `PROPOSED`. `riskTier` 0 returns 400 `{ "error": "Tier 0 is not queued" }`.

**Approve.** Status must be `PENDING`. Set `APPROVED`, `decided_at`, `decided_by`. Audit `APPROVED`. Do not call `JournalService`.

**Edit.** Full replacement JSON. Java walks scalar leaves and stores `diff_json` as `{ "changed": [ { "path", "before", "after" } ] }`. Status `EDITED_APPROVED`. Still no journal post.

**Reject.** Status `REJECTED`. Optional `reason` max 500 characters goes in the audit payload.

**Expire.** No cron. The status value exists for Phase 10.

A foreign id is 404, not 403.

Section 8 edges are not implemented. Later phases enqueue them through this service.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

Cookie session plus CSRF on mutations, as in Sub-Phase 1.3. Bean Validation on the bodies. No Zod.

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/api/finance/hitl?status=PENDING` | `{ "actions": [] }` | 400 bad status, 401 |
| GET | `/api/finance/hitl/{id}` | action plus `audit` | 404 |
| POST | `/api/finance/hitl` | `{ "id", "status": "PENDING" }` | 400 |
| POST | `/api/finance/hitl/{id}/approve` | `{ "id", "status": "APPROVED" }` | 409 `{ "error": "Action is not pending" }` |
| POST | `/api/finance/hitl/{id}/edit` | `{ "id", "status": "EDITED_APPROVED", "diff": {} }` | 400, 409 |
| POST | `/api/finance/hitl/{id}/reject` | `{ "id", "status": "REJECTED" }` | 409 |
| GET | `/api/finance/ai/models` | six rows, read only | 401 |

Checkpoints: `DOCUMENT_INGESTION`, `CHAT_WRITE`, `EXPENSE_RULE`, `TRADE_EXECUTION`, `AI_CALIBRATION`, `RULES_FRESHNESS`, `PLAN_MUTATION`, `BUILD_EXECUTION`.

`proposal` max 32kb or 400 `{ "error": "Proposal is too large" }`. Ids match `^hitl_[A-Za-z0-9._-]{1,40}$` and the existing id pattern used by other controllers (`^[A-Za-z0-9._-]{1,100}$`).

No SSRF on these routes.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

This sub-phase is the gate.

| Checkpoint | Phase 1 behavior |
|---|---|
| All eight values | Can be proposed and decided |
| Apply handler | None. Status and audit only |
| Tier 2 | Cannot be inserted as `APPROVED` |
| Tier 0 | Rejected at propose |
| Tier 1 | Nothing auto-applies |

Audit payload includes `citedCalcIds` and `citedRecordIds`. Empty arrays render as "No calculation cited".

The page includes a small form that POSTs a real `BUILD_EXECUTION` proposal `{ "note": "<text>" }`. That is a human test of the inbox, not a ledger post. Do not seed a sample row in `ApprovalsPage.tsx`. Do not add one in `DemoSampleDataSeeder` either. Empty is the default.

`AiController` is not called from this page.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

Route: `/app/approvals` via the `App.tsx` tab switch.

- Title "Approvals". Subtitle "Nothing is applied to your accounts until you approve it."
- Chips: Pending, Approved, Rejected. Default Pending.
- Detail shows proposal JSON in a `<pre>`, cited ids or "No calculation cited", and Approve, Reject, and Edit and approve.
- Edit is a textarea of pretty JSON. Invalid JSON shows "That edit is not valid JSON" and does not call the API.
- Loader: one `PageStates` skeleton. Decision buttons disable while the request is in flight.
- Empty: title "No approvals", description "Proposals from imports and the assistant will wait here."
- Error: `PageStates` banner with the server `error` string and retry.
- Dark and light: `border-slate-200` and `dark:border-slate-700`, matching `AuditLogPage.tsx`.
- No em dash.
- Before display, replace object keys matching `/password|secret|token|plaintext/i` with `"redacted"`.
- Sidebar label "Approvals" in Workspace. Icon `ClipboardCheck` from `lucide-react`.
- GET does not send CSRF. Decisions do.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`HitlGateTest`:

- Tier 0 propose fails validation.
- Approve on a non-pending action is the 409 error.
- Diff of `{ "a": "1" }` to `{ "a": "2" }` is one path `a`.
- Approve does not call `JournalService` (pass a test double that lives in `src/test`).

Proposal `{ "amount": "1.2.3" }` is rejected. `{ "amount": "10.5000" }` is accepted and still does not post.

### Property

30 random flat JSON objects. One key change shows that path once.

### PostgreSQL

When `FT_PG_TEST=true`, propose and approve, then `UPDATE finance_app.hitl_audit_log` leaves the row unchanged, and `journal_lines` gains zero rows.

### HTTP fixtures

None. A unit test asserts the seed SQL file contains each of the six role names.

### Playwright

`e2e/approvals.spec.ts`:

1. Log in with `e2e/helpers/demo-session.ts` against Spring.
2. Open `/app/approvals`.
3. Expect "No approvals".
4. Submit the note form. Expect the title.
5. Approve it. Pending list drops it.
6. Open Approved. Expect the title.
7. Open transactions. The note must not appear as a new merchant.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd backend && mvn -B test -Dtest=HitlGateTest,SecretVaultTest,JournalBalanceTest
npm run lint -w packages/frontend
npx playwright test e2e/approvals.spec.ts --project=chromium
```

Checklist:

- [ ] Six registry rows match the blueprint.
- [ ] `AiController` model string is unchanged.
- [ ] Audit rules make updates a no-op.
- [ ] Tier 2 approve writes no `journal_lines`.
- [ ] Inbox has loading, empty, and error states in both themes.
- [ ] CSRF header is sent on approve.
- [ ] No em dash in `ApprovalsPage.tsx`.
- [ ] `document_chunks` has no rows and no HNSW index.
- [ ] The page calls `VITE_API_URL`, not a deleted middleware.
- [ ] `server/` is still absent.

Stop. Wait for approval before Sub-Phase 1.7.
