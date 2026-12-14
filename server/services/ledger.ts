import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { Decimal, money, sum } from "../../shared/money.js";
import { db } from "../lib/prisma.js";
import { HttpError, OptimisticLockError } from "../lib/http.js";
import { currencyCode, formatIsoDate, parseIsoDate, todayUtc } from "../lib/dates.js";
import { fromDb, fromDbOpt, optionalMoney, positiveMoney } from "../lib/moneyInput.js";
import { assertCanCreate } from "./plans.js";
import { supersedeSnapshotsForBackdatedEdit } from "./snapshots.js";

const MAX_TX = new Decimal("1000000");

type TxClient = Prisma.TransactionClient;

export interface TransactionDto {
  id: string;
  date: string;
  merchant: string;
  amount: string;
  category: string;
  type: "expense" | "income";
  status: string;
  aiTag?: string;
  account?: string;
  confidence?: string;
  savingsGoalId?: string;
  currency: string;
}

interface TxRow {
  id: string;
  userId: string;
  account: string | null;
  amount: Prisma.Decimal | null;
  type: string | null;
  category: string | null;
  merchant: string | null;
  legacyDate: string | null;
  status: string | null;
  currency: string | null;
  savingsGoalId: string | null;
  aiTag: string | null;
  confidence: Prisma.Decimal | null;
  idempotencyKey: string | null;
  transactionDate: Date | null;
}

function presentTx(row: TxRow): TransactionDto {
  const type = (row.type || "expense").toLowerCase() === "income" ? "income" : "expense";
  return {
    id: row.id,
    date: formatIsoDate(row.transactionDate) || row.legacyDate || formatIsoDate(todayUtc()) || "",
    merchant: row.merchant || "",
    amount: fromDb(row.amount, 4),
    category: row.category || "",
    type,
    status: row.status || "confirmed",
    aiTag: row.aiTag || undefined,
    account: row.account || undefined,
    confidence: fromDbOpt(row.confidence, 2),
    savingsGoalId: row.savingsGoalId || undefined,
    currency: row.currency || "INR",
  };
}

async function resolveBank(tx: TxClient, userId: string, ref: string | null | undefined) {
  if (!ref) return null;
  const byId = await tx.bankAccount.findFirst({ where: { id: ref, userId, deleted: false } });
  if (byId) return byId;
  const byName = await tx.bankAccount.findFirst({
    where: { userId, deleted: false, name: { equals: ref, mode: "insensitive" } },
  });
  if (byName) return byName;
  return tx.bankAccount.findFirst({
    where: { userId, deleted: false, bank: { equals: ref, mode: "insensitive" } },
  });
}

async function applyBalance(tx: TxClient, row: TxRow, sign: number): Promise<void> {
  if (!row.account) throw new HttpError(400, "Transaction account is required for balance updates");
  if (!row.amount) return;
  const bank = await resolveBank(tx, row.userId, row.account);
  if (!bank) throw new HttpError(400, "account not found");
  if (bank.userId !== row.userId) throw new HttpError(403, "account not found or not owned by user");
  const delta = new Decimal(row.amount.toString()).abs().mul(sign);
  const current = new Decimal(bank.balance?.toString() || "0");
  const kind = (row.type || "").toLowerCase();
  let next = current;
  if (kind === "expense") next = current.sub(delta);
  else if (kind === "income") next = current.add(delta);
  else return;
  const updated = await tx.bankAccount.updateMany({
    where: { id: bank.id, version: bank.version, deleted: false },
    data: { balance: money(next, 4), version: { increment: 1 } },
  });
  if (updated.count !== 1) throw new OptimisticLockError();
}

async function applyBudget(tx: TxClient, row: TxRow, sign: number): Promise<void> {
  if ((row.type || "").toLowerCase() !== "expense") return;
  if (!row.category || !row.amount || !row.userId) return;
  if (!row.currency) throw new HttpError(400, "Transaction currency is required for budget updates");
  const amount = new Decimal(row.amount.toString()).abs();
  const budgets = await tx.budget.findMany({
    where: {
      userId: row.userId,
      deleted: false,
      currency: { equals: row.currency, mode: "insensitive" },
      category: { equals: row.category.trim(), mode: "insensitive" },
    },
  });
  for (const budget of budgets) {
    if (row.transactionDate && budget.periodStart && budget.periodEnd) {
      const when = row.transactionDate.getTime();
      if (when < budget.periodStart.getTime() || when > budget.periodEnd.getTime()) continue;
    }
    if (sign > 0 && budget.perTransactionLimit && amount.gt(budget.perTransactionLimit.toString())) {
      throw new HttpError(400, `Transaction amount ${money(amount, 4)} exceeds per-transaction limit ${money(budget.perTransactionLimit.toString(), 4)} for budget ${budget.category}`);
    }
    const spent = new Decimal(budget.spent?.toString() || "0").add(amount.mul(sign));
    await tx.budget.update({ where: { id: budget.id }, data: { spent: money(spent, 4) } });
  }
}

