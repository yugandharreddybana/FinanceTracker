import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export interface PayslipLineInput {
  label: string;
  amount: string;
}

export interface PayslipInput {
  accountId: string;
  payDate: string;
  employer?: string;
  currency?: string;
  gross: string;
  net: string;
  earnings: PayslipLineInput[];
  deductions: PayslipLineInput[];
}

export function validatePayslip(input: PayslipInput): {
  gross: string;
  net: string;
  totalDeductions: string;
} {
  const gross = new Decimal(input.gross);
  const net = new Decimal(input.net);
  if (!gross.isFinite() || gross.lte(0)) {
    throw new HttpError(400, "Gross pay must be positive");
  }
  if (!net.isFinite() || net.lte(0)) {
    throw new HttpError(400, "Net pay must be positive");
  }

  let earningsSum = new Decimal("0");
  for (const line of input.earnings) {
    const amt = new Decimal(line.amount);
    if (!amt.isFinite() || amt.lt(0)) {
      throw new HttpError(400, `Invalid earning amount for ${line.label}`);
    }
    earningsSum = earningsSum.add(amt);
  }
  if (!earningsSum.equals(gross)) {
    throw new HttpError(
      400,
      `Earnings sum (${money(earningsSum, 4)}) must equal gross (${money(gross, 4)})`,
    );
  }

  let deductionsSum = new Decimal("0");
  for (const line of input.deductions) {
    const amt = new Decimal(line.amount);
    if (!amt.isFinite() || amt.lt(0)) {
      throw new HttpError(400, `Invalid deduction amount for ${line.label}`);
    }
    deductionsSum = deductionsSum.add(amt);
  }
  const expectedDeductions = gross.sub(net);
  if (!deductionsSum.equals(expectedDeductions)) {
    throw new HttpError(
      400,
      `Deductions sum (${money(deductionsSum, 4)}) must equal gross - net (${money(expectedDeductions, 4)})`,
    );
  }

  return {
    gross: money(gross, 4),
    net: money(net, 4),
    totalDeductions: money(deductionsSum, 4),
  };
}

export async function postPayslip(userId: string, input: PayslipInput) {
  const summary = validatePayslip(input);
  const currency = (input.currency || "INR").toUpperCase();
  const entryId = crypto.randomUUID();
  const entryDate = new Date(input.payDate);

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
      accountCode: `ASSET:${input.accountId}`,
      amount: summary.net,
      currency,
    },
    ...input.deductions
      .filter((d) => new Decimal(d.amount).gt(0))
      .map((d, idx) => ({
        id: crypto.randomUUID(),
        entryId,
        lineNo: idx + 2,
        side: "DEBIT",
        accountCode: `EXPENSE:DEDUCTION:${d.label.toUpperCase()}`,
        amount: money(d.amount, 4),
        currency,
      })),
  ];
  lines.push({
    id: crypto.randomUUID(),
    entryId,
    lineNo: lines.length + 1,
    side: "CREDIT",
    accountCode: "INCOME:SALARY",
    amount: summary.gross,
    currency,
  });

  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "PAYSLIP",
        sourceId: entryId,
        entryDate,
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);

  return {
    entryId,
    ...summary,
    currency,
    lineCount: lines.length,
  };
}

export async function listPayslips(userId: string) {
  return db().journalEntry.findMany({
    where: { userId, sourceType: "PAYSLIP" },
    orderBy: { entryDate: "desc" },
    include: { lines: true },
  });
}
