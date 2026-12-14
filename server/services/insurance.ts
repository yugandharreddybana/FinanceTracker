import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";
import { vaultSeal } from "./vault.js";

export type PolicyKind = "PERSONAL" | "EMPLOYER_GROUP" | "EMPLOYER_VOLUNTARY_TOPUP" | "FAMILY_FLOATER" | "MOTOR";

export function computePolicyPremium(
  kind: PolicyKind,
  payer: "SELF" | "EMPLOYER",
  baseAmount: string,
): {
  baseAmount: string;
  gstRate: string;
  gstAmount: string;
  totalAmount: string;
  eligible80D: boolean;
} {
  const base = new Decimal(baseAmount);
  if (!base.isFinite() || base.lte(0)) throw new HttpError(400, "Premium baseAmount must be positive");
  const isIndividualHealthOrLife = kind === "PERSONAL" || kind === "FAMILY_FLOATER";
  const gstRate = isIndividualHealthOrLife ? new Decimal("0") : new Decimal("0.18");
  const gstAmount = base.mul(gstRate).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
  const totalAmount = base.add(gstAmount);
  return {
    baseAmount: money(base, 4),
    gstRate: money(gstRate, 4),
    gstAmount: money(gstAmount, 4),
    totalAmount: money(totalAmount, 4),
    eligible80D: payer === "SELF",
  };
}

export function evaluateGraceAndNcb(
  graceUntil: Date | null,
  claimInYear: boolean,
  currentNcbPct: string,
  now: Date = new Date(),
): { coverActive: boolean; graceWarning: boolean; nextNcbPct: string } {
  const inGrace = graceUntil !== null && now <= graceUntil;
  const nextNcbPct = claimInYear ? "0.0000" : money(currentNcbPct, 4);
  return {
    coverActive: graceUntil === null || inGrace,
    graceWarning: inGrace,
    nextNcbPct,
  };
}

export async function createPolicy(
  userId: string,
  input: {
    kind: PolicyKind;
    insurer: string;
    policyNumber?: string;
    sumInsured: string;
    ncbPct?: string;
  },
) {
  let vaultId: string | null = null;
  if (input.policyNumber) {
    const sealed = await vaultSeal(userId, "INSURANCE_POLICY_NUMBER", input.policyNumber);
    vaultId = sealed.id;
  }
  return db().policy.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      kind: input.kind,
      insurer: input.insurer,
      policyNumberVaultId: vaultId,
      sumInsured: money(input.sumInsured, 4),
      ncbPct: money(input.ncbPct ?? "0", 4),
      status: "ACTIVE",
    },
  });
}

export async function listPolicies(userId: string) {
  return db().policy.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
}

export async function recordPolicyPremium(
  userId: string,
  policyId: string,
  input: { payer: "SELF" | "EMPLOYER"; baseAmount: string; paidAt: string },
) {
  const policy = await db().policy.findFirst({ where: { id: policyId, userId } });
  if (!policy) throw new HttpError(404, "Policy not found");
  const calc = computePolicyPremium(policy.kind as PolicyKind, input.payer, input.baseAmount);
  return db().policyPremium.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      policyId,
      payer: input.payer,
      ...calc,
      paidAt: new Date(input.paidAt),
    },
  });
}

export async function simulateEmployerExit(userId: string, policyId: string) {
  const policy = await db().policy.findFirst({ where: { id: policyId, userId } });
  if (!policy) throw new HttpError(404, "Policy not found");
  const approvalId = crypto.randomUUID();
  await db().$transaction([
    db().policy.update({
      where: { id: policyId },
      data: { status: "EXIT_GAP_ALERT" },
    }),
    db().hitlActionQueue.create({
      data: {
        id: approvalId,
        userId,
        checkpoint: "INSURANCE_EMPLOYER_EXIT",
        riskTier: 2,
        status: "PROPOSED",
        title: `Employer exit coverage gap: ${policy.insurer}`,
        diffJson: {},
        proposalJson: { policyId, kind: policy.kind, sumInsured: policy.sumInsured.toString() },
      },
    }),
  ]);
  return { policyId, status: "EXIT_GAP_ALERT", approvalId };
}

export async function addNominee(
  userId: string,
  input: { assetType: string; assetId: string; nomineeName: string; relationship: string; sharePct: string },
) {
  return db().nominee.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      assetType: input.assetType.toUpperCase(),
      assetId: input.assetId,
      nomineeName: input.nomineeName,
      relationship: input.relationship,
      sharePct: money(input.sharePct, 4),
    },
  });
}

export async function auditNominees(userId: string) {
  const [policies, nominees] = await Promise.all([
    db().policy.findMany({ where: { userId } }),
    db().nominee.findMany({ where: { userId } }),
  ]);
  const nominatedPolicyIds = new Set(nominees.filter((n) => n.assetType === "POLICY").map((n) => n.assetId));
  const missingPolicies = policies.filter((p) => !nominatedPolicyIds.has(p.id)).map((p) => p.id);
  return { totalPolicies: policies.length, totalNominees: nominees.length, missingPolicyNominees: missingPolicies };
}
