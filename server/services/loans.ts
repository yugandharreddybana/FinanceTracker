import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { Decimal, money } from "../../shared/money.js";
import { db } from "../lib/prisma.js";
import { HttpError } from "../lib/http.js";
import { addMonthsUtc, currencyCode, formatIsoDate, parseIsoDate, todayUtc } from "../lib/dates.js";
import { fromDb, fromDbOpt, positiveMoney, requireMoney } from "../lib/moneyInput.js";
import { assertCanCreate, assertFeature } from "./plans.js";

export interface LoanPaymentDto {
  date: string;
  amount: string;
  principal: string;
  interest: string;
}

export interface LoanDto {
  id: string;
  name: string;
  totalAmount: string;
  remainingAmount: string;
  monthlyEMI: string;
  interestRate: string;
  tenureYears: number;
  startDate: string;
  endDate: string;
  category: string;
  color: string;
  currency: string;
  payments: LoanPaymentDto[];
}

interface LoanInput {
  name?: string;
  totalAmount?: unknown;
  interestRate?: unknown;
  tenureYears?: unknown;
  startDate?: string;
  category?: string;
  color?: string;
  currency?: string;
}

export function buildSchedule(principalRaw: string, annualRateRaw: string, tenureYears: number, startDate: string): { emi: string; payments: LoanPaymentDto[] } {
  const principal = new Decimal(principalRaw);
  const annualRate = new Decimal(annualRateRaw);
  if (annualRate.lt(0) || annualRate.gt(100)) throw new HttpError(400, "interestRate out of range [0, 100]");
  if (tenureYears < 1 || tenureYears > 50) throw new HttpError(400, "tenureYears out of range [1, 50]");
  if (principal.lte(0)) throw new HttpError(400, "totalAmount must be positive");
  const n = tenureYears * 12;
  const start = parseIsoDate(startDate);
  const monthlyRate = annualRate.div(1200);
  if (monthlyRate.isZero()) {
    const payment = money(principal.div(n), 4);
    const payments: LoanPaymentDto[] = [];
    for (let i = 1; i <= n; i++) {
      payments.push({
        date: formatIsoDate(addMonthsUtc(start, i)) || startDate,
        amount: payment,
        principal: payment,
        interest: "0.0000",
      });
    }
    return { emi: payment, payments };
  }
  const onePlus = new Decimal(1).add(monthlyRate);
  const pow = onePlus.pow(n);
  const emi = money(principal.mul(monthlyRate).mul(pow).div(pow.sub(1)), 4);
  let balance = principal;
  const payments: LoanPaymentDto[] = [];
  for (let i = 1; i <= n && balance.gt(0); i++) {
    const interest = money(balance.mul(monthlyRate), 4);
    let principalPart = new Decimal(emi).sub(interest);
    if (principalPart.gt(balance)) principalPart = balance;
    const principalPaid = money(principalPart, 4);
    balance = balance.sub(principalPaid);
    payments.push({
      date: formatIsoDate(addMonthsUtc(start, i)) || startDate,
      amount: money(new Decimal(principalPaid).add(interest), 4),
      principal: principalPaid,
      interest,
    });
  }
  return { emi, payments };
}

function remaining(total: string, payments: LoanPaymentDto[]): string {
  const today = formatIsoDate(todayUtc()) || "";
  let paid = new Decimal(0);
  for (const payment of payments) {
    if (payment.date <= today) paid = paid.add(payment.principal);
  }
  const left = new Decimal(total).sub(paid);
  return money(left.isNegative() ? "0" : left, 4);
}

