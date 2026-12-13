# Phase 1 Master Prompt

Implement the finance kernel and verify the consolidated runtime described in [the master build plan](../../MASTER_BUILD_PLAN.md). Work on one sub-phase at a time from the repository root. Compare its acceptance criteria with the current branch and disposable PostgreSQL before making changes. Reuse existing implementations and report what was present, changed, and verified. Preserve in-progress workspace changes.

| Order | Prompt | Gate |
|---|---|---|
| 1.1 | [Decimal precision and transport](subphase-1.1.md) | Exact decimal round trips and migration safety |
| 1.2 | [Balanced journal and backfill](subphase-1.2.md) | Atomic posting, reversals, and repeatable backfill |
| 1.3 | [Auth, sessions, CSRF, and vault](subphase-1.3.md) | Cookie and session lifecycle verified in the actual topology |
| 1.4 | [Provider integration parity](subphase-1.4.md) | AI stream, billing, quotes, mail, demo seed, MCP, and Smart Add verified |
| 1.5 | [Consolidated runtime verification](subphase-1.5.md) | SPA and Express routes work through configured entry points |
| 1.6 | [HITL and approvals inbox](subphase-1.6.md) | Decisions are atomic, auditable, and side-effect-free |
| 1.7 | [PostgreSQL CI](subphase-1.7.md) | The real database enforces the critical invariants in CI |

## Applying the original requirements

Use the original business rules and acceptance criteria in each sub-phase as the target. Where the consolidated app already satisfies a criterion, verify it and reuse the code. Where the app differs, close the gap in the existing TypeScript path. Keep deployed contracts compatible during rollout and distinguish a code inspection from a passing test.

Phase 1.5 verifies the consolidated runtime and replaces the original backend-removal steps. The other sub-phases keep their business responsibilities and order. No Phase 2 feature or module starts during these gates.

Use React/Vite in `src/`, Express in `server/`, shared TypeScript in `shared/`, and Prisma PostgreSQL models and migrations under `prisma/`. Use `appServer.ts` for local/standalone runtime and `api/[...path].ts` for the Vercel adapter. Use the existing `/api` prefixes and frontend credentialed client. Same-origin is the default.

Money responses and new client submissions use decimal strings. Phase 1.1 specifies the legacy numeric-token compatibility requirement. Reuse `shared/money.ts`, `server/lib/moneyInput.ts`, and `src/lib/money.ts`. Use Zod at HTTP boundaries and Prisma transactions for atomic writes. Add forward migrations for schema deltas and retain PostgreSQL-specific constraints as migration SQL. Validate migrations on disposable databases, with representative preexisting rows where relevant.

Keep application errors in `{ "error": string }`, preserve both themes, and use `src/components/PageStates.tsx` for loading, empty and error patterns. Keep new UI copy free of em dashes. Preserve user rows and columns through Phase 1 migrations. Keep fixtures and sample data out of production request paths. Keep the PDF builder independent of Express.

Keep `meta/llama-3.3-70b-instruct` through Phase 1. Later product modules, new AI routing, and framework changes stay in their scheduled phases. At each gate, report commands and results, outstanding blockers, and database evidence where applicable. Stop for the existing `BUILD_EXECUTION` review before moving to the next sub-phase.
