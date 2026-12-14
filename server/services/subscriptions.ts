import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export async function migrateRecurringToSubscriptions(userId: string): Promise<number> {
  const recurring = await db().recurringPayment.findMany({
    where: { userId, deleted: false },
  });
  let migrated = 0;
  for (const r of recurring) {
    const existing = await db().subscription.findUnique({ where: { id: r.id } });
    if (existing) continue;
    await db().subscription.create({
      data: {
        id: r.id,
        userId,
        recurringPaymentId: r.id,
        name: r.name,
        merchant: r.name,
        amount: money(r.amount.toString(), 4),
        currency: r.currency || "INR",
        cadence: (r.frequency || "MONTHLY").toUpperCase(),
        nextBillingDate: r.dueDate ?? new Date(),
        status: r.status === "ACTIVE" ? "ACTIVE" : "PAUSED",
      },
    });
    migrated++;
  }
  return migrated;
}

export async function listSubscriptions(userId: string) {
  return db().subscription.findMany({
    where: { userId },
    orderBy: { nextBillingDate: "asc" },
  });
}

export async function createSubscription(
  userId: string,
  input: {
    name: string;
    merchant: string;
    amount: string;
    currency?: string;
    cadence?: string;
    nextBillingDate: string;
  },
) {
  const amt = new Decimal(input.amount);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Subscription amount must be positive");
  return db().subscription.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      name: input.name,
      merchant: input.merchant,
      amount: money(amt, 4),
      currency: (input.currency || "INR").toUpperCase(),
      cadence: (input.cadence || "MONTHLY").toUpperCase(),
      nextBillingDate: new Date(input.nextBillingDate),
      status: "ACTIVE",
    },
  });
}

export async function updateSubscription(
  userId: string,
  id: string,
  input: { status?: string; amount?: string; nextBillingDate?: string },
) {
  const existing = await db().subscription.findFirst({ where: { id, userId } });
  if (!existing) throw new HttpError(404, "Subscription not found");
  return db().subscription.update({
    where: { id },
    data: {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.amount !== undefined ? { amount: money(input.amount, 4) } : {}),
      ...(input.nextBillingDate !== undefined ? { nextBillingDate: new Date(input.nextBillingDate) } : {}),
    },
  });
}

export type TrialAlertState = "EXPIRED" | "T_24H" | "T_72H" | "OK";

export function classifyTrialAlert(trialEndsAt: Date, now: Date = new Date()): TrialAlertState {
  const diffMs = trialEndsAt.getTime() - now.getTime();
  if (diffMs <= 0) return "EXPIRED";
  const hours = diffMs / (1000 * 60 * 60);
  if (hours <= 24) return "T_24H";
  if (hours <= 72) return "T_72H";
  return "OK";
}

export type MandateCategory = "GENERAL" | "INSURANCE" | "MUTUAL_FUND" | "CARD";

export function evaluateMandateThreshold(
  category: MandateCategory,
  maxAmount: string,
): { flag: "OK" | "MANUAL_AFA_REQUIRED"; maxAmount: string } {
  const amt = new Decimal(maxAmount);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Mandate maxAmount must be positive");
  const limit = category === "GENERAL" ? new Decimal("15000.0000") : new Decimal("100000.0000");
  return {
    flag: amt.gt(limit) ? "MANUAL_AFA_REQUIRED" : "OK",
    maxAmount: money(amt, 4),
  };
}

export async function listFreeTrials(userId: string) {
  const rows = await db().freeTrial.findMany({
    where: { userId },
    orderBy: { trialEndsAt: "asc" },
  });
  return rows.map((r) => ({
    ...r,
    alertState: classifyTrialAlert(r.trialEndsAt),
  }));
}

export async function createFreeTrial(
  userId: string,
  input: { serviceName: string; trialEndsAt: string; postTrialAmt: string; currency?: string },
) {
  const trialEndsAt = new Date(input.trialEndsAt);
  return db().freeTrial.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      serviceName: input.serviceName,
      trialEndsAt,
      postTrialAmt: money(input.postTrialAmt, 4),
      currency: (input.currency || "INR").toUpperCase(),
      status: "ACTIVE",
    },
  });
}

export async function listEMandates(userId: string) {
  return db().eMandate.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
}

export async function createEMandate(
  userId: string,
  input: { merchant: string; category: MandateCategory; maxAmount: string; currency?: string },
) {
  const { flag, maxAmount } = evaluateMandateThreshold(input.category, input.maxAmount);
  return db().eMandate.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      merchant: input.merchant,
      category: input.category,
      maxAmount,
      currency: (input.currency || "INR").toUpperCase(),
      flag,
      status: "ACTIVE",
    },
  });
}

