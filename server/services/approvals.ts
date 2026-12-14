import type { HitlActionQueue, Prisma } from "@prisma/client";
import { HttpError } from "../lib/http.js";
import { postStatementRowsTx, type StatementPostingRow } from "./ledger.js";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function statementRows(value: unknown): StatementPostingRow[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HttpError(400, "Statement proposal has no rows");
  }
  return value.map((item, index) => {
    const row = asRecord(item);
    const label = `Statement row ${index + 1}`;
    if (typeof row.transactionDate !== "string" || !row.transactionDate.trim()) {
      throw new HttpError(400, `${label} needs a transactionDate`);
    }
    if (typeof row.merchant !== "string" || !row.merchant.trim()) {
      throw new HttpError(400, `${label} needs a merchant`);
    }
    if (typeof row.amount !== "string" || !/^-?\d+(\.\d+)?$/.test(row.amount)) {
      throw new HttpError(400, `${label} needs a decimal amount`);
    }
    const type = typeof row.type === "string" ? row.type.toUpperCase() : "";
    if (type !== "INCOME" && type !== "EXPENSE") {
      throw new HttpError(400, `${label} needs type INCOME or EXPENSE`);
    }
    return {
      transactionDate: row.transactionDate,
      merchant: row.merchant,
      amount: row.amount,
      type,
      category: typeof row.category === "string" ? row.category : undefined,
      currency: typeof row.currency === "string" ? row.currency : undefined,
    };
  });
}

async function applyStatementReconciliation(
  tx: Prisma.TransactionClient,
  entry: HitlActionQueue,
  proposalJson: Record<string, unknown>,
): Promise<void> {
  if (proposalJson.kind !== "STATEMENT_RECONCILIATION") return;
  const importId = typeof proposalJson.importId === "string" ? proposalJson.importId : "";
  if (!importId) throw new HttpError(400, "Statement proposal has no importId");

  const statement = await tx.statementImport.findUnique({ where: { id: importId } });
  if (!statement || statement.userId !== entry.userId) {
    throw new HttpError(404, "Statement import not found");
  }
  if (statement.status === "COMMITTED") return;
  if (statement.status !== "NEEDS_REVIEW") {
    throw new HttpError(409, "Statement import is not awaiting review");
  }

  const rows = statementRows(proposalJson.rows);
  const accountId = typeof proposalJson.accountId === "string" && proposalJson.accountId
    ? proposalJson.accountId
    : statement.accountId;

  await postStatementRowsTx(tx, entry.userId, importId, accountId, rows);
  await tx.statementImport.update({ where: { id: importId }, data: { status: "COMMITTED" } });
}

export async function notifyStatementRejected(
  tx: Prisma.TransactionClient,
  entry: HitlActionQueue,
): Promise<void> {
  const proposalJson = asRecord(entry.proposalJson);
  if (proposalJson.kind !== "STATEMENT_RECONCILIATION") return;
  const importId = typeof proposalJson.importId === "string" ? proposalJson.importId : "";
  if (!importId) return;
  await tx.statementImport.updateMany({
    where: { id: importId, userId: entry.userId, status: "NEEDS_REVIEW" },
    data: { status: "REJECTED" },
  });
}

export async function applyApprovedProposal(
  tx: Prisma.TransactionClient,
  entry: HitlActionQueue,
  proposalJson?: Record<string, unknown>,
): Promise<void> {
  if (entry.checkpoint === "DOCUMENT_INGESTION") {
    await applyStatementReconciliation(tx, entry, proposalJson ?? asRecord(entry.proposalJson));
  }
}