async function recalcGoal(tx: TxClient, goalId: string): Promise<void> {
  const goal = await tx.savingsGoal.findUnique({ where: { id: goalId } });
  if (!goal || goal.deleted) return;
  const rows = await tx.transaction.findMany({
    where: {
      savingsGoalId: goalId,
      status: { not: "VOIDED" },
      ...(goal.currency ? { currency: { equals: goal.currency, mode: "insensitive" } } : {}),
    },
  });
  let total = new Decimal(0);
  for (const row of rows) total = total.add(row.amount?.toString() || "0");
  if (total.isNegative()) total = new Decimal(0);
  const target = goal.target ? new Decimal(goal.target.toString()) : null;
  const previous = new Decimal(goal.currentAmount?.toString() || "0");
  const justCompleted = target != null && total.gte(target) && previous.lt(target);
  if (target) total = Decimal.min(total, target);
  await tx.savingsGoal.update({ where: { id: goalId }, data: { currentAmount: money(total, 4) } });
  if (justCompleted) {
    await tx.auditLog.create({
      data: {
        id: `log-${crypto.randomUUID()}`,
        userId: goal.userId,
        timestamp: new Date(),
        action: "SAVINGS_GOAL_COMPLETED",
        entityType: "SavingsGoal",
        entityId: goalId,
        details: `Goal '${goal.name}' reached target of ${money(target, 4)}`,
      },
    });
  }
}

async function prepareRow(tx: TxClient, userId: string, input: Record<string, unknown>, existing?: TxRow): Promise<TxRow> {
  const amountRaw = input.amount ?? (existing ? undefined : null);
  let amount = existing?.amount ?? null;
  if (input.amount != null) {
    const parsed = positiveMoney(input.amount, "amount", 4);
    if (new Decimal(parsed).gt(MAX_TX)) throw new HttpError(400, "amount exceeds per-transaction limit");
    amount = new Prisma.Decimal(parsed);
  } else if (!existing) {
    throw new HttpError(400, "amount must be positive");
  }
  const type = typeof input.type === "string" ? input.type.toLowerCase() : existing?.type || "expense";
  if (type !== "expense" && type !== "income") throw new HttpError(400, "type must be expense or income");
  let account = typeof input.account === "string" ? input.account : existing?.account || null;
  let currency = typeof input.currency === "string" ? currencyCode(input.currency, "") : existing?.currency || "";
  if (!account) {
    const primary = await tx.bankAccount.findFirst({ where: { userId, deleted: false, isPrimary: true } });
    if (primary) {
      account = primary.id;
      if (!currency) currency = primary.currency || "INR";
    }
  }
  if (account) {
    const bank = await resolveBank(tx, userId, account);
    if (!bank) throw new HttpError(400, "account not found");
    account = bank.id;
    currency = bank.currency || "INR";
  }
  if (!currency) currency = "INR";
  const dateValue = typeof input.date === "string" ? parseIsoDate(input.date) : existing?.transactionDate || todayUtc();
  let confidence = existing?.confidence ?? null;
  if (input.confidence != null) {
    const parsed = optionalMoney(input.confidence, "confidence", 2);
    if (parsed && (new Decimal(parsed).lt(0) || new Decimal(parsed).gt(1))) {
      throw new HttpError(400, "confidence must be between 0 and 1");
    }
    confidence = parsed ? new Prisma.Decimal(parsed) : null;
  }
  return {
    id: existing?.id || `tx-${crypto.randomUUID()}`,
    userId,
    account,
    amount,
    type,
    category: typeof input.category === "string" ? input.category : existing?.category || null,
    merchant: typeof input.merchant === "string" ? input.merchant : existing?.merchant || "",
    legacyDate: formatIsoDate(dateValue) || null,
    status: typeof input.status === "string" ? input.status : existing?.status || "confirmed",
    currency,
    savingsGoalId: typeof input.savingsGoalId === "string" ? input.savingsGoalId : existing?.savingsGoalId || null,
    aiTag: typeof input.aiTag === "string" ? input.aiTag : existing?.aiTag || null,
    confidence,
    idempotencyKey: existing?.idempotencyKey || null,
    transactionDate: dateValue,
  };
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof OptimisticLockError) || attempt === 2) throw error;
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt));
    }
  }
  throw last;
}

