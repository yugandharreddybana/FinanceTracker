import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { Decimal, money, sum } from "../../shared/money.js";
import { db } from "../lib/prisma.js";
import { HttpError } from "../lib/http.js";
import { currencyCode, currentMonthPeriod, formatIsoDate, parseIsoDate } from "../lib/dates.js";
import { fromDb, fromDbOpt, optionalMoney, positiveMoney, requireMoney } from "../lib/moneyInput.js";
import { assertCanCreate, assertFeature } from "./plans.js";

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export async function listAccounts(userId: string) {
  const rows = await db().bankAccount.findMany({ where: { userId, deleted: false }, orderBy: { name: "asc" } });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type || "Current",
    balance: fromDb(row.balance, 4),
    bank: row.bank || "",
    color: row.color || "",
    lastSynced: row.lastSynced?.toISOString() || "",
    currency: row.currency || "INR",
    creditLimit: fromDbOpt(row.creditLimit, 4),
    dueDate: row.dueDate || undefined,
    apr: fromDbOpt(row.apr, 6),
    minPayment: fromDbOpt(row.minPayment, 4),
    cardNetwork: row.cardNetwork || undefined,
    cardNumberLast4: row.cardNumberLast4 || undefined,
    isJoint: row.isJoint || false,
    isPrimary: row.isPrimary || false,
  }));
}

async function demotePrimaries(userId: string, keepId: string): Promise<void> {
  await db().bankAccount.updateMany({
    where: { userId, deleted: false, isPrimary: true, id: { not: keepId } },
    data: { isPrimary: false },
  });
}

export async function createAccount(userId: string, input: Record<string, unknown>) {
  await assertCanCreate(userId, "BANK_ACCOUNT");
  if (typeof input.name !== "string" || !input.name.trim()) throw new HttpError(400, "name is required");
  const accountId = id("acc");
  const primary = input.isPrimary === true;
  if (primary) await demotePrimaries(userId, accountId);
  const row = await db().bankAccount.create({
    data: {
      id: accountId,
      userId,
      name: input.name.trim(),
      type: typeof input.type === "string" ? input.type : "Current",
      balance: optionalMoney(input.balance, "balance", 4) || "0.0000",
      bank: typeof input.bank === "string" ? input.bank : "",
      color: typeof input.color === "string" ? input.color : "",
      currency: currencyCode(input.currency),
      creditLimit: optionalMoney(input.creditLimit, "creditLimit", 4),
      dueDate: typeof input.dueDate === "string" ? input.dueDate : null,
      apr: optionalMoney(input.apr, "apr", 6),
      minPayment: optionalMoney(input.minPayment, "minPayment", 4),
      cardNetwork: typeof input.cardNetwork === "string" ? input.cardNetwork : null,
      cardNumberLast4: typeof input.cardNumberLast4 === "string" ? input.cardNumberLast4 : null,
      isJoint: input.isJoint === true,
      isPrimary: primary,
    },
  });
  return (await listAccounts(userId)).find((account) => account.id === row.id);
}

