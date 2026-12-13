import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export interface TransferInput {
  kind: "TRANSFER" | "ATM";
  sourceAccountId: string;
  destinationAccountId?: string;
  amount: string;
  fee?: string;
  transactionDate: string;
  currency?: string;
  memo?: string;
}

export function validateTransferInput(input: TransferInput): {
  principal: string;
  fee: string;
  totalCredit: string;
  destAccount: string;
} {
  const principal = new Decimal(input.amount);
  const fee = new Decimal(input.fee ?? "0");
  if (!principal.isFinite() || principal.lte(0)) {
    throw new HttpError(400, "Transfer amount must be positive");
  }
  if (!fee.isFinite() || fee.lt(0)) {
    throw new HttpError(400, "Transfer fee cannot be negative");
  }

  const destAccount =
    input.kind === "ATM"
      ? input.destinationAccountId?.trim() || "CASH"
      : input.destinationAccountId?.trim() || "";

  if (!destAccount) {
    throw new HttpError(400, "destinationAccountId is required for TRANSFER");
  }
  if (destAccount === input.sourceAccountId) {
    throw new HttpError(400, "Cannot transfer to the same account");
  }

  return {
    principal: money(principal, 4),
    fee: money(fee, 4),
    totalCredit: money(principal.add(fee), 4),
    destAccount,
  };
}

export async function postTransfer(userId: string, input: TransferInput) {
  const validated = validateTransferInput(input);
  const currency = (input.currency || "INR").toUpperCase();
  const entryId = crypto.randomUUID();
  const entryDate = new Date(input.transactionDate);
  const sourceType = input.kind === "ATM" ? "ATM_WITHDRAWAL" : "INTERNAL_TRANSFER";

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
      accountCode: `ASSET:${validated.destAccount}`,
      amount: validated.principal,
      currency,
    },
  ];

  if (new Decimal(validated.fee).gt(0)) {
    lines.push({
      id: crypto.randomUUID(),
      entryId,
      lineNo: lines.length + 1,
      side: "DEBIT",
      accountCode: "EXPENSE:BANK_FEES",
      amount: validated.fee,
      currency,
    });
  }

  lines.push({
    id: crypto.randomUUID(),
    entryId,
    lineNo: lines.length + 1,
    side: "CREDIT",
    accountCode: `ASSET:${input.sourceAccountId}`,
    amount: validated.totalCredit,
    currency,
  });

  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType,
        sourceId: entryId,
        entryDate,
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);

  return { entryId, sourceType, ...validated, currency };
}

export async function listTransfers(userId: string) {
  return db().journalEntry.findMany({
    where: { userId, sourceType: { in: ["INTERNAL_TRANSFER", "ATM_WITHDRAWAL"] } },
    orderBy: { entryDate: "desc" },
    include: { lines: true },
  });
}