function present(row: {
  id: string;
  name: string | null;
  totalAmount: { toString(): string } | null;
  remainingAmount: { toString(): string } | null;
  monthlyEmi: { toString(): string } | null;
  interestRate: { toString(): string } | null;
  tenureYears: number | null;
  startDate: string | null;
  endDate: string | null;
  category: string | null;
  color: string | null;
  currency: string | null;
  payments: unknown;
}): LoanDto {
  const payments = Array.isArray(row.payments)
    ? row.payments.map((item) => {
        const payment = item as Record<string, unknown>;
        return {
          date: String(payment.date || ""),
          amount: typeof payment.amount === "string" ? money(payment.amount, 4) : "0.0000",
          principal: typeof payment.principal === "string" ? money(payment.principal, 4) : "0.0000",
          interest: typeof payment.interest === "string" ? money(payment.interest, 4) : "0.0000",
        };
      })
    : [];
  return {
    id: row.id,
    name: row.name || "",
    totalAmount: fromDb(row.totalAmount, 4),
    remainingAmount: fromDb(row.remainingAmount, 4),
    monthlyEMI: fromDb(row.monthlyEmi, 4),
    interestRate: fromDbOpt(row.interestRate, 6) || "0.000000",
    tenureYears: row.tenureYears || 0,
    startDate: row.startDate || "",
    endDate: row.endDate || "",
    category: row.category || "",
    color: row.color || "",
    currency: row.currency || "INR",
    payments,
  };
}

export async function listLoans(userId: string): Promise<LoanDto[]> {
  await assertFeature(userId, "LOANS");
  const rows = await db().loan.findMany({ where: { userId, deleted: false } });
  return rows.map(present);
}

export async function createLoan(userId: string, input: LoanInput): Promise<LoanDto> {
  await assertCanCreate(userId, "LOAN");
  const total = positiveMoney(input.totalAmount, "totalAmount", 4);
  const rate = requireMoney(input.interestRate ?? "0", "interestRate", 6);
  const tenure = Number(input.tenureYears);
  if (!Number.isInteger(tenure)) throw new HttpError(400, "tenureYears out of range [1, 50]");
  const start = input.startDate || formatIsoDate(todayUtc()) || "";
  const schedule = buildSchedule(total, rate, tenure, start);
  const left = remaining(total, schedule.payments);
  const row = await db().loan.create({
    data: {
      id: `loan-${crypto.randomUUID()}`,
      userId,
      name: input.name || "Loan",
      totalAmount: total,
      remainingAmount: left,
      interestRate: rate,
      tenureYears: tenure,
      monthlyEmi: schedule.emi,
      startDate: start,
      endDate: schedule.payments.at(-1)?.date || start,
      category: input.category || "",
      color: input.color || "",
      currency: currencyCode(input.currency),
      payments: schedule.payments as unknown as Prisma.InputJsonValue,
    },
  });
  return present(row);
}

export async function updateLoan(userId: string, id: string, input: LoanInput): Promise<LoanDto> {
  await assertFeature(userId, "LOANS");
  const existing = await db().loan.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Loan not found");
  const total = input.totalAmount != null ? positiveMoney(input.totalAmount, "totalAmount", 4) : fromDb(existing.totalAmount, 4);
  const rate = input.interestRate != null ? requireMoney(input.interestRate, "interestRate", 6) : fromDb(existing.interestRate, 6);
  const tenure = input.tenureYears != null ? Number(input.tenureYears) : existing.tenureYears || 0;
  const start = input.startDate || existing.startDate || formatIsoDate(todayUtc()) || "";
  const structural = input.totalAmount != null || input.interestRate != null || input.tenureYears != null || input.startDate != null;
  const schedule = structural ? buildSchedule(total, rate, tenure, start) : null;
  const payments = schedule?.payments || (Array.isArray(existing.payments) ? (existing.payments as unknown as LoanPaymentDto[]) : []);
  const row = await db().loan.update({
    where: { id },
    data: {
      name: input.name ?? existing.name,
      totalAmount: total,
      interestRate: rate,
      tenureYears: tenure,
      startDate: start,
      category: input.category ?? existing.category,
      color: input.color ?? existing.color,
      currency: input.currency ? currencyCode(input.currency) : existing.currency,
      ...(schedule
        ? {
            payments: schedule.payments as unknown as Prisma.InputJsonValue,
            monthlyEmi: schedule.emi,
            endDate: schedule.payments.at(-1)?.date || start,
            remainingAmount: remaining(total, schedule.payments),
          }
        : { remainingAmount: remaining(total, payments) }),
    },
  });
  return present(row);
}

export async function deleteLoan(userId: string, id: string): Promise<void> {
  await assertFeature(userId, "LOANS");
  const existing = await db().loan.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Loan not found");
  await db().loan.update({ where: { id }, data: { deleted: true, deletedAt: new Date() } });
}