export async function updateAccount(userId: string, accountId: string, input: Record<string, unknown>) {
  const existing = await db().bankAccount.findUnique({ where: { id: accountId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Account not found");
  if (typeof input.currency === "string" && currencyCode(input.currency) !== (existing.currency || "INR")) {
    throw new HttpError(400, "Bank account currency cannot be modified after creation");
  }
  if (input.isPrimary === true) await demotePrimaries(userId, accountId);
  await db().bankAccount.update({
    where: { id: accountId },
    data: {
      name: typeof input.name === "string" ? input.name : undefined,
      type: typeof input.type === "string" ? input.type : undefined,
      bank: typeof input.bank === "string" ? input.bank : undefined,
      color: typeof input.color === "string" ? input.color : undefined,
      lastSynced: typeof input.lastSynced === "string" ? new Date(input.lastSynced) : undefined,
      creditLimit: input.creditLimit != null ? optionalMoney(input.creditLimit, "creditLimit", 4) : undefined,
      dueDate: typeof input.dueDate === "string" ? input.dueDate : undefined,
      apr: input.apr != null ? optionalMoney(input.apr, "apr", 6) : undefined,
      minPayment: input.minPayment != null ? optionalMoney(input.minPayment, "minPayment", 4) : undefined,
      cardNetwork: typeof input.cardNetwork === "string" ? input.cardNetwork : undefined,
      cardNumberLast4: typeof input.cardNumberLast4 === "string" ? input.cardNumberLast4 : undefined,
      isJoint: typeof input.isJoint === "boolean" ? input.isJoint : undefined,
      isPrimary: typeof input.isPrimary === "boolean" ? input.isPrimary : undefined,
    },
  });
  return (await listAccounts(userId)).find((account) => account.id === accountId);
}

export async function deleteAccount(userId: string, accountId: string): Promise<void> {
  const existing = await db().bankAccount.findUnique({ where: { id: accountId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Account not found");
  await db().bankAccount.update({ where: { id: accountId }, data: { deleted: true, deletedAt: new Date(), isPrimary: false } });
}

export async function listBudgets(userId: string) {
  const rows = await db().budget.findMany({ where: { userId, deleted: false } });
  return rows.map((row) => ({
    id: row.id,
    category: row.category || "",
    emoji: row.emoji || "",
    limit: fromDb(row.budgetLimit, 4),
    spent: fromDb(row.spent, 4),
    color: row.color || "",
    period: row.periodType === "WEEKLY" ? "Weekly" : row.periodType === "ANNUAL" ? "Annual" : "Monthly",
    periodType: row.periodType || "MONTHLY",
    periodStart: formatIsoDate(row.periodStart),
    periodEnd: formatIsoDate(row.periodEnd),
    rolloverEnabled: row.rolloverEnabled || false,
    rolloverAmount: fromDbOpt(row.rolloverAmount, 4),
    perTransactionLimit: fromDbOpt(row.perTransactionLimit, 4),
    dueDate: row.dueDate || undefined,
    currency: row.currency || "INR",
  }));
}

export async function createBudget(userId: string, input: Record<string, unknown>) {
  await assertCanCreate(userId, "BUDGET");
  if (typeof input.category !== "string" || !input.category.trim()) throw new HttpError(400, "category is required");
  const period = currentMonthPeriod();
  const start = typeof input.periodStart === "string" ? parseIsoDate(input.periodStart) : period.start;
  const end = typeof input.periodEnd === "string" ? parseIsoDate(input.periodEnd) : period.end;
  try {
    const row = await db().budget.create({
      data: {
        id: id("budget"),
        userId,
        category: input.category.trim(),
        budgetLimit: positiveMoney(input.limit, "limit", 4),
        spent: "0.0000",
        currency: currencyCode(input.currency),
        color: typeof input.color === "string" ? input.color : "",
        emoji: typeof input.emoji === "string" ? input.emoji : "",
        dueDate: typeof input.dueDate === "string" ? input.dueDate : null,
        rolloverEnabled: input.rolloverEnabled === true,
        rolloverAmount: optionalMoney(input.rolloverAmount, "rolloverAmount", 4) || "0.0000",
        perTransactionLimit: optionalMoney(input.perTransactionLimit, "perTransactionLimit", 4),
        periodType: typeof input.periodType === "string" ? input.periodType : "MONTHLY",
        periodStart: start,
        periodEnd: end,
      },
    });
    return (await listBudgets(userId)).find((budget) => budget.id === row.id);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new HttpError(409, "A budget for this category and period already exists");
    }
    throw error;
  }
}

export async function updateBudget(userId: string, budgetId: string, input: Record<string, unknown>) {
  const existing = await db().budget.findUnique({ where: { id: budgetId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Budget not found");
  await db().budget.update({
    where: { id: budgetId },
    data: {
      category: typeof input.category === "string" ? input.category.trim() : undefined,
      emoji: typeof input.emoji === "string" ? input.emoji : undefined,
      budgetLimit: input.limit != null ? positiveMoney(input.limit, "limit", 4) : undefined,
      color: typeof input.color === "string" ? input.color : undefined,
      rolloverEnabled: typeof input.rolloverEnabled === "boolean" ? input.rolloverEnabled : undefined,
      rolloverAmount: input.rolloverAmount != null ? optionalMoney(input.rolloverAmount, "rolloverAmount", 4) : undefined,
      perTransactionLimit: input.perTransactionLimit != null ? optionalMoney(input.perTransactionLimit, "perTransactionLimit", 4) : undefined,
      dueDate: typeof input.dueDate === "string" ? input.dueDate : undefined,
      currency: typeof input.currency === "string" ? currencyCode(input.currency) : undefined,
      periodType: typeof input.periodType === "string" ? input.periodType : undefined,
      periodStart: typeof input.periodStart === "string" ? parseIsoDate(input.periodStart) : undefined,
      periodEnd: typeof input.periodEnd === "string" ? parseIsoDate(input.periodEnd) : undefined,
    },
  });
  return (await listBudgets(userId)).find((budget) => budget.id === budgetId);
}

export async function deleteBudget(userId: string, budgetId: string): Promise<void> {
  const existing = await db().budget.findUnique({ where: { id: budgetId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Budget not found");
  await db().budget.update({ where: { id: budgetId }, data: { deleted: true, deletedAt: new Date() } });
}

export async function listGoals(userId: string) {
  const rows = await db().savingsGoal.findMany({ where: { userId, deleted: false } });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    target: fromDb(row.target, 4),
    current: fromDb(row.currentAmount, 4),
    emoji: row.emoji || "",
    deadline: row.deadline || undefined,
    isHero: row.isHero || false,
    currency: row.currency || "INR",
  }));
}

export async function createGoal(userId: string, input: Record<string, unknown>) {
  await assertCanCreate(userId, "SAVINGS_GOAL");
  if (typeof input.name !== "string" || !input.name.trim()) throw new HttpError(400, "name is required");
  const row = await db().savingsGoal.create({
    data: {
      id: id("goal"),
      userId,
      name: input.name.trim(),
      target: positiveMoney(input.target, "target", 4),
      currentAmount: "0.0000",
      emoji: typeof input.emoji === "string" ? input.emoji : "",
      deadline: typeof input.deadline === "string" ? input.deadline : null,
      currency: currencyCode(input.currency),
      isHero: input.isHero === true,
    },
  });
  return (await listGoals(userId)).find((goal) => goal.id === row.id);
}

export async function updateGoal(userId: string, goalId: string, input: Record<string, unknown>) {
  const existing = await db().savingsGoal.findUnique({ where: { id: goalId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Savings goal not found");
  await db().savingsGoal.update({
    where: { id: goalId },
    data: {
      name: typeof input.name === "string" ? input.name : undefined,
      target: input.target != null ? positiveMoney(input.target, "target", 4) : undefined,
      emoji: typeof input.emoji === "string" ? input.emoji : undefined,
      deadline: typeof input.deadline === "string" ? input.deadline : undefined,
      currency: typeof input.currency === "string" ? currencyCode(input.currency) : undefined,
      isHero: typeof input.isHero === "boolean" ? input.isHero : undefined,
    },
  });
  return (await listGoals(userId)).find((goal) => goal.id === goalId);
}

export async function deleteGoal(userId: string, goalId: string): Promise<void> {
  const existing = await db().savingsGoal.findUnique({ where: { id: goalId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Savings goal not found");
  await db().savingsGoal.update({ where: { id: goalId }, data: { deleted: true, deletedAt: new Date() } });
}

export async function listIncome(userId: string) {
  await assertFeature(userId, "INCOME");
  const rows = await db().incomeSource.findMany({ where: { userId, deleted: false } });
  return rows.map((row) => ({
    id: row.id,
    source: row.source,
    amount: fromDb(row.amount, 4),
    lastReceivedDate: formatIsoDate(row.lastReceivedDate) || "",
    nextPaymentDate: formatIsoDate(row.nextPaymentDate),
    frequency: row.frequency || "Monthly",
    color: row.color || "",
    currency: row.currency || "INR",
  }));
}

export async function createIncome(userId: string, input: Record<string, unknown>) {
  await assertCanCreate(userId, "INCOME_SOURCE");
  if (typeof input.source !== "string" || !input.source.trim()) throw new HttpError(400, "source is required");
  const row = await db().incomeSource.create({
    data: {
      id: id("inc"),
      userId,
      source: input.source.trim(),
      amount: positiveMoney(input.amount, "amount", 4),
      frequency: typeof input.frequency === "string" ? input.frequency : "Monthly",
      currency: currencyCode(input.currency),
      color: typeof input.color === "string" ? input.color : "",
      lastReceivedDate: typeof input.lastReceivedDate === "string" ? parseIsoDate(input.lastReceivedDate) : null,
      nextPaymentDate: typeof input.nextPaymentDate === "string" ? parseIsoDate(input.nextPaymentDate) : null,
    },
  });
  return (await listIncome(userId)).find((item) => item.id === row.id);
}

export async function updateIncome(userId: string, incomeId: string, input: Record<string, unknown>) {
  await assertFeature(userId, "INCOME");
  const existing = await db().incomeSource.findUnique({ where: { id: incomeId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Income source not found");
  await db().incomeSource.update({
    where: { id: incomeId },
    data: {
      source: typeof input.source === "string" ? input.source : undefined,
      amount: input.amount != null ? positiveMoney(input.amount, "amount", 4) : undefined,
      frequency: typeof input.frequency === "string" ? input.frequency : undefined,
      color: typeof input.color === "string" ? input.color : undefined,
      currency: typeof input.currency === "string" ? currencyCode(input.currency) : undefined,
      lastReceivedDate: typeof input.lastReceivedDate === "string" ? parseIsoDate(input.lastReceivedDate) : undefined,
      nextPaymentDate: typeof input.nextPaymentDate === "string" ? parseIsoDate(input.nextPaymentDate) : undefined,
    },
  });
  return (await listIncome(userId)).find((item) => item.id === incomeId);
}

export async function deleteIncome(userId: string, incomeId: string): Promise<void> {
  await assertFeature(userId, "INCOME");
  const existing = await db().incomeSource.findUnique({ where: { id: incomeId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Income source not found");
  await db().incomeSource.update({ where: { id: incomeId }, data: { deleted: true, deletedAt: new Date() } });
}

export async function listInvestments(userId: string) {
  await assertFeature(userId, "INVESTMENTS");
  const rows = await db().investment.findMany({ where: { userId, deleted: false } });
  return rows.map((row) => ({
    id: row.id,
    symbol: row.symbol,
    name: row.name || row.symbol,
    type: row.type || "Stock",
    quantity: fromDb(row.quantity, 6),
    averagePrice: fromDb(row.averagePrice, 4),
    currentPrice: fromDb(row.currentPrice ?? row.averagePrice, 4),
    currency: row.currency || "INR",
    lastUpdated: row.lastUpdated?.toISOString() || "",
  }));
}

export async function createInvestment(userId: string, input: Record<string, unknown>) {
  await assertCanCreate(userId, "INVESTMENT");
  if (typeof input.symbol !== "string" || !/^[A-Za-z0-9.\-]{1,20}$/.test(input.symbol)) {
    throw new HttpError(400, "Invalid symbol format");
  }
  const average = positiveMoney(input.averagePrice, "averagePrice", 4);
  const current = input.currentPrice != null ? positiveMoney(input.currentPrice, "currentPrice", 4) : average;
  const row = await db().investment.create({
    data: {
      id: id("inv"),
      userId,
      symbol: input.symbol.toUpperCase(),
      name: typeof input.name === "string" ? input.name : input.symbol.toUpperCase(),
      type: typeof input.type === "string" ? input.type : "Stock",
      quantity: requireMoney(input.quantity, "quantity", 6),
      averagePrice: average,
      currentPrice: current,
      currency: currencyCode(input.currency),
      lastUpdated: new Date(),
    },
  });
  return (await listInvestments(userId)).find((item) => item.id === row.id);
}

export async function updateInvestment(userId: string, investmentId: string, input: Record<string, unknown>) {
  await assertFeature(userId, "INVESTMENTS");
  const existing = await db().investment.findUnique({ where: { id: investmentId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Investment not found");
  await db().investment.update({
    where: { id: investmentId },
    data: {
      name: typeof input.name === "string" ? input.name : undefined,
      type: typeof input.type === "string" ? input.type : undefined,
      quantity: input.quantity != null ? requireMoney(input.quantity, "quantity", 6) : undefined,
      averagePrice: input.averagePrice != null ? positiveMoney(input.averagePrice, "averagePrice", 4) : undefined,
      currency: typeof input.currency === "string" ? currencyCode(input.currency) : undefined,
    },
  });
  return (await listInvestments(userId)).find((item) => item.id === investmentId);
}

export async function deleteInvestment(userId: string, investmentId: string): Promise<void> {
  await assertFeature(userId, "INVESTMENTS");
  const existing = await db().investment.findUnique({ where: { id: investmentId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Investment not found");
  await db().investment.update({ where: { id: investmentId }, data: { deleted: true, deletedAt: new Date() } });
}

function historyOut(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const row = item as Record<string, unknown>;
    return {
      date: String(row.date || ""),
      amount: typeof row.amount === "string" ? money(row.amount, 4) : "0.0000",
      status: String(row.status || ""),
    };
  });
}

export async function listRecurring(userId: string) {
  await assertFeature(userId, "RECURRING");
  const rows = await db().recurringPayment.findMany({ where: { userId, deleted: false } });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    amount: fromDb(row.amount, 4),
    date: row.dayOfMonth || 1,
    dueDate: formatIsoDate(row.dueDate),
    category: row.category || "",
    frequency: row.frequency || "Monthly",
    status: row.status || "Active",
    currency: row.currency || "INR",
    description: row.description || undefined,
    paymentMethod: row.paymentMethod || undefined,
    history: historyOut(row.history),
  }));
}

export async function createRecurring(userId: string, input: Record<string, unknown>) {
  await assertCanCreate(userId, "RECURRING_PAYMENT");
  if (typeof input.name !== "string" || !input.name.trim()) throw new HttpError(400, "name is required");
  const day = typeof input.date === "number" ? input.date : Number(input.date || 1);
  const row = await db().recurringPayment.create({
    data: {
      id: id("rec"),
      userId,
      name: input.name.trim(),
      amount: positiveMoney(input.amount, "amount", 4),
      frequency: typeof input.frequency === "string" ? input.frequency : "Monthly",
      category: typeof input.category === "string" ? input.category : "",
      currency: currencyCode(input.currency),
      dueDate: typeof input.dueDate === "string" ? parseIsoDate(input.dueDate) : null,
      dayOfMonth: Number.isInteger(day) ? day : 1,
      status: typeof input.status === "string" ? input.status : "Active",
      paymentMethod: typeof input.paymentMethod === "string" ? input.paymentMethod : null,
      description: typeof input.description === "string" ? input.description : null,
      history: [],
    },
  });
  return (await listRecurring(userId)).find((item) => item.id === row.id);
}

export async function updateRecurring(userId: string, recurringId: string, input: Record<string, unknown>) {
  await assertFeature(userId, "RECURRING");
  const existing = await db().recurringPayment.findUnique({ where: { id: recurringId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Recurring payment not found");
  await db().recurringPayment.update({
    where: { id: recurringId },
    data: {
      name: typeof input.name === "string" ? input.name : undefined,
      amount: input.amount != null ? positiveMoney(input.amount, "amount", 4) : undefined,
      frequency: typeof input.frequency === "string" ? input.frequency : undefined,
      category: typeof input.category === "string" ? input.category : undefined,
      currency: typeof input.currency === "string" ? currencyCode(input.currency) : undefined,
      dueDate: typeof input.dueDate === "string" ? parseIsoDate(input.dueDate) : undefined,
      dayOfMonth: input.date != null ? Number(input.date) : undefined,
      status: typeof input.status === "string" ? input.status : undefined,
      paymentMethod: typeof input.paymentMethod === "string" ? input.paymentMethod : undefined,
      description: typeof input.description === "string" ? input.description : undefined,
    },
  });
  return (await listRecurring(userId)).find((item) => item.id === recurringId);
}

export async function deleteRecurring(userId: string, recurringId: string): Promise<void> {
  await assertFeature(userId, "RECURRING");
  const existing = await db().recurringPayment.findUnique({ where: { id: recurringId } });
  if (!existing || existing.userId !== userId || existing.deleted) throw new HttpError(404, "Recurring payment not found");
  await db().recurringPayment.update({ where: { id: recurringId }, data: { deleted: true, deletedAt: new Date() } });
}

export async function dashboardSnapshot(userId: string) {
  const [accounts, loans, investments, transactions, goals] = await Promise.all([
    db().bankAccount.findMany({ where: { userId, deleted: false } }),
    db().loan.findMany({ where: { userId, deleted: false } }),
    db().investment.findMany({ where: { userId, deleted: false } }),
    db().transaction.findMany({ where: { userId, status: { not: "VOIDED" } } }),
    db().savingsGoal.findMany({ where: { userId, deleted: false } }),
  ]);
  const net: Record<string, { assets: Decimal; liabilities: Decimal; income: Decimal; expenses: Decimal }> = {};
  const bucket = (currency: string | null) => {
    const code = currency || "INR";
    net[code] ||= { assets: new Decimal(0), liabilities: new Decimal(0), income: new Decimal(0), expenses: new Decimal(0) };
    return net[code];
  };
  for (const account of accounts) {
    const side = (account.type || "").toLowerCase() === "credit" ? "liabilities" : "assets";
    bucket(account.currency)[side] = bucket(account.currency)[side].add(account.balance?.toString() || "0");
  }
  for (const loan of loans) bucket(loan.currency).liabilities = bucket(loan.currency).liabilities.add(loan.remainingAmount?.toString() || "0");
  const investmentValue: Record<string, string[]> = {};
  for (const holding of investments) {
    const price = holding.currentPrice?.toString() || holding.averagePrice.toString();
    const value = money(new Decimal(holding.quantity.toString()).mul(price), 4);
    const code = holding.currency || "INR";
    investmentValue[code] ||= [];
    investmentValue[code].push(value);
    bucket(code).assets = bucket(code).assets.add(value);
  }
  for (const tx of transactions) {
    const side = (tx.type || "").toLowerCase() === "income" ? "income" : "expenses";
    if ((tx.type || "").toLowerCase() === "income" || (tx.type || "").toLowerCase() === "expense") {
      bucket(tx.currency)[side] = bucket(tx.currency)[side].add(tx.amount?.toString() || "0");
    }
  }
  const netWorthByCurrency: Record<string, Record<string, string>> = {};
  for (const [code, row] of Object.entries(net)) {
    const total = row.assets.sub(row.liabilities);
    const savingsRate = row.income.isZero() ? "0.000000" : money(row.income.sub(row.expenses).div(row.income), 6);
    netWorthByCurrency[code] = {
      total: money(total, 4),
      assets: money(row.assets, 4),
      liabilities: money(row.liabilities, 4),
      income: money(row.income, 4),
      expenses: money(row.expenses, 4),
      change: "0.0000",
      savingsRate,
    };
  }
  const spending: Record<string, Record<string, string>> = {};
  for (const tx of transactions) {
    if ((tx.type || "").toLowerCase() !== "expense") continue;
    const code = tx.currency || "INR";
    const category = tx.category || "Uncategorized";
    spending[code] ||= {};
    spending[code][category] = money(new Decimal(spending[code][category] || "0").add(tx.amount?.toString() || "0"), 4);
  }
  return {
    computedAt: new Date().toISOString(),
    userId,
    netWorthByCurrency,
    totalInvestmentValueByCurrency: Object.fromEntries(Object.entries(investmentValue).map(([code, values]) => [code, sum(values, 4)])),
    totalSavingsProgressByCurrency: goals.reduce<Record<string, string>>((acc, goal) => {
      const code = goal.currency || "INR";
      acc[code] = money(new Decimal(acc[code] || "0").add(goal.currentAmount?.toString() || "0"), 4);
      return acc;
    }, {}),
    budgetsOverLimit: 0,
    budgetsNearLimit: 0,
    staleAccountIds: accounts.filter((account) => !account.lastSynced).map((account) => account.id),
    spendingByCategoryByCurrency: spending,
  };
}
