import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";
import * as ledger from "./ledger.js";

export interface ParsedStatementRow {
  transactionDate: string;
  merchant: string;
  amount: string;
  type: "INCOME" | "EXPENSE";
  category: string;
  currency: string;
}

export function computeSha256(raw: string | Buffer): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function parseCsvRows(csvText: string): ParsedStatementRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new HttpError(400, "CSV must include a header row and at least one data row");
  }
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const dateIdx = headers.indexOf("date");
  const merchantIdx = headers.indexOf("merchant");
  const amountIdx = headers.indexOf("amount");
  const typeIdx = headers.indexOf("type");
  const categoryIdx = headers.indexOf("category");
  const currencyIdx = headers.indexOf("currency");
  if (dateIdx === -1 || merchantIdx === -1 || amountIdx === -1) {
    throw new HttpError(400, "CSV header must include date, merchant, and amount");
  }

  const rows: ParsedStatementRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const rawAmount = cols[amountIdx] || "";
    const dec = new Decimal(rawAmount);
    if (!dec.isFinite() || dec.isZero()) {
      throw new HttpError(400, `Invalid amount on row ${i + 1}`);
    }
    const rawType = (typeIdx >= 0 ? cols[typeIdx] : "").toUpperCase();
    const type: "INCOME" | "EXPENSE" =
      rawType === "INCOME" || (rawType !== "EXPENSE" && dec.isPositive())
        ? "INCOME"
        : "EXPENSE";
    rows.push({
      transactionDate: cols[dateIdx] || new Date().toISOString().slice(0, 10),
      merchant: cols[merchantIdx] || "Statement Entry",
      amount: money(dec.abs(), 4),
      type,
      category: (categoryIdx >= 0 && cols[categoryIdx]) || (type === "INCOME" ? "Income" : "Other"),
      currency: ((currencyIdx >= 0 && cols[currencyIdx]) || "INR").toUpperCase(),
    });
  }
  return rows;
}

export function reconcileBalances(
  openingBalance: string | undefined,
  closingBalance: string | undefined,
  rows: ParsedStatementRow[],
): { balanced: boolean; actualDelta: string; expectedClosing?: string } {
  let delta = new Decimal("0");
  for (const row of rows) {
    const amt = new Decimal(row.amount);
    delta = row.type === "INCOME" ? delta.add(amt) : delta.sub(amt);
  }
  const actualDelta = money(delta, 4);
  if (openingBalance === undefined || closingBalance === undefined) {
    return { balanced: true, actualDelta };
  }
  const expected = new Decimal(openingBalance).add(delta);
  const actualClosing = new Decimal(closingBalance);
  return {
    balanced: expected.equals(actualClosing),
    actualDelta,
    expectedClosing: money(expected, 4),
  };
}

export async function importStatementCsv(
  userId: string,
  input: {
    accountId: string;
    filename: string;
    csvText: string;
    openingBalance?: string;
    closingBalance?: string;
  },
) {
  const sha256 = computeSha256(input.csvText);
  const existing = await db().statementImport.findUnique({
    where: { userId_sha256: { userId, sha256 } },
  });
  if (existing) {
    throw new HttpError(409, "Duplicate statement import (SHA-256 already exists)");
  }

  const rows = parseCsvRows(input.csvText);
  const reconciliation = reconcileBalances(input.openingBalance, input.closingBalance, rows);
  const importId = crypto.randomUUID();

  const ambiguousRowIndexes: number[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const existingTransaction = await db().transaction.findFirst({
      where: {
        userId,
        account: input.accountId,
        merchant: row.merchant,
        amount: new Prisma.Decimal(row.amount),
        transactionDate: new Date(row.transactionDate),
      },
    });
    if (existingTransaction) ambiguousRowIndexes.push(index);
  }

  if (!reconciliation.balanced || ambiguousRowIndexes.length > 0) {
    const approvalId = `hitl_${crypto.randomBytes(16).toString("hex")}`;
    const diffJson = !reconciliation.balanced
      ? {
          expectedClosing: reconciliation.expectedClosing,
          closingBalance: input.closingBalance,
        }
      : { ambiguousRowIndexes };

    await db().$transaction(async (tx) => {
      await tx.hitlActionQueue.create({
        data: {
          id: approvalId,
          userId,
          checkpoint: "DOCUMENT_INGESTION",
          riskTier: 2,
          status: "PENDING",
          title: `Reconcile ${input.filename}`,
          diffJson: diffJson as Prisma.InputJsonValue,
          proposalJson: {
            kind: "STATEMENT_RECONCILIATION",
            importId,
            accountId: input.accountId,
            filename: input.filename,
            rowCount: rows.length,
            expectedClosing: reconciliation.expectedClosing,
            closingBalance: input.closingBalance,
            ambiguousRowIndexes,
            rows: rows as unknown as Prisma.InputJsonValue,
          },
        },
      });
      await tx.hitlAuditLog.create({
        data: {
          id: `log-${crypto.randomBytes(16).toString("hex")}`,
          actionId: approvalId,
          event: "PROPOSED",
          actorId: userId,
          payload: {
            action: "create",
            checkpoint: "DOCUMENT_INGESTION",
            riskTier: 2,
            title: `Reconcile ${input.filename}`,
            source: "STATEMENT_RECONCILIATION",
          } as Prisma.InputJsonValue,
        },
      });
      await tx.statementImport.create({
        data: {
          id: importId,
          userId,
          accountId: input.accountId,
          sha256,
          filename: input.filename,
          rowCount: rows.length,
          status: "NEEDS_REVIEW",
          approvalId,
        },
      });
    });
    return {
      status: "NEEDS_REVIEW" as const,
      importId,
      approvalId,
      rowCount: rows.length,
      ambiguousRowIndexes,
    };
  }

  await db().$transaction(async (tx) => {
    await ledger.postStatementRowsTx(tx, userId, importId, input.accountId, rows);
    await tx.statementImport.create({
      data: {
        id: importId,
        userId,
        accountId: input.accountId,
        sha256,
        filename: input.filename,
        rowCount: rows.length,
        status: "COMMITTED",
      },
    });
  });

  return { status: "COMMITTED" as const, importId, rowCount: rows.length };
}

export async function listStatementImports(userId: string) {
  return db().statementImport.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
}
