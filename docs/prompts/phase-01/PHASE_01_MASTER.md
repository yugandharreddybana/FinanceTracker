# Phase 1 Master Prompt

**Repository:** FinanceTracker
**Audit:** `docs/audit/EXISTING_APP_AUDIT.md` (section 12 is the middleware map)
**Blueprint:** `docs/MASTER_BUILD_PLAN.md`
**Execute:** one sub-phase at a time, in order. Stop after each sign-off.

You are implementing the kernel and removing the Express middleware. The running system after Phase 1 is React, Spring Boot, and Supabase PostgreSQL. Do not start Phase 2. Do not change the NVIDIA model string `meta/llama-3.3-70b-instruct`. Do not add Next.js. Do not create module tables reserved for Phases 2–11.

## Order

| Step | File | Done when |
|---|---|---|
| 1 | `docs/prompts/phase-01/subphase-1.1.md` | Money columns match the precision rules. JSON money is a string. React uses `decimal.js` |
| 2 | `docs/prompts/phase-01/subphase-1.2.md` | Journal posts are balanced inside Spring. No new Express route |
| 3 | `docs/prompts/phase-01/subphase-1.3.md` | The Vite app on port 5174 logs in against Spring. CORS, HttpOnly cookies, and CSRF work. Flyway uses `DB_DIRECT_URL` |
| 4 | `docs/prompts/phase-01/subphase-1.4.md` | AI SSE, Stripe, quotes, mail, seeds, and MCP run in Spring. Frontend services use `VITE_API_URL` |
| 5 | `docs/prompts/phase-01/subphase-1.5.md` | `server/` is gone. `npm run docs:pdf` still runs |
| 6 | `docs/prompts/phase-01/subphase-1.6.md` | `/app/approvals` talks to Spring. Tier 2 approve does not post a journal |
| 7 | `docs/prompts/phase-01/subphase-1.7.md` | PostgreSQL 16 tests cover the trigger and the audit rule |

Sub-Phases 1.1 and 1.2 may leave `server/` in place so the current deploy keeps proxying. Sub-Phase 1.3 switches auth and finance. Sub-Phase 1.4 switches the rest. Sub-Phase 1.5 deletes the directory only after those calls succeed against Spring.

## Global constraints

- After Sub-Phase 1.3 the browser calls Spring at `VITE_API_URL` with `credentials: 'include'`. There is no Vite dev proxy.
- Production cookies are `SameSite=None; Secure`. Localhost cookies are `SameSite=Lax`.
- CSRF is a double-submit cookie enforced in Spring. Stripe webhooks are excluded.
- Spring `DDL_AUTO` stays `validate` outside the H2 dev profile. Schema changes are Flyway files.
- Money math in Java uses `BigDecimal` and `RoundingMode.HALF_EVEN`. Money math in React uses `decimal.js`. JSON money is a string.
- Do not drop columns. Do not delete user rows to make a migration pass.
- Production code gets no new mocks, no TODOs, and no sample arrays on request paths. The existing `NSE_MOCK` may be ported in 1.4 and is removed in Phase 5.
- UI copy has no em dash. Dark and light themes both have to work. Use `packages/frontend/src/components/PageStates.tsx` for loading, empty, and error.
- Errors return `{ "error": string }`.
- `scripts/build-plan-pdf.ts` is a docs tool. Do not move it into `server/` and do not make it import Express.

## HITL

Checkpoint `BUILD_EXECUTION` applies between sub-phases. After you finish a sub-phase, report the sign-off checklist and wait.