export async function listTransactions(userId: string): Promise<TransactionDto[]> {
  const rows = await db().transaction.findMany({
    where: { userId },
    orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }],
  });
  return rows.map(presentTx);
}

async function insertTransactionTx(tx: TxClient, userId: string, input: Record<string, unknown>, key: string): Promise<TransactionDto> {
  const existing = await tx.transaction.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
  });
  if (existing) return presentTx(existing);
  const row = await prepareRow(tx, userId, input);
  row.idempotencyKey = key;
  if (!row.merchant) throw new HttpError(400, "merchant is required");
  const saved = await tx.transaction.create({
    data: {
      id: row.id,
      userId,
      account: row.account,
      amount: row.amount ? money(row.amount.toString(), 4) : null,
      type: row.type,
      category: row.category,
      merchant: row.merchant,
      legacyDate: row.legacyDate,
      status: row.status,
      currency: row.currency,
      savingsGoalId: row.savingsGoalId,
      aiTag: row.aiTag,
      confidence: row.confidence ? money(row.confidence.toString(), 2) : null,
      idempotencyKey: key,
      transactionDate: row.transactionDate,
    },
  });
  const stored = { ...row, amount: saved.amount, confidence: saved.confidence };
  await applyBalance(tx, stored, 1);
  await applyBudget(tx, stored, 1);
  if (stored.savingsGoalId) await recalcGoal(tx, stored.savingsGoalId);
  await postTransactionJournal(tx, userId, stored, null);
  return presentTx(saved);
}

export async function createTransaction(userId: string, input: Record<string, unknown>, idempotencyKey?: string): Promise<TransactionDto> {
  const key = (idempotencyKey || (typeof input.idempotencyKey === "string" ? input.idempotencyKey : "")).slice(0, 64)
    || crypto.randomUUID();
  try {
    return await withRetry(() =>
      db().$transaction((tx) => insertTransactionTx(tx, userId, input, key)),
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await db().transaction.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey: key } } });
      if (again) return presentTx(again);
    }
    throw error;
  }
}

export interface StatementPostingRow {
  transactionDate: string;
  merchant: string;
  amount: string;
  type: string;
  category?: string;
  currency?: string;
}

export async function postStatementRowsTx(
  tx: TxClient,
  userId: string,
  importId: string,
  accountId: string,
  rows: StatementPostingRow[],
): Promise<number> {
  let created = 0;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const key = `stmt:${importId}:${index}`.slice(0, 64);
    const existing = await tx.transaction.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
    });
    if (existing) continue;
    await insertTransactionTx(tx, userId, {
      date: row.transactionDate,
      merchant: row.merchant,
      amount: row.amount,
      type: row.type,
      category: row.category,
      currency: row.currency,
      account: accountId,
    }, key);
    created += 1;
  }
  return created;
}

