# Phase 2 Master Prompt

Implement Module A (Core Ledger, Statement Import, Payslips, Splits, Transfers, and Snapshots) as described in [the master build plan](../../MASTER_BUILD_PLAN.md). Start only after the Phase 1.7 gate is verified. Work on one sub-phase at a time from the repository root. Compare each sub-phase's acceptance criteria with the current branch and disposable PostgreSQL before making changes. Reuse existing implementations and report what was present, changed, and verified.

| Order | Prompt | Gate |
|---|---|---|
| 2.1 | [Statement and CSV import](subphase-2.1.md) | SHA-256 checksum deduplication, reconciliation, HITL on mismatch |
| 2.2 | [Payslip gross-to-net](subphase-2.2.md) | Gross-to-net breakdown, deduction lines, net bank asset posting |
| 2.3 | [Splits and reimbursements](subphase-2.3.md) | Full expense + receivable booking, settlement, net payer share |
| 2.4 | [Transfers and ATM](subphase-2.4.md) | Asset-to-asset transfers, ATM-to-cash, separate fee expense lines |
| 2.5 | [Backdated edits and snapshot writer](subphase-2.5.md) | Reversal + re-posting, `NetWorthSnapshot` versioning and read path |

## Shared Phase 2 Rules

- Use React/Vite in `src/`, Express in `server/`, shared TypeScript in `shared/`, and Prisma PostgreSQL models and additive migrations under `prisma/`.
- All money values use `shared/money.ts` (`Decimal` at scale 4) and serialize as scale-4 decimal strings. Never use JS `number` for money arithmetic.
- Every ledger mutation must go through `server/services/ledger.ts` in a single Prisma transaction, enforcing balanced debits and credits (`SUM(debit) === SUM(credit)`) and `JournalEntry` + `JournalLine` invariants.
- Any mismatch, ambiguous reconciliation, or unverified import discrepancy routes to the HITL queue (`ApprovalAction` / `ApprovalsPage`) rather than silently posting.
- Keep application errors in `{ "error": string }`, preserve both themes, and use `src/components/PageStates.tsx` for loading, empty, and error states.
- Keep `meta/llama-3.3-70b-instruct` for any AI-assisted parsing, with deterministic validation and `calculation_runs` / `ledger` owning all math.
- At each gate, run `npm run lint`, `npm test`, `npm run build`, and the sub-phase's dedicated server and Playwright E2E tests. Stop for `BUILD_EXECUTION` review before moving to the next sub-phase.
