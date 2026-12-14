# Bug Hunter scan status

Scope: repository working tree, including existing uncommitted changes. This is an **incomplete behavioral audit**. The deterministic triage found 177 scannable files on the latest pass. A static pattern pass read 176 files before one new source file appeared; it is recorded in `static-pass.json`. These reads do not count as completed Hunter/Skeptic/Referee coverage.

The Bug Hunter state helper could not initialize because the Windows sandbox rejected its required hard-link lock with `EPERM`. Retrying through the approved execution path reached a second `EPERM` on `fsync`, both in OneDrive and the local visualization directory. The initial source baseline also changed while this audit was running. No canonical coverage or Referee verdict should be inferred from the static pass.

## Confirmed and changed

1. **Family joining was ineffective (Medium).** The join flow was removed from the application at the user's request. Family creation and manual member management remain; family access is owner-only.
2. **Registration could report an error after creating an account (Medium).** A mail transport exception propagated after persistence; a non-2xx mail response was ignored. Mail transport failures now return `false`, and registration returns `verificationEmailSent` so the client can show the delivery failure while preserving successful account creation.
3. **Recategorization left stale journal postings (Medium).** `recategoriseTransaction` changed the transaction category and budget but not the journal entry's category account. It now supersedes and reverses the prior entry and posts the new category inside the transaction. Database behavior remains unverified.

## Verification

- `npm run lint`: passed after all edits.
- Mail transport failure test: passed. The full test file had one database-backed failure because PostgreSQL at `localhost:5432` is unavailable.
- Full `npm test`: stopped after repeated database connection failures; database-free unit cases reached during the run passed.
- `git diff --check`: passed at the time of the check.

## Remaining work

- Reinitialize Bug Hunter on a filesystem where hard links work, or use a reviewed replacement for its lock primitive.
- Establish a stable source snapshot, then run all queued Hunter/Skeptic/Referee chunks and write canonical coverage and scan artifacts.
- Run database-backed tests against a migrated PostgreSQL instance, especially family membership and recategorized journal entries.