export async function updateTransaction(userId: string, id: string, input: Record<string, unknown>): Promise<TransactionDto> {
  if ("confidence" in input) delete input.confidence;
  return withRetry(() =>
    db().$transaction(async (tx) => {
      const current = await tx.transaction.findUnique({ where: { id } });
      if (!current || current.userId !== userId) throw new HttpError(404, "Transaction not found");
      const oldGoal = current.savingsGoalId;
      await applyBalance(tx, current, -1);
      await applyBudget(tx, current, -1);

      // Reverse the original journal entry
      const existingEntry = await tx.journalEntry.findFirst({
        where: { userId, sourceType: "TRANSACTION", sourceId: id, reversalOf: null },
      });
      if (existingEntry) {
        await tx.journalEntry.update({
          where: { id: existingEntry.id },
          data: {
            sourceTypeOrig: existingEntry.sourceType,
            sourceType: "TRANSACTION_SUPERSEDED",
            reversalOf: existingEntry.id
          }
        });
        await reverseEntry(tx, userId, existingEntry.id, id, `Superseded by update of ${id}`);
      }

      const next = await prepareRow(tx, userId, input, current);
      const saved = await tx.transaction.update({
        where: { id },
        data: {
          account: next.account,
          amount: next.amount ? money(next.amount.toString(), 4) : null,
          type: next.type,
          category: next.category,
          merchant: next.merchant,
          legacyDate: next.legacyDate,
          status: next.status,
          currency: next.currency,
          savingsGoalId: next.savingsGoalId,
          aiTag: next.aiTag,
          transactionDate: next.transactionDate,
        },
      });
      await applyBalance(tx, saved, 1);
      await applyBudget(tx, saved, 1);
      if (oldGoal) await recalcGoal(tx, oldGoal);
      if (saved.savingsGoalId && saved.savingsGoalId !== oldGoal) await recalcGoal(tx, saved.savingsGoalId);
      await postTransactionJournal(tx, userId, saved, null);
      if (current.transactionDate && saved.transactionDate) {
        await supersedeSnapshotsForBackdatedEdit(tx, userId, {
          oldDate: current.transactionDate,
          newDate: saved.transactionDate,
          oldAmount: current.amount?.toString() ?? null,
          oldType: current.type,
          newAmount: saved.amount?.toString() ?? null,
          newType: saved.type,
        });
      }
      return presentTx(saved);
    }),
  );
}

export async function deleteTransaction(userId: string, id: string): Promise<void> {
  await withRetry(() =>
    db().$transaction(async (tx) => {
      const current = await tx.transaction.findUnique({ where: { id } });
      if (!current || current.userId !== userId) throw new HttpError(404, "Transaction not found");
      const goal = current.savingsGoalId;
      await applyBalance(tx, current, -1);
      await applyBudget(tx, current, -1);

      // Reverse and supersede the journal entry
      const existingEntry = await tx.journalEntry.findFirst({
        where: { userId, sourceType: "TRANSACTION", sourceId: id, reversalOf: null },
      });
      if (existingEntry) {
        await tx.journalEntry.update({
          where: { id: existingEntry.id },
          data: {
            sourceTypeOrig: existingEntry.sourceType,
            sourceType: "TRANSACTION_SUPERSEDED",
            reversalOf: existingEntry.id
          }
        });
        await reverseEntry(tx, userId, existingEntry.id, id, `Reversed on delete of ${id}`);
      }

      await tx.transaction.delete({ where: { id } });
      if (goal) await recalcGoal(tx, goal);
    }),
  );
}

export async function bulkUpdateTransactions(userId: string, ids: string[], updates: Record<string, unknown>): Promise<number> {
  let count = 0;
  for (const id of ids) {
    const row = await db().transaction.findFirst({ where: { id, userId } });
    if (!row) continue;
    await updateTransaction(userId, id, updates);
    count += 1;
  }
  return count;
}

export async function bulkDeleteTransactions(userId: string, ids: string[]): Promise<number> {
  let count = 0;
  for (const id of ids) {
    const row = await db().transaction.findFirst({ where: { id, userId } });
    if (!row) continue;
    await deleteTransaction(userId, id);
    count += 1;
  }
  return count;
}

export async function recategoriseTransaction(userId: string, id: string, category: string): Promise<TransactionDto> {
  if (!category.trim()) throw new HttpError(400, "category is required");
  return withRetry(() =>
    db().$transaction(async (tx) => {
      const current = await tx.transaction.findUnique({ where: { id } });
      if (!current || current.userId !== userId) throw new HttpError(404, "Transaction not found");
      await applyBalance(tx, current, -1);
      await applyBudget(tx, current, -1);
      const existingEntry = await tx.journalEntry.findFirst({
        where: { userId, sourceType: "TRANSACTION", sourceId: id, reversalOf: null },
      });
      if (existingEntry) {
        await tx.journalEntry.update({
          where: { id: existingEntry.id },
          data: { sourceTypeOrig: existingEntry.sourceType, sourceType: "TRANSACTION_SUPERSEDED", reversalOf: existingEntry.id },
        });
        await reverseEntry(tx, userId, existingEntry.id, id, `Superseded by recategorisation of ${id}`);
      }
      const saved = await tx.transaction.update({
        where: { id },
        data: { category: category.trim(), aiTag: category.trim(), confidence: "1.00" },
      });
      await applyBalance(tx, saved, 1);
      await applyBudget(tx, saved, 1);
      await postTransactionJournal(tx, userId, saved, null);
      return presentTx(saved);
    }),
  );
}

