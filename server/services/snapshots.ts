import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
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

function asMoneyString(value: unknown): string {
  if (value === null || value === undefined) return "0";
  if (typeof value === "string") return value;
  if (typeof value.toString === "function") return value.toString();
  return String(value);
}

export async function listCurrentSnapshots(userId: string) {
  const rows = await db().netWorthSnapshot.findMany({
    where: { userId, supersededById: null },
    orderBy: { snapshotDate: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    snapshotDate: row.snapshotDate,
    assetsTotal: money(asMoneyString(row.assetsTotal), 4),
    liabilitiesTotal: money(asMoneyString(row.liabilitiesTotal), 4),
    totalNetWorth: money(asMoneyString(row.totalNetWorth), 4),
    currency: row.currency,
    calculationRunId: row.calculationRunId,
    version: row.version,
    supersededById: row.supersededById,
    createdAt: row.createdAt,
  }));
}

function signedAssetImpact(amount: string | null, type: string | null): Decimal {
  const value = new Decimal(amount || "0").abs();
  const kind = (type || "").toLowerCase();
  if (kind === "income") return value;
  if (kind === "expense") return value.neg();
  return new Decimal(0);
}

/**
 * Backdated edits shift the asset total for every snapshot that included the
 * old transaction and every snapshot that now includes the replacement. The
 * prior row is kept and only marked as superseded so history is not lost.
 */
export async function supersedeSnapshotsForBackdatedEdit(
  tx: Prisma.TransactionClient,
  userId: string,
  input: {
    oldDate: Date;
    newDate: Date;
    oldAmount: string | null;
    oldType: string | null;
    newAmount: string | null;
    newType: string | null;
  },
): Promise<number> {
  const oldDate = input.oldDate.getTime();
  const newDate = input.newDate.getTime();
  if (oldDate === newDate) return 0;
  const fromDate = new Date(Math.min(oldDate, newDate));
  const oldImpact = signedAssetImpact(input.oldAmount, input.oldType);
  const newImpact = signedAssetImpact(input.newAmount, input.newType);

  const rows = await tx.netWorthSnapshot.findMany({
    where: { userId, supersededById: null, snapshotDate: { gte: fromDate } },
    orderBy: { snapshotDate: "asc" },
  });

  let superseded = 0;
  for (const row of rows) {
    const when = row.snapshotDate.getTime();
    let assets = new Decimal(row.assetsTotal.toString());
    if (when >= oldDate) assets = assets.sub(oldImpact);
    if (when >= newDate) assets = assets.add(newImpact);
    const liabilities = new Decimal(row.liabilitiesTotal.toString());
    const replacementId = crypto.randomUUID();
    await tx.netWorthSnapshot.create({
      data: {
        id: replacementId,
        userId,
        snapshotDate: row.snapshotDate,
        assetsTotal: money(assets, 4),
        liabilitiesTotal: money(liabilities, 4),
        totalNetWorth: money(assets.sub(liabilities), 4),
        currency: row.currency,
        calculationRunId: row.calculationRunId,
        version: row.version + 1,
        supersededById: null,
      },
    });
    await tx.netWorthSnapshot.update({
      where: { id: row.id },
      data: { supersededById: replacementId },
    });
    superseded += 1;
  }
  return superseded;
}