export function computeFxChargeBreakdown(
  fxAmount: string,
  fxRate: string,
  markupRate: string = "0.035",
): {
  fxRate: string;
  inrBase: string;
  markupAmount: string;
  gstOnMarkup: string;
  totalInr: string;
} {
  const amt = new Decimal(fxAmount);
  const rate = new Decimal(fxRate);
  const mRate = new Decimal(markupRate);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "fxAmount must be positive");
  if (!rate.isFinite() || rate.lte(0)) throw new HttpError(400, "fxRate must be positive");
  if (!mRate.isFinite() || mRate.lt(0)) throw new HttpError(400, "markupRate cannot be negative");

  const inrBase = amt.mul(rate).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
  const markup = inrBase.mul(mRate).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
  const gst = markup.mul(new Decimal("0.18")).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
  const total = inrBase.add(markup).add(gst);

  return {
    fxRate: rate.toFixed(6),
    inrBase: money(inrBase, 4),
    markupAmount: money(markup, 4),
    gstOnMarkup: money(gst, 4),
    totalInr: money(total, 4),
  };
}

export function prorateMidCycleCancel(
  totalPaid: string,
  remainingDays: number,
  totalDays: number,
): string {
  if (totalDays <= 0) throw new HttpError(400, "totalDays must be positive");
  if (remainingDays < 0 || remainingDays > totalDays) {
    throw new HttpError(400, "remainingDays must be between 0 and totalDays");
  }
  const refund = new Decimal(totalPaid)
    .mul(remainingDays)
    .div(totalDays)
    .toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
  return money(refund, 4);
}

export async function postFxSubscriptionCharge(
  userId: string,
  subscriptionId: string,
  input: {
    accountId: string;
    fxAmount: string;
    fxRate: string;
    markupRate?: string;
    chargeDate: string;
  },
) {
  const sub = await db().subscription.findFirst({ where: { id: subscriptionId, userId } });
  if (!sub) throw new HttpError(404, "Subscription not found");

  const fx = computeFxChargeBreakdown(input.fxAmount, input.fxRate, input.markupRate ?? "0.035");
  const entryId = crypto.randomUUID();
  const chargeId = crypto.randomUUID();

  const lines: Array<{
    id: string;
    entryId: string;
    lineNo: number;
    side: string;
    accountCode: string;
    amount: string;
    currency: string;
  }> = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: "EXPENSE:SUBSCRIPTION",
      amount: fx.inrBase,
      currency: "INR",
    },
  ];
  if (new Decimal(fx.markupAmount).gt(0)) {
    lines.push({
      id: crypto.randomUUID(),
      entryId,
      lineNo: lines.length + 1,
      side: "DEBIT",
      accountCode: "EXPENSE:FOREX_MARKUP",
      amount: fx.markupAmount,
      currency: "INR",
    });
  }
  if (new Decimal(fx.gstOnMarkup).gt(0)) {
    lines.push({
      id: crypto.randomUUID(),
      entryId,
      lineNo: lines.length + 1,
      side: "DEBIT",
      accountCode: "EXPENSE:GST_ON_FOREX",
      amount: fx.gstOnMarkup,
      currency: "INR",
    });
  }
  lines.push({
    id: crypto.randomUUID(),
    entryId,
    lineNo: lines.length + 1,
    side: "CREDIT",
    accountCode: `ASSET:${input.accountId}`,
    amount: fx.totalInr,
    currency: "INR",
  });

  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "FX_SUBSCRIPTION_CHARGE",
        sourceId: chargeId,
        entryDate: new Date(input.chargeDate),
        currency: "INR",
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
    db().subscriptionCharge.create({
      data: {
        id: chargeId,
        userId,
        subscriptionId,
        merchant: sub.merchant,
        amount: fx.inrBase,
        currency: "INR",
        fxRate: fx.fxRate,
        markupAmount: fx.markupAmount,
        gstAmount: fx.gstOnMarkup,
        chargeDate: new Date(input.chargeDate),
        matchStatus: "MATCHED",
        journalEntryId: entryId,
      },
    }),
  ]);

  return { chargeId, journalEntryId: entryId, ...fx };
}

export async function cancelSubscriptionMidCycle(
  userId: string,
  subscriptionId: string,
  input: { totalPaid: string; remainingDays: number; totalDays: number },
) {
  const sub = await db().subscription.findFirst({ where: { id: subscriptionId, userId } });
  if (!sub) throw new HttpError(404, "Subscription not found");
  const proratedRefund = prorateMidCycleCancel(input.totalPaid, input.remainingDays, input.totalDays);
  await db().subscription.update({
    where: { id: subscriptionId },
    data: { status: "CANCELLED" },
  });
  return { subscriptionId, status: "CANCELLED", proratedRefund };
}