export async function syncTransactions(userId: string, incoming: Record<string, unknown>[], voidMissing = false): Promise<void> {
  if (incoming.length > 5000) throw new HttpError(413, "Too many transactions (max 5000)");
  const ids: string[] = [];
  for (const item of incoming) {
    const id = typeof item.id === "string" ? item.id : "";
    if (id && (await db().transaction.findFirst({ where: { id, userId } }))) {
      await updateTransaction(userId, id, item);
      ids.push(id);
    } else if (!id) {
      const created = await createTransaction(userId, item, typeof item.idempotencyKey === "string" ? item.idempotencyKey : undefined);
      ids.push(created.id);
    }
  }
  if (!voidMissing || ids.length === 0) return;
  const stale = await db().transaction.findMany({
    where: { userId, id: { notIn: ids }, status: { not: "VOIDED" } },
  });
  for (const row of stale) {
    await updateTransaction(userId, row.id, { status: "VOIDED" });
  }
}

export async function sumGoal(goalId: string): Promise<string> {
  const rows = await db().transaction.findMany({ where: { savingsGoalId: goalId, status: { not: "VOIDED" } } });
  return sum(rows.map((row) => row.amount?.toString() || "0"), 4);
}

// ── Journal (Sub-Phase 1.2) ──────────────────────────────────────────────

interface JournalLineInput {
  lineNo: number;
  side: "DEBIT" | "CREDIT";
  accountCode: string;
  amount: string;
  currency: string;
}

