import { db } from "../lib/prisma.js";
import { HttpError } from "../lib/http.js";
import { aiMonthlyLimit, featureAllowed, normalizeTier, resourceLimit, tierOf, type PlanTier } from "./plans.js";

function yearMonth(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function nextMonth(): string {
  const date = new Date();
  date.setUTCMonth(date.getUTCMonth() + 1, 1);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString();
}

export async function subscriptionSummary(userId: string) {
  const user = await db().appUser.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(404, "User not found");
  const tier = normalizeTier(user.planTier);
  const usage = await db().aiUsageMonthly.findUnique({ where: { userId_yearMonth: { userId, yearMonth: yearMonth() } } });
  const limit = aiMonthlyLimit(tier);
  const used = usage?.usageCount || 0;
  return {
    tier,
    status: user.subscriptionStatus,
    billingCurrency: user.billingCurrency,
    currentPeriodEnd: user.currentPeriodEnd?.toISOString() || null,
    stripeCustomerId: user.stripeCustomerId,
    limits: {
      bankAccounts: resourceLimit(tier, "BANK_ACCOUNT"),
      budgets: resourceLimit(tier, "BUDGET"),
      savingsGoals: resourceLimit(tier, "SAVINGS_GOAL"),
      loans: resourceLimit(tier, "LOAN"),
    },
    features: {
      loans: featureAllowed(tier, "LOANS"),
      recurring: featureAllowed(tier, "RECURRING"),
      investments: featureAllowed(tier, "INVESTMENTS"),
      income: featureAllowed(tier, "INCOME"),
      family: featureAllowed(tier, "FAMILY"),
      analytics: featureAllowed(tier, "ANALYTICS"),
    },
    ai: {
      used,
      limit,
      remaining: limit == null ? null : Math.max(0, limit - used),
      resetsAt: nextMonth(),
    },
  };
}

export async function consumeAiCredit(userId: string): Promise<void> {
  const tier = await tierOf(userId);
  const limit = aiMonthlyLimit(tier);
  if (limit == null) return;
  const key = { userId, yearMonth: yearMonth() };
  await db().aiUsageMonthly.upsert({
    where: { userId_yearMonth: key },
    create: { ...key, usageCount: 0 },
    update: {},
  });
  const updated = await db().aiUsageMonthly.updateMany({
    where: { ...key, usageCount: { lt: limit } },
    data: { usageCount: { increment: 1 }, updatedAt: new Date() },
  });
  if (updated.count !== 1) throw new HttpError(429, "AI quota exceeded");
}

export async function syncSubscription(input: {
  userId: string;
  planTier: PlanTier;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
  billingCurrency?: string | null;
}): Promise<void> {
  const user = await db().appUser.findUnique({ where: { id: input.userId } });
  if (!user) throw new HttpError(404, "User not found");
  await db().appUser.update({
    where: { id: input.userId },
    data: {
      planTier: input.planTier,
      stripeCustomerId: input.stripeCustomerId ?? undefined,
      stripeSubscriptionId: input.stripeSubscriptionId ?? undefined,
      subscriptionStatus: input.subscriptionStatus ?? undefined,
      currentPeriodEnd: input.currentPeriodEnd ? new Date(input.currentPeriodEnd) : undefined,
      billingCurrency: input.billingCurrency ?? undefined,
    },
  });
}