export function computeChargeMatchHash(
  merchant: string,
  amount: string,
  currency: string,
  chargeDate: Date,
): string {
  const normMerchant = merchant.trim().toLowerCase().replace(/\s+/g, " ");
  const normAmount = money(amount, 4);
  const normCurrency = currency.trim().toUpperCase();
  const dateBucket = chargeDate.toISOString().slice(0, 7); // YYYY-MM window
  return crypto
    .createHash("sha256")
    .update(`${normMerchant}|${normAmount}|${normCurrency}|${dateBucket}`)
    .digest("hex");
}

export async function matchSubscriptionCharges(userId: string) {
  const unmatched = await db().subscriptionCharge.findMany({
    where: { userId, matchStatus: "UNMATCHED" },
  });
  const txs = await db().transaction.findMany({
    where: { userId },
  });

  const txByHash = new Map<string, string>();
  for (const tx of txs) {
    const h = computeChargeMatchHash(
      tx.merchant || "",
      tx.amount?.toString() ?? "0",
      tx.currency || "INR",
      tx.transactionDate ?? new Date(0),
    );
    if (!txByHash.has(h)) txByHash.set(h, tx.id);
  }

  let matchedCount = 0;
  for (const charge of unmatched) {
    const h = computeChargeMatchHash(
      charge.merchant,
      charge.amount.toString(),
      charge.currency,
      charge.chargeDate,
    );
    const matchedTxId = txByHash.get(h);
    if (matchedTxId) {
      await db().subscriptionCharge.update({
        where: { id: charge.id },
        data: { matchHash: h, matchStatus: "MATCHED", journalEntryId: matchedTxId },
      });
      matchedCount++;
    } else if (!charge.matchHash) {
      await db().subscriptionCharge.update({
        where: { id: charge.id },
        data: { matchHash: h },
      });
    }
  }

  return { checked: unmatched.length, matched: matchedCount, unmatched: unmatched.length - matchedCount };
}

export async function listSubscriptionCharges(userId: string, subscriptionId: string) {
  return db().subscriptionCharge.findMany({
    where: { userId, subscriptionId },
    orderBy: { chargeDate: "desc" },
  });
}

export async function recordSubscriptionCharge(
  userId: string,
  subscriptionId: string,
  input: { merchant?: string; amount: string; currency?: string; chargeDate: string },
) {
  const subscription = await db().subscription.findFirst({ where: { id: subscriptionId, userId } });
  if (!subscription) throw new HttpError(404, "Subscription not found");
  const amount = money(new Decimal(input.amount), 4);
  if (new Decimal(amount).lte(0)) throw new HttpError(400, "amount must be positive");
  const chargeDate = new Date(input.chargeDate);
  if (Number.isNaN(chargeDate.getTime())) throw new HttpError(400, "chargeDate is invalid");
  const merchant = (input.merchant || subscription.merchant).trim();
  if (!merchant) throw new HttpError(400, "merchant is required");
  const currency = (input.currency || subscription.currency || "INR").toUpperCase();
  return db().subscriptionCharge.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      subscriptionId,
      merchant,
      amount,
      currency,
      chargeDate,
      matchHash: computeChargeMatchHash(merchant, amount, currency, chargeDate),
      matchStatus: "UNMATCHED",
    },
  });
}

export async function postUpiAutoReversal(
  userId: string,
  input: { accountId: string; originalEntryId: string; amount: string; transactionDate: string; currency?: string },
) {
  const amt = new Decimal(input.amount);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Reversal amount must be positive");
  const amountStr = money(amt, 4);
  const currency = (input.currency || "INR").toUpperCase();
  const entryId = crypto.randomUUID();
  const lines = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: `ASSET:${input.accountId}`,
      amount: amountStr,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: "EXPENSE:UPI_REVERSAL",
      amount: amountStr,
      currency,
    },
  ];
  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "UPI_AUTO_REVERSAL",
        sourceId: input.originalEntryId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);
  return { journalEntryId: entryId, sourceType: "UPI_AUTO_REVERSAL", amount: amountStr, currency };
}

export async function postUpiMerchantRefund(
  userId: string,
  input: { accountId: string; originalEntryId: string; amount: string; transactionDate: string; currency?: string },
) {
  const amt = new Decimal(input.amount);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Refund amount must be positive");
  const amountStr = money(amt, 4);
  const currency = (input.currency || "INR").toUpperCase();
  const entryId = crypto.randomUUID();
  const lines = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: `ASSET:${input.accountId}`,
      amount: amountStr,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: "EXPENSE:UPI_MERCHANT_REFUND",
      amount: amountStr,
      currency,
    },
  ];
  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "UPI_MERCHANT_REFUND",
        sourceId: input.originalEntryId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);
  return { journalEntryId: entryId, sourceType: "UPI_MERCHANT_REFUND", amount: amountStr, currency };
}