function contentSha256(payload: string): string {
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function journalId(): string {
  return `jrn_${crypto.randomBytes(22).toString("base64url")}`;
}

async function ensureLedgerAccount(tx: TxClient, userId: string, code: string, cls: string, name: string, currency: string): Promise<string> {
  let existing = await tx.ledgerAccount.findFirst({ where: { userId, code } });
  if (existing) return existing.id;
  const id = `acct_${crypto.randomBytes(16).toString("base64url")}`;
  await tx.ledgerAccount.create({
    data: { id, userId, code, class: cls, name, currency },
  });
  return id;
}

async function postJournalEntry(
  tx: TxClient,
  userId: string,
  entryDate: Date,
  sourceType: string,
  sourceId: string | null,
  memo: string | null,
  currency: string,
  lines: JournalLineInput[],
  calculationId: string | null,
  reversalOf: string | null,
): Promise<string> {
  if (lines.length === 0) throw new HttpError(400, "Journal entry has no lines");

  const debitSum = lines.filter((l) => l.side === "DEBIT").reduce((acc, l) => acc.add(l.amount), new Decimal("0"));
  const creditSum = lines.filter((l) => l.side === "CREDIT").reduce((acc, l) => acc.add(l.amount), new Decimal("0"));
  if (!debitSum.eq(creditSum)) throw new HttpError(400, "Journal entry is not balanced");

  const currencies = new Set(lines.map((l) => l.currency));
  if (currencies.size !== 1 || !currencies.has(currency)) throw new HttpError(400, "Journal lines must all use the entry currency");

  const entryId = journalId();
  const shaPayload = `v1|${userId}|${sourceType}|${sourceId ?? ""}|${entryDate.toISOString()}|${currency}|${lines.map((l) => `${l.lineNo}:${l.side}:${l.accountCode}:${l.amount}`).join("|")}`;
  const sha = contentSha256(shaPayload);

  const calcId = `calc_journal_post_${new Date().toISOString().slice(0, 8).replace(/-/g, "")}_${crypto.randomBytes(4).toString("hex")}`;
  await tx.calculationRun.create({
    data: {
      id: calcId,
      domain: "journal_post",
      formulaVersion: "journal_post_v1",
      resultJson: { debit: money(debitSum, 4), credit: money(creditSum, 4), formula: "journal_post_v1" },
    },
  });

  await tx.journalEntry.create({
    data: {
      id: entryId,
      userId,
      entryDate,
      sourceType,
      sourceId,
      memo,
      currency,
      contentSha256: sha,
      calculationId: calcId,
      reversalOf,
    },
  });

  for (const line of lines) {
    await tx.journalLine.create({
      data: {
        id: `line_${crypto.randomBytes(16).toString("base64url")}`,
        entryId,
        lineNo: line.lineNo,
        side: line.side,
        accountCode: line.accountCode,
        amount: new Prisma.Decimal(line.amount),
        currency: line.currency,
      },
    });
  }

  return entryId;
}

export async function reverseEntry(
  tx: TxClient,
  userId: string,
  originalEntryId: string,
  newSourceId: string | null,
  memo: string | null,
): Promise<string> {
  const original = await tx.journalEntry.findUnique({ where: { id: originalEntryId }, include: { lines: true } });
  if (!original) throw new HttpError(404, "Journal entry not found");
  if (original.userId !== userId) throw new HttpError(403, "Not owned by user");

  const reversalLines: JournalLineInput[] = original.lines.map((l, i) => ({
    lineNo: i + 1,
    side: l.side === "DEBIT" ? "CREDIT" : "DEBIT",
    accountCode: l.accountCode,
    amount: l.amount.toString(),
    currency: l.currency,
  }));

  return postJournalEntry(
    tx,
    userId,
    new Date(),
    "TRANSACTION_REVERSAL",
    originalEntryId,
    memo ?? `Reversal of ${originalEntryId}`,
    original.currency,
    reversalLines,
    null,
    originalEntryId,
  );
}

async function accountCodeFor(tx: TxClient, userId: string, code: string, cls: string, name: string, currency: string): Promise<string> {
  return ensureLedgerAccount(tx, userId, code, cls, name, currency);
}

export async function postTransactionJournal(
  tx: TxClient,
  userId: string,
  txRow: { id: string; amount: { toString(): string } | null; type: string | null; category: string | null; account: string | null; currency: string | null; transactionDate: Date | null; savingsGoalId: string | null },
  reversalOf: string | null,
): Promise<string | null> {
  const amountRaw = txRow.amount?.toString() || "0";
  const amt = new Decimal(amountRaw).abs();
  if (amt.isZero()) return null;

  const currency = txRow.currency || "INR";
  const isExpense = (txRow.type || "expense").toLowerCase() === "expense";
  const entryDate = txRow.transactionDate || new Date();

  // Determine asset account code
  let assetCode = "ASSET:BANK:SUSPENSE";
  let assetName = "Suspense";
  if (txRow.account) {
    const bank = await tx.bankAccount.findFirst({ where: { id: txRow.account, userId } });
    if (bank) {
      assetCode = `ASSET:BANK:${bank.id}`;
      assetName = bank.name;
    }
  }

  const incomeCode = `INCOME:${txRow.category || "UNCATEGORIZED"}`;
  const expenseCode = `EXPENSE:${txRow.category || "UNCATEGORIZED"}`;

  await accountCodeFor(tx, userId, assetCode, "ASSET", assetName, currency);
  await accountCodeFor(tx, userId, incomeCode, "INCOME", `Income: ${txRow.category || "UNCATEGORIZED"}`, currency);
  await accountCodeFor(tx, userId, expenseCode, "EXPENSE", `Expense: ${txRow.category || "UNCATEGORIZED"}`, currency);

  const price = money(amt, 4);

  const lines: JournalLineInput[] = isExpense
    ? [
        { lineNo: 1, side: "DEBIT", accountCode: expenseCode, amount: price, currency },
        { lineNo: 2, side: "CREDIT", accountCode: assetCode, amount: price, currency },
      ]
    : [
        { lineNo: 1, side: "DEBIT", accountCode: assetCode, amount: price, currency },
        { lineNo: 2, side: "CREDIT", accountCode: incomeCode, amount: price, currency },
      ];

  const memo = isExpense ? `Expense: ${txRow.category || "UNCATEGORIZED"}` : `Income: ${txRow.category || "UNCATEGORIZED"}`;
  return postJournalEntry(tx, userId, entryDate, "TRANSACTION", txRow.id, memo, currency, lines, null, reversalOf);
}

export async function listJournalEntries(userId: string): Promise<unknown[]> {
  const entries = await db().journalEntry.findMany({
    where: { userId },
    include: { lines: { orderBy: { lineNo: "asc" } } },
    orderBy: { entryDate: "desc" },
    take: 200,
  });
  return entries.map((e) => ({
    id: e.id,
    entryDate: e.entryDate,
    sourceType: e.sourceType,
    sourceId: e.sourceId,
    memo: e.memo,
    currency: e.currency,
    contentSha256: e.contentSha256,
    calculationId: e.calculationId,
    reversalOf: e.reversalOf,
    lines: e.lines.map((l) => ({
      lineNo: l.lineNo,
      side: l.side,
      accountCode: l.accountCode,
      amount: l.amount.toString(),
      currency: l.currency,
    })),
  }));
}

export async function getJournalEntry(userId: string, id: string): Promise<unknown> {
  const entry = await db().journalEntry.findFirst({
    where: { id, userId },
    include: { lines: { orderBy: { lineNo: "asc" } } },
  });
  if (!entry) throw new HttpError(404, "Journal entry not found");
  return {
    id: entry.id,
    entryDate: entry.entryDate,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    memo: entry.memo,
    currency: entry.currency,
    contentSha256: entry.contentSha256,
    calculationId: entry.calculationId,
    reversalOf: entry.reversalOf,
    lines: entry.lines.map((l) => ({
      lineNo: l.lineNo,
      side: l.side,
      accountCode: l.accountCode,
      amount: l.amount.toString(),
      currency: l.currency,
    })),
  };
}

export interface BackfillIssue {
  id: string;
  reason: "ZERO_OR_NULL_AMOUNT" | "UNKNOWN_TYPE" | "UNRESOLVED_DATE" | "POSTING_FAILED";
  detail?: string;
}

export interface BackfillResult {
  reportId: string;
  processed: number;
  created: number;
  skipped: number;
  failed: number;
  issues: BackfillIssue[];
  originalEntryCount: number;
  verified: boolean;
}

function parseLegacyDate(value: string | null): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function backfillJournalEntries(userId: string): Promise<BackfillResult> {
  const transactions = await db().transaction.findMany({
    where: { userId },
    orderBy: { transactionDate: "asc" },
  });

  const issues: BackfillIssue[] = [];
  let created = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of transactions) {
    if (row.status === "VOIDED" || row.status === "DELETED") {
      skipped += 1;
      continue;
    }

    const existing = await db().journalEntry.findFirst({
      where: { userId, sourceType: "TRANSACTION", sourceId: row.id, reversalOf: null },
    });
    if (existing) {
      skipped += 1;
      continue;
    }

    const amountRaw = row.amount?.toString() ?? "";
    if (!amountRaw || new Decimal(amountRaw).isZero()) {
      issues.push({ id: row.id, reason: "ZERO_OR_NULL_AMOUNT" });
      failed += 1;
      continue;
    }

    const type = (row.type || "").toLowerCase();
    if (type !== "income" && type !== "expense") {
      issues.push({ id: row.id, reason: "UNKNOWN_TYPE", detail: row.type ?? "null" });
      failed += 1;
      continue;
    }

    const entryDate = row.transactionDate ?? parseLegacyDate(row.legacyDate);
    if (!entryDate) {
      issues.push({ id: row.id, reason: "UNRESOLVED_DATE", detail: row.legacyDate ?? "null" });
      failed += 1;
      continue;
    }

    try {
      await db().$transaction(async (tx) => {
        await postTransactionJournal(tx, userId, {
          id: row.id,
          amount: row.amount,
          type: row.type,
          category: row.category,
          account: row.account,
          currency: row.currency,
          transactionDate: entryDate,
          savingsGoalId: row.savingsGoalId,
        }, null);
      });
      created += 1;
    } catch (error) {
      issues.push({
        id: row.id,
        reason: "POSTING_FAILED",
        detail: error instanceof Error ? error.message : String(error),
      });
      failed += 1;
    }
  }

  const originalEntryCount = await db().journalEntry.count({
    where: { userId, sourceType: "TRANSACTION", reversalOf: null },
  });
  const eligibleSourceCount = transactions.filter(
    (row) => row.status !== "VOIDED" && row.status !== "DELETED",
  ).length;
  const verified = originalEntryCount >= eligibleSourceCount;
  const reportId = `backfill_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

  await db().migrationReport.create({
    data: {
      id: reportId,
      version: "1.2",
      report: {
        userId,
        processed: transactions.length,
        created,
        skipped,
        failed,
        issues,
        originalEntryCount,
        eligibleSourceCount,
        verified,
      } as unknown as Prisma.InputJsonValue,
    },
  });

  return {
    reportId,
    processed: transactions.length,
    created,
    skipped,
    failed,
    issues,
    originalEntryCount,
    verified,
  };
}
