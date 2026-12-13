import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export interface SplitExpenseInput {
  accountId: string;
  merchant: string;
  category?: string;
  counterparty: string;
  transactionDate: string;
  currency?: string;
  totalAmount: string;
  payerShare: string;
  receivableAmount: string;
}

export function validateSplitInput(input: SplitExpenseInput): {
  totalAmount: string;
  payerShare: string;
  receivableAmount: string;
} {
  const total = new Decimal(input.totalAmount);
  const payer = new Decimal(input.payerShare);
  const receivable = new Decimal(input.receivableAmount);

  if (!total.isFinite() || total.lte(0)) {
    throw new HttpError(400, "totalAmount must be positive");
  }
  if (!payer.isFinite() || payer.lt(0)) {
    throw new HttpError(400, "payerShare must be non-negative");
  }
  if (!receivable.isFinite() || receivable.lte(0)) {
    throw new HttpError(400, "receivableAmount must be positive");
  }
  if (!payer.add(receivable).equals(total)) {
    throw new HttpError(
      400,
      `payerShare (${money(payer, 4)}) + receivableAmount (${money(receivable, 4)}) must equal totalAmount (${money(total, 4)})`,
    );
  }

  return {
    totalAmount: money(total, 4),
    payerShare: money(payer, 4),
    receivableAmount: money(receivable, 4),
  };
}

export async function createSplitExpense(userId: string, input: SplitExpenseInput) {
  const amounts = validateSplitInput(input);
  const currency = (input.currency || "INR").toUpperCase();
  const entryId = crypto.randomUUID();
  const entryDate = new Date(input.transactionDate);
  const category = (input.category || "Shared").toUpperCase();
  const counterpartyCode = input.counterparty.trim().toUpperCase().replace(/\s+/g, "_");

  const lines: Array<{
    id: string;
    entryId: string;
    lineNo: number;
    side: string;
    accountCode: string;
    amount: string;
    currency: string;
  }> = [];

  if (new Decimal(amounts.payerShare).gt(0)) {
    lines.push({
      id: crypto.randomUUID(),
      entryId,
      lineNo: lines.length + 1,
      side: "DEBIT",
      accountCode: `EXPENSE:${category}`,
      amount: amounts.payerShare,
      currency,
    });
  }

  lines.push({
    id: crypto.randomUUID(),
    entryId,
    lineNo: lines.length + 1,
    side: "DEBIT",
    accountCode: `ASSET:RECEIVABLE:${counterpartyCode}`,
    amount: amounts.receivableAmount,
    currency,
  });

  lines.push({
    id: crypto.randomUUID(),
    entryId,
    lineNo: lines.length + 1,
    side: "CREDIT",
    accountCode: `ASSET:${input.accountId}`,
    amount: amounts.totalAmount,
    currency,
  });

  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "SPLIT_EXPENSE",
        sourceId: entryId,
        entryDate,
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);

  return { entryId, ...amounts, currency };
}

export async function settleSplitReceivable(
  userId: string,
  splitEntryId: string,
  input: { accountId: string; amount: string; transactionDate: string; currency?: string },
) {
  const settleAmt = new Decimal(input.amount);
  if (!settleAmt.isFinite() || settleAmt.lte(0)) {
    throw new HttpError(400, "Settlement amount must be positive");
  }

  const original = await db().journalEntry.findFirst({
    where: { id: splitEntryId, userId, sourceType: "SPLIT_EXPENSE" },
    include: { lines: true },
  });
  if (!original) {
    throw new HttpError(404, "Split expense not found");
  }

  const receivableLine = original.lines.find((l) => l.accountCode.startsWith("ASSET:RECEIVABLE:"));
  if (!receivableLine) {
    throw new HttpError(400, "No receivable line on split entry");
  }

  const priorSettlements = await db().journalEntry.findMany({
    where: { userId, sourceType: "SPLIT_SETTLEMENT", sourceId: splitEntryId },
    include: { lines: true },
  });
  let settledSoFar = new Decimal("0");
  for (const s of priorSettlements) {
    for (const l of s.lines) {
      if (l.accountCode === receivableLine.accountCode && l.side === "CREDIT") {
        settledSoFar = settledSoFar.add(new Decimal(l.amount.toString()));
      }
    }
  }

  const openReceivable = new Decimal(receivableLine.amount.toString()).sub(settledSoFar);
  if (settleAmt.gt(openReceivable)) {
    throw new HttpError(
      400,
      `Settlement (${money(settleAmt, 4)}) exceeds open receivable (${money(openReceivable, 4)})`,
    );
  }

  const currency = (input.currency || receivableLine.currency || "INR").toUpperCase();
  const entryId = crypto.randomUUID();
  const settleStr = money(settleAmt, 4);

  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "SPLIT_SETTLEMENT",
        sourceId: splitEntryId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify({ splitEntryId, settleStr })).digest("hex"),
      },
    }),
    db().journalLine.createMany({
      data: [
        {
          id: crypto.randomUUID(),
          entryId,
          lineNo: 1,
          side: "DEBIT",
          accountCode: `ASSET:${input.accountId}`,
          amount: settleStr,
          currency,
        },
        {
          id: crypto.randomUUID(),
          entryId,
          lineNo: 2,
          side: "CREDIT",
          accountCode: receivableLine.accountCode,
          amount: settleStr,
          currency,
        },
      ],
    }),
  ]);

  return {
    entryId,
    splitEntryId,
    settledAmount: settleStr,
    remainingReceivable: money(openReceivable.sub(settleAmt), 4),
    currency,
  };
}

export async function listSplits(userId: string) {
  return db().journalEntry.findMany({
    where: { userId, sourceType: "SPLIT_EXPENSE" },
    orderBy: { entryDate: "desc" },
    include: { lines: true },
  });
}
