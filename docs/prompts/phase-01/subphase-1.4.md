# Sub-Phase 1.4 — HITL queue, model registry, and approvals inbox

**Depends on:** Sub-Phases 1.1 through 1.3 signed off.
**Flyway:** `V18__hitl_and_model_registry.sql`, `V19__document_chunks.sql`
**Does not start:** Chatbot rewrite, trade execution, document parsing, applying proposals to the ledger.

## 1. Objective & Exact Scope Boundaries (IN scope vs OUT of scope)

### In scope

- Create `hitl_action_queue`, `hitl_audit_log` (append-only), `ai_model_registry` with the six seed rows, and empty `document_chunks`.
- Spring service `HitlService.propose` and decision endpoints. Tier 2 approve on the Phase 1 test checkpoint records the decision and does not call `JournalService`.
- Express proxies. Zod on the propose and decide bodies.
- Page `/app/approvals` in the existing shell: list, detail, approve, edit-and-approve, reject.
- Sidebar entry.
- Seed registry only. `server/routes/ai.ts` keeps `meta/llama-3.3-70b-instruct`.

### Out of scope

- Auto-applying any financial proposal.
- `GET /api/ai/preflight` (Phase 9.1). The registry is data.
- Inserting document chunks or creating an HNSW index.
- Embedding dimension. Leave `embedding_dimensions` null.
- Changing forecast or tax AI routes.

## 2. Existing Files to Inspect/Modify & New Files to Create (exact verified file paths)

### Inspect

- `backend/src/main/resources/db/migration/V2__audit_idempotency_budget_period.sql` (rule pattern)
- `backend/src/main/java/com/financetracker/model/AuditLog.java`
- `backend/src/main/java/com/financetracker/controller/AuditLogController.java`
- `packages/frontend/src/components/AuditLogPage.tsx` (list page pattern, not a template to copy blindly: build the approvals page to the same shell, with its own states)
- `packages/frontend/src/components/Sidebar.tsx`
- `packages/frontend/src/App.tsx` (tab switch)
- `packages/frontend/src/components/PageStates.tsx`
- `packages/frontend/src/types.ts`
- `server/routes/finance.ts`
- `docs/MASTER_BUILD_PLAN.md` sections 1.5 and 3.4 and 3.5

### Modify

- `Sidebar.tsx` add `{ path: '/app/approvals', label: 'Approvals' }` in the Workspace section.
- `App.tsx` render the new page for tab `approvals`.
- `types.ts` add `HitlAction` and `HitlStatus`.
- `server/routes/finance.ts` proxy the routes in section 5.
- `packages/frontend/src/services/api.ts` or a new `packages/frontend/src/services/hitlService.ts` that uses the same auth and CSRF helpers as `api.ts`. Prefer `hitlService.ts` so `api.ts` does not grow a second domain. It must not call Spring directly.

### Create

- `backend/src/main/resources/db/migration/V18__hitl_and_model_registry.sql`
- `backend/src/main/resources/db/migration/V19__document_chunks.sql`
- `backend/src/main/java/com/financetracker/hitl/HitlAction.java`
- `backend/src/main/java/com/financetracker/hitl/HitlAuditEntry.java`
- `backend/src/main/java/com/financetracker/hitl/AiModelRegistryEntry.java`
- `backend/src/main/java/com/financetracker/hitl/HitlService.java`
- `backend/src/main/java/com/financetracker/hitl/HitlController.java`
- `backend/src/main/java/com/financetracker/hitl/DocumentChunk.java` (entity mapped, no ingest method)
- `packages/frontend/src/components/ApprovalsPage.tsx`
- `packages/frontend/src/services/hitlService.ts`
- `backend/src/test/java/com/financetracker/hitl/HitlGateTest.java`

## 3. Database Schema & Reversible Migration Spec (exact SQL DDL, constraints, indexes, zero-loss migration checks)

V18 is the DDL in blueprint section 3.4 plus:

```sql
INSERT INTO finance_app.ai_model_registry (role, slug, fallback_slug) VALUES
    ('FAST_ROUTER', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'perplexity-ai/perplexity-decider-v1.3'),
    ('DEEP_REASONER', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3-ultra-550b-a55b'),
    ('DOC_PARSER', 'nvidia/nemotron-3.5-parse', NULL),
    ('VISION_ANALYZER', 'nvidia/nemotron-3.5-super-vl-120b-a12b', NULL),
    ('EMBEDDER', 'nvidia/nemotron-3.5-embed-8b', NULL),
    ('RERANKER', 'nvidia/nemotron-3.5-rerank-8b', NULL)
ON CONFLICT (role) DO NOTHING;

CREATE RULE no_update_hitl_audit_log AS ON UPDATE TO finance_app.hitl_audit_log DO INSTEAD NOTHING;
CREATE RULE no_delete_hitl_audit_log AS ON DELETE TO finance_app.hitl_audit_log DO INSTEAD NOTHING;
```

Guard the rules with the same `pg_rules` existence check V2 uses, so a repaired database does not fail on `CREATE RULE`.

V19 is blueprint section 3.5. Confirm `vector` exists first:

```sql
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
        RAISE EXCEPTION 'V19 requires pgvector. Enable the vector extension before migrate.';
    END IF;
END $$;
```

No index on `embedding` in V19.

Rollback: drop the rules, then the tables, only if `hitl_action_queue` is empty or you have exported it. Registry seed can be deleted by role key. Do not drop `vector`.

`diff_json` is required. For a new proposal it is `{ "op": "create", "after": <proposal_json> }`.

## 4. Deterministic Business Logic & `Decimal` Math Formulas (exact formulas, rounding rules, mapped Section 8 edge cases)

No money math. If `proposal_json` contains a field named `amount`, `price`, `quantity`, or `rate`, `HitlService` checks it with the 1.1 decimal patterns before insert. Invalid decimal: 400 `{ "error": "Proposal money field is not a decimal string" }`. The service does not evaluate the amount.

**Propose.** Insert `PENDING`, write `hitl_audit_log` event `PROPOSED`, return the id. Risk tier 2 with checkpoint `BUILD_EXECUTION` is allowed for the test proposal. Other checkpoints may be stored and must not gain an apply handler in this sub-phase. A missing handler means approve changes status only.

**Approve.** Status must be `PENDING`. Set `APPROVED`, `decided_at`, `decided_by` = caller user id. Audit event `APPROVED`. Do not call `JournalService`.

**Edit.** Body is the full replacement object. Server computes `diff_json` as a JSON object `{ "changed": [ { "path", "before", "after" } ] }` by a depth-first walk of scalar leaves. Arrays are compared as JSON text of each index. This walk is Java, not an LLM. Status `EDITED_APPROVED`. Store `edited_json`. Audit event `EDITED_APPROVED` includes the diff. Still no journal post.

**Reject.** Status `REJECTED`. Audit event `REJECTED`. Optional `reason` string max 500, stored in the audit payload, not in a new column.

**Expire.** Not a user button. A proposal older than 14 days stays `PENDING` until a later cron. Do not add the cron. The `EXPIRED` check constraint value exists so Phase 10 can set it.

Tier 0 must not be inserted. `propose` with `riskTier: 0` returns 400 `{ "error": "Tier 0 is not queued" }`.

Owner check: every read and decision filters `user_id`. A foreign id is 404, not 403, so ids are not an oracle.

## 5. API Contracts & Runtime Validation (exact routes, HTTP methods, auth/CSRF/SSRF rules, Zod schemas, error codes)

