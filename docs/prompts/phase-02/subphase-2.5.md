# Sub-Phase 2.5 — Backdated edits and snapshot writer

Read [the Phase 2 master prompt](PHASE_02_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 2.4 gate is verified.

## 1. Objective and scope

Implement backdated transaction edits and the `NetWorthSnapshot` writer (Edge Case 9 & Section 3.6): when a transaction is edited with a backdated `transactionDate`, the original `JournalEntry` is reversed, a new `JournalEntry` is posted at the edited date, and all `NetWorthSnapshot` rows on or after that date are superseded by new versioned rows while preserving historical snapshot rows.

## 2. Repository entry points

Inspect `prisma/schema.prisma` (`NetWorthSnapshot`), `server/services/ledger.ts`, `server/routes/finance.ts`, and `src/components/`.

## 3. Database and migration

Extend `NetWorthSnapshot` with an additive Prisma migration for `assetsTotal` (`Decimal(18,4)`), `liabilitiesTotal` (`Decimal(18,4)`), `calculationRunId` / provenance, `version` (int), and `supersededById` (nullable self-relation) so multiple historical versions for the same `(userId, day, currency)` coexist while the read path resolves a single current (`supersededById IS NULL`) result.

## 4. Deterministic behavior

- Enforce `netWorth === assetsTotal - liabilitiesTotal` at scale 4.
- On backdated edit:
  1. Reverse the original `JournalEntry` in the same transaction.
  2. Post the replacement `JournalEntry` with the edited `transactionDate` and amount.
  3. Recompute and write new `NetWorthSnapshot` rows for affected dates `>= min(oldDate, newDate)`, marking prior rows as superseded (`supersededById = newSnapshot.id`) without deleting them.

## 5. API and validation

- Preserve `PATCH /api/finance/transactions/:id` (authenticated, CSRF-protected) to trigger reversal + re-post + snapshot supersession atomically.
- Add `GET /api/finance/snapshots` (current non-superseded snapshots) and `POST /api/finance/snapshots/recompute` (authenticated).

## 6. HITL and AI

No new AI write authority.

## 7. Frontend behavior

Net worth charts and dashboard read the current (`supersededById IS NULL`) snapshot series and reflect backdated edits immediately after save.

## 8. Required tests

Create `server/test/edge-09-backdated-snapshot.test.ts` and `e2e/edge/edge-09-backdated.spec.ts` verifying:
- Backdated edit reverses original `JournalEntry` and posts new `JournalEntry` at edited date
- Snapshots on or after the edited date are superseded by new rows while old snapshot rows remain in the database
- Read path returns a single current snapshot per `(userId, day, currency)` with `net = assets - liabilities` at scale 4

## 9. Verification and sign-off

Run `npm run db:generate`, `npm run db:migrate`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e -- e2e/edge/edge-09-backdated.spec.ts`. Also run `npm run docs:pdf`.
