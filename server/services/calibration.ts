import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { db } from "../lib/prisma.js";

export function computeFinancialHealthScore(input: {
  savingsRatePct: string;
  debtToIncomePct: string;
  emergencyMonths: string;
}): { score: number; band: "EXCELLENT" | "GOOD" | "FAIR" | "AT_RISK" } {
  const sr = new Decimal(input.savingsRatePct);
  const dti = new Decimal(input.debtToIncomePct);
  const em = new Decimal(input.emergencyMonths);

  let score = 50;
  if (sr.gte(20)) score += 20;
  else if (sr.gte(10)) score += 10;

  if (dti.lte(20)) score += 15;
  else if (dti.gt(45)) score -= 15;

  if (em.gte(6)) score += 15;
  else if (em.gte(3)) score += 8;

  score = Math.max(0, Math.min(100, score));
  const band = score >= 80 ? "EXCELLENT" : score >= 60 ? "GOOD" : score >= 40 ? "FAIR" : "AT_RISK";
  return { score, band };
}

export function checkRulesFreshness(
  lastVerifiedAt: Date,
  now: Date = new Date(),
  maxAgeDays: number = 30,
): { fresh: boolean; ageDays: number } {
  const ageDays = Math.floor((now.getTime() - lastVerifiedAt.getTime()) / (1000 * 60 * 60 * 24));
  return { fresh: ageDays <= maxAgeDays, ageDays };
}

export async function flagStaleRulesHitl(userId: string, ruleDomain: string, lastVerifiedAt: Date) {
  const status = checkRulesFreshness(lastVerifiedAt);
  if (status.fresh) return { fresh: true, ageDays: status.ageDays };

  const approvalId = crypto.randomUUID();
  await db().hitlActionQueue.create({
    data: {
      id: approvalId,
      userId,
      checkpoint: "RULES_FRESHNESS",
      riskTier: 2,
      status: "PROPOSED",
      title: `Refresh ${ruleDomain} rules (${status.ageDays}d old)`,
      diffJson: {},
      proposalJson: { ruleDomain, ageDays: status.ageDays, lastVerifiedAt: lastVerifiedAt.toISOString() },
    },
  });
  return { fresh: false, ageDays: status.ageDays, approvalId };
}
