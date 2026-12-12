import { db } from "../lib/prisma.js";
import { HttpError } from "../lib/http.js";

export type PlanTier = "FREE" | "PRO" | "ENTERPRISE";
export type PlanFeature = "AI" | "LOANS" | "RECURRING" | "INVESTMENTS" | "INCOME" | "FAMILY" | "ANALYTICS";
export type Limitable =
  | "BANK_ACCOUNT"
  | "BUDGET"
  | "SAVINGS_GOAL"
  | "LOAN"
  | "RECURRING_PAYMENT"
  | "INVESTMENT"
  | "INCOME_SOURCE"
  | "FAMILY_MEMBER";

export function normalizeTier(value: string | null | undefined): PlanTier {
  if (value === "PRO" || value === "ENTERPRISE") return value;
  return "FREE";
}

export function featureAllowed(tier: PlanTier, feature: PlanFeature): boolean {
  if (tier === "ENTERPRISE" || tier === "PRO") return true;
  return feature === "AI";
}

export function resourceLimit(tier: PlanTier, resource: Limitable): number | null {
  if (tier === "ENTERPRISE") return null;
  switch (resource) {
    case "BANK_ACCOUNT":
    case "BUDGET":
    case "SAVINGS_GOAL":
      return tier === "FREE" ? 3 : 10;
    case "LOAN":
    case "RECURRING_PAYMENT":
    case "INVESTMENT":
    case "INCOME_SOURCE":
      return tier === "FREE" ? 0 : 10;
    case "FAMILY_MEMBER":
      return tier === "FREE" ? 0 : 3;
    default: {
      const _exhaustive: never = resource;
      return _exhaustive;
    }
  }
}

export function aiMonthlyLimit(tier: PlanTier): number | null {
  switch (tier) {
    case "FREE":
      return 5;
    case "PRO":
      return 100;
    case "ENTERPRISE":
      return null;
    default: {
      const _exhaustive: never = tier;
      return _exhaustive;
    }
  }
}

const FEATURE_FOR: Partial<Record<Limitable, PlanFeature>> = {
  LOAN: "LOANS",
  RECURRING_PAYMENT: "RECURRING",
  INVESTMENT: "INVESTMENTS",
  INCOME_SOURCE: "INCOME",
  FAMILY_MEMBER: "FAMILY",
};

export async function tierOf(userId: string): Promise<PlanTier> {
  const user = await db().appUser.findUnique({ where: { id: userId }, select: { planTier: true } });
  return normalizeTier(user?.planTier);
}

export async function assertFeature(userId: string, feature: PlanFeature): Promise<void> {
  const tier = await tierOf(userId);
  if (!featureAllowed(tier, feature)) {
    throw new HttpError(403, "Upgrade required for this feature");
  }
}

async function countResource(userId: string, resource: Limitable): Promise<number> {
  const where = { userId, deleted: false };
  switch (resource) {
    case "BANK_ACCOUNT":
      return db().bankAccount.count({ where });
    case "BUDGET":
      return db().budget.count({ where });
    case "SAVINGS_GOAL":
      return db().savingsGoal.count({ where });
    case "LOAN":
      return db().loan.count({ where });
    case "RECURRING_PAYMENT":
      return db().recurringPayment.count({ where });
    case "INVESTMENT":
      return db().investment.count({ where });
    case "INCOME_SOURCE":
      return db().incomeSource.count({ where });
    case "FAMILY_MEMBER":
      return 0;
    default: {
      const _exhaustive: never = resource;
      return _exhaustive;
    }
  }
}

export async function assertCanCreate(userId: string, resource: Limitable): Promise<void> {
  const feature = FEATURE_FOR[resource];
  if (feature) await assertFeature(userId, feature);
  const tier = await tierOf(userId);
  const limit = resourceLimit(tier, resource);
  if (limit == null) return;
  if (limit <= 0) throw new HttpError(403, "Upgrade required for this feature");
  const count = await countResource(userId, resource);
  if (count >= limit) throw new HttpError(403, "Plan limit reached for this resource");
}
