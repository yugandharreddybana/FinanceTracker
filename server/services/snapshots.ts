import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { db } from "../lib/prisma.js";

export function computeNetWorth(assetsTotal: string, liabilitiesTotal: string): string {
  return money(new Decimal(assetsTotal).sub(new Decimal(liabilitiesTotal)), 4);
}

export async function writeSnapshot(
  userId: string,
  input: {
    snapshotDate: Date;
    assetsTotal: string;
    liabilitiesTotal: string;
    currency?: string;
    calculationRunId?: string;
  },
) {
  const currency = (input.currency || "INR").toUpperCase();
  const assetsTotal = money(input.assetsTotal, 4);
  const liabilitiesTotal = money(input.liabilitiesTotal, 4);
  const totalNetWorth = computeNetWorth(assetsTotal, liabilitiesTotal);
  const newId = crypto.randomUUID();

  const existing = await db().netWorthSnapshot.findFirst({
    where: {
      userId,
      snapshotDate: input.snapshotDate,
      currency,
      supersededById: null,
    },
  });

  const version = (existing?.version ?? 0) + 1;

  await db().$transaction(async (tx) => {
    await tx.netWorthSnapshot.create({
      data: {
        id: newId,
        userId,
        snapshotDate: input.snapshotDate,
        assetsTotal,
        liabilitiesTotal,
        totalNetWorth,
        currency,
        calculationRunId: input.calculationRunId ?? null,
        version,
        supersededById: null,
      },
    });
    if (existing) {
      await tx.netWorthSnapshot.update({
        where: { id: existing.id },
        data: { supersededById: newId },
      });
    }
  });

  return {
    id: newId,
    snapshotDate: input.snapshotDate,
    assetsTotal,
    liabilitiesTotal,
    totalNetWorth,
    currency,
    version,
  };
}

export async function listCurrentSnapshots(userId: string) {
  return db().netWorthSnapshot.findMany({
    where: { userId, supersededById: null },
    orderBy: { snapshotDate: "asc" },
  });
}
