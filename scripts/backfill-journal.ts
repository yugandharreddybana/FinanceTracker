import { db, disconnectDb } from "../server/lib/prisma.js";
import { backfillJournalEntries } from "../server/services/ledger.js";

function usage(): never {
  console.error(
    [
      "Usage: npm run db:backfill-journal -- --confirm [--email=user@example.com | --user=<id>]",
      "",
      "Runs the Phase 1.2 journal backfill for one user or every non-deleted user.",
      "Writes a migration_reports row per user and refuses to run without --confirm.",
    ].join("\n"),
  );
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--confirm")) {
    console.error("Refusing to run without --confirm.");
    usage();
  }

  const emailArg = args.find((arg) => arg.startsWith("--email="))?.slice("--email=".length);
  const userArg = args.find((arg) => arg.startsWith("--user="))?.slice("--user=".length);

  if (emailArg && userArg) {
    console.error("Choose either --email or --user, not both.");
    usage();
  }

  let userIds: string[];
  if (userArg) {
    userIds = [userArg];
  } else if (emailArg) {
    const user = await db().appUser.findFirst({ where: { email: emailArg } });
    if (!user) {
      console.error(`No user with email ${emailArg}`);
      process.exit(1);
    }
    userIds = [user.id];
  } else {
    const users = await db().appUser.findMany({
      where: { deleted: false },
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true },
    });
    userIds = users.map((user) => user.id);
  }

  if (userIds.length === 0) {
    console.error("No users selected.");
    process.exit(1);
  }

  let failures = 0;
  for (const userId of userIds) {
    const result = await backfillJournalEntries(userId);
    console.log(
      `[backfill] user=${userId} processed=${result.processed} created=${result.created} ` +
      `skipped=${result.skipped} failed=${result.failed} verified=${result.verified} report=${result.reportId}`,
    );
    if (!result.verified) {
      failures += 1;
      console.error(`[backfill] verification failed for user ${userId}: ${JSON.stringify(result.issues)}`);
    }
  }

  if (failures > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDb();
  });