All under `/api/finance`, auth middleware, CSRF from 1.3 on mutations, proxy only.

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/api/finance/hitl?status=PENDING` | `{ "actions": [ ... ] }` | 400 bad status, 401 |
| GET | `/api/finance/hitl/{id}` | one action plus `audit` array | 404 |
| POST | `/api/finance/hitl` | `{ "id", "status": "PENDING" }` | 400 |
| POST | `/api/finance/hitl/{id}/approve` | `{ "id", "status": "APPROVED" }` | 404, 409 `{ "error": "Action is not pending" }` |
| POST | `/api/finance/hitl/{id}/edit` | `{ "id", "status": "EDITED_APPROVED", "diff": { ... } }` | 400, 409 |
| POST | `/api/finance/hitl/{id}/reject` | `{ "id", "status": "REJECTED" }` | 409 |

Zod on Express before proxy, and Bean Validation on Spring (do both; the proxy must not forward garbage):

```ts
export const hitlProposeSchema = z.object({
  checkpoint: z.enum([
    'DOCUMENT_INGESTION','CHAT_WRITE','EXPENSE_RULE','TRADE_EXECUTION',
    'AI_CALIBRATION','RULES_FRESHNESS','PLAN_MUTATION','BUILD_EXECUTION',
  ]),
  riskTier: z.union([z.literal(1), z.literal(2)]),
  title: z.string().min(1).max(200),
  proposal: z.record(z.string(), z.unknown()),
  citedCalcIds: z.array(z.string().max(80)).max(20).default([]),
  citedRecordIds: z.array(z.string().max(80)).max(20).default([]),
}).strict();
```

`proposal` max serialized size 32kb. Reject with 400 `{ "error": "Proposal is too large" }`.

Edit body: `{ "proposal": record }` strict. Reject body: `{ "reason": string max 500 }` strict, reason optional.

GET query `status` optional, enum including `PENDING`, `APPROVED`, `EDITED_APPROVED`, `REJECTED`, `EXPIRED`.

Ids: `hitl_` + 22 url-safe chars, must match `ID_PATTERN`.

Registry is not a public write API. `GET /api/finance/ai/models` returns the six rows so the approvals page can show "runtime model unchanged" in a footnote. Read-only, auth required. No POST.

SSRF: none.

## 6. HITL Checkpoints & AI Integration Contracts (risk tier, diff payload, approval handler, citations if applicable)

This sub-phase is the gate implementation.

| Checkpoint | Phase 1 behavior |
|---|---|
| All eight enum values | Can be proposed and decided |
| Apply handler | None. Status change and audit row only |
| Tier 2 | Cannot be inserted as `APPROVED` |
| Tier 0 | Rejected at propose |
| Tier 1 | Same as tier 2 in Phase 1: nothing auto-applies. Confidence is ignored |

Audit payload for approve: `{ "status": "APPROVED", "citedCalcIds": [...], "citedRecordIds": [...] }`. If the arrays are empty, the UI shows "No calculation cited" in the detail pane. That is honest, not a guess.

AI routes are not called. A proposal created from the UI is a human test of the inbox (checkpoint `BUILD_EXECUTION`, title the user types, proposal `{ "note": "<text>" }`). The page may include that small form so the inbox is testable without a fake backend fixture in production code. The form is a real POST. It is not a financial posting.

Do not seed a sample proposal in `DemoSampleDataSeeder` unless the existing seeder already creates demo finance rows and you add one PENDING row for the demo user only, with proposal `{ "note": "Demo approval item" }`, cited ids empty. If you add it, it must be clearly demo data in the seeder, not a hardcoded array inside `ApprovalsPage.tsx`. Prefer an empty inbox and the form. Empty is the default. Do not add the seeder row.

## 7. Frontend UI & UX Spec (exact routes/components, Dark & Light theme rules, single loader state, empty/error states, no em dashes)

Route: `/app/approvals` via the existing `App.tsx` tab switch (`approvals`).

`ApprovalsPage.tsx`:

- Title: "Approvals".
- Subtitle: "Nothing is applied to your accounts until you approve it."
- Filter chips: Pending, Approved, Rejected. Pending is the default.
- List: title, checkpoint, tier, created time. Clicking a row opens the detail.
- Detail: proposal JSON pretty-printed in a `<pre>`, cited ids or the sentence "No calculation cited", and buttons Approve, Reject, and Edit and approve.
- Edit: a textarea pre-filled with `JSON.stringify(proposal, null, 2)`. Submit parses JSON. Parse failure shows "That edit is not valid JSON" and does not call the API.
- Loader: one `PageStates` skeleton while the list loads. Buttons show a disabled state while a decision is in flight. Do not mount a second global spinner.
- Empty: `PageStates` empty with title "No approvals" and description "Proposals from imports and the assistant will wait here."
- Error: `PageStates` error banner with the server `error` string and a retry button that refetches.
- Dark and light: use the same `dark:` borders as `AuditLogPage.tsx` (`border-slate-200` / `dark:border-slate-700`). Do not invent a new palette.
- No em dash in any string in this file.
- Do not render ciphertext, passwords, or raw JWTs if they appear inside proposal JSON. Before display, replace object keys matching `/password|secret|token|plaintext/i` with `"redacted"`.

Sidebar label "Approvals" sits in the Workspace group under Audit Log's section, after Audit Log. Pick an icon already imported in `Sidebar.tsx` or add `ClipboardCheck` from `lucide-react` (already a dependency).

`GET` does not send CSRF. Decisions do.

## 8. Mandatory Test Plan (unit/property tests, real-PG integration tests, HTTP fixture files for external APIs, Playwright E2E journeys)

### Unit

`HitlGateTest` with Mockito or plain objects, no H2 requirement for the pure cases:

- `propose` tier 0 throws a validation error.
- `approve` on a non-pending action throws the 409 error type the controller maps.
- `edit` diff for `{ "a": "1" }` to `{ "a": "2" }` is one changed path `a`.
- `approve` does not require a `JournalService` collaborator. Pass a mock journal and assert zero invocations. If you do not want Mockito, pass a recording fake that lives in the test source set only.

Money-field check: proposal `{ "amount": 1 }` (a number, if it survives JSON) or `{ "amount": "1.2.3" }` is rejected. `{ "amount": "10.5000" }` is accepted and still does not post.

### Property

30 random flat JSON objects with string values. Apply a single key change. The diff contains that path once and no other path.

### PostgreSQL

When `FT_PG_TEST=true`, propose and approve, then attempt `UPDATE finance_app.hitl_audit_log` and assert the row is unchanged (rule `DO INSTEAD NOTHING`). Also assert zero new `journal_lines`.

### HTTP fixtures

None. Do not call NVIDIA to verify registry slugs. A SQL or JPA test can read the six roles from the migrated database when PostgreSQL is on. When it is off, a unit test asserts the seed SQL file contains each role string.

### Playwright

`e2e/approvals.spec.ts`:

1. Log in with the demo path the other specs use (`e2e/helpers/demo-session.ts`).
2. Open `/app/approvals`.
3. Expect the empty title or, if a demo row exists, the list.
4. Submit the note form. Expect the new title in the list.
5. Approve it. Expect the pending list to drop it.
6. Reload and open Approved. Expect the title.
7. Confirm the transactions page still loads after the approval (no journal side effect visible as a new merchant).

Dark mode: toggle theme if settings is one click in the existing suite; otherwise run the spec once and rely on CSS class presence `dark:border-slate-700` in the component. A visual screenshot is not required. The journey above is required when the e2e stack can boot. If it cannot, say so and do not fake the DOM.

## 9. Verification Commands & 100% Sign-Off Checklist

```bash
cd backend && mvn -B test -Dtest=HitlGateTest,SecretVaultTest,JournalBalanceTest
cd server && npx tsc --noEmit
npm run lint -w packages/frontend
npx playwright test e2e/approvals.spec.ts --project=chromium
```

Checklist:

- [ ] Six registry rows match the blueprint table.
- [ ] `server/routes/ai.ts` model string unchanged.
- [ ] Audit log rules exist and an update does not change rows.
- [ ] Tier 2 approve writes no `journal_lines`.
- [ ] Inbox has loading, empty, and error states.
- [ ] Dark and light classes are on the new page.
- [ ] CSRF header is sent on approve.
- [ ] No em dash in `ApprovalsPage.tsx`.
- [ ] `document_chunks` has no rows and no HNSW index.
- [ ] No sample proposal array in the React component.

Stop. Wait for approval before Sub-Phase 1.5.
