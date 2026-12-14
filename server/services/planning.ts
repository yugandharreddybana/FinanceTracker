import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export function recalculateLoanEmi(
  outstandingPrincipal: string,
  annualRatePct: string,
  remainingMonths: number,
): string {
  if (remainingMonths < 1) throw new HttpError(400, "remainingMonths must be >= 1");
  const p = new Decimal(outstandingPrincipal);
  const r = new Decimal(annualRatePct).div(100).div(12);
  if (r.isZero()) return money(p.div(remainingMonths), 4);
  const onePlusR = new Decimal("1").add(r);
  const pow = onePlusR.pow(remainingMonths);
  const emi = p.mul(r).mul(pow).div(pow.sub(1));
  return money(emi, 4);
}

export function computeFy202627Tax(input: {
  regime: "OLD" | "NEW";
  salaryAndIntradayIncome: string;
  stcgEquity: string;
  ltcgEquity: string;
  section80D: string;
}): {
  regime: "OLD" | "NEW";
  slabTax: string;
  stcgTax: string;
  ltcgTax: string;
  deduction80D: string;
  totalTax: string;
  advanceTaxSchedule: Array<{ dueDate: string; cumulativePct: number; amount: string }>;
} {
  const grossSlab = new Decimal(input.salaryAndIntradayIncome);
  const ded80D = input.regime === "OLD" ? new Decimal(input.section80D) : new Decimal("0");
  const taxableSlab = Decimal.max(grossSlab.sub(ded80D), new Decimal("0"));

  // Simplified deterministic slab tax for FY 2026-27
  const slabTax = taxableSlab.gt("1200000")
    ? taxableSlab.sub("1200000").mul("0.30").add("150000")
    : taxableSlab.gt("700000")
      ? taxableSlab.sub("700000").mul("0.20").add("50000")
      : new Decimal("0");

  const stcgTax = new Decimal(input.stcgEquity).mul("0.20");
  const ltcgTaxable = Decimal.max(new Decimal(input.ltcgEquity).sub("125000.0000"), new Decimal("0"));
  const ltcgTax = ltcgTaxable.mul("0.125");
  const total = slabTax.add(stcgTax).add(ltcgTax);

  return {
    regime: input.regime,
    slabTax: money(slabTax, 4),
    stcgTax: money(stcgTax, 4),
    ltcgTax: money(ltcgTax, 4),
    deduction80D: money(ded80D, 4),
    totalTax: money(total, 4),
    advanceTaxSchedule: [
      { dueDate: "2026-06-15", cumulativePct: 15, amount: money(total.mul("0.15"), 4) },
      { dueDate: "2026-09-15", cumulativePct: 45, amount: money(total.mul("0.45"), 4) },
      { dueDate: "2026-12-15", cumulativePct: 75, amount: money(total.mul("0.75"), 4) },
      { dueDate: "2027-03-15", cumulativePct: 100, amount: money(total, 4) },
    ],
  };
}

export function computeInflationAdjustedGoal(
  currentCost: string,
  inflationPct: string,
  years: number,
  expectedReturnPct: string,
): { futureCorpus: string; requiredMonthlySip: string } {
  const inf = new Decimal("1").add(new Decimal(inflationPct).div(100));
  const futureCorpus = new Decimal(currentCost).mul(inf.pow(years));
  const r = new Decimal(expectedReturnPct).div(100).div(12);
  const n = years * 12;
  const sip = r.isZero()
    ? futureCorpus.div(n)
    : futureCorpus.mul(r).div(new Decimal("1").add(r).pow(n).sub(1));
  return {
    futureCorpus: money(futureCorpus, 4),
    requiredMonthlySip: money(sip, 4),
  };
}

export function computeGoalDrift(targetAmount: string, linkedValue: string): string {
  return money(new Decimal(targetAmount).sub(new Decimal(linkedValue)), 4);
}

export function convertTravelBudget(amount: string, fxRate: string): string {
  return money(new Decimal(amount).mul(new Decimal(fxRate)), 4);
}

export async function recordLoanRateReset(
  userId: string,
  loanId: string,
  newRatePct: string,
  effectiveAt: string,
) {
  return db().loanRateReset.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      loanId,
      newRatePct: new Decimal(newRatePct).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6),
      effectiveAt: new Date(effectiveAt),
    },
  });
}

export async function recordLoanPrepayment(
  userId: string,
  loanId: string,
  amount: string,
  paidAt: string,
) {
  return db().loanPrepayment.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      loanId,
      amount: money(amount, 4),
      paidAt: new Date(paidAt),
    },
  });
}
