import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export function validateCardCycle(mad: string, tad: string): { mad: string; tad: string } {
  const m = new Decimal(mad);
  const t = new Decimal(tad);
  if (!m.isFinite() || m.lt(0)) throw new HttpError(400, "MAD must be non-negative");
  if (!t.isFinite() || t.lt(0)) throw new HttpError(400, "TAD must be non-negative");
  if (m.gt(t)) throw new HttpError(400, `MAD (${money(m, 4)}) cannot exceed TAD (${money(t, 4)})`);
  return { mad: money(m, 4), tad: money(t, 4) };
}

export async function migrateCreditBankAccountsToCards(userId: string): Promise<number> {
  const creditAccounts = await db().bankAccount.findMany({
    where: { userId, deleted: false, type: { in: ["CREDIT", "CREDIT_CARD", "credit", "credit_card"] } },
  });
  let migrated = 0;
  for (const acc of creditAccounts) {
    const existing = await db().creditCard.findUnique({ where: { id: acc.id } });
    if (existing) continue;
    await db().creditCard.create({
      data: {
        id: acc.id,
        userId,
        bankAccountId: acc.id,
        name: acc.name,
        issuer: acc.bank || "Card Issuer",
        last4: "0000",
        creditLimit: money(acc.creditLimit?.toString() ?? "0", 4),
        currentBalance: money(acc.balance?.toString() ?? "0", 4),
        unbilledAmount: "0.0000",
        currency: acc.currency || "INR",
      },
    });
    migrated++;
  }
  return migrated;
}

export async function listCards(userId: string) {
  return db().creditCard.findMany({
    where: { userId, deleted: false },
    orderBy: { createdAt: "desc" },
  });
}

export async function createCard(
  userId: string,
  input: {
    name: string;
    issuer: string;
    last4: string;
    creditLimit: string;
    currentBalance?: string;
    currency?: string;
    billingDay?: number;
    dueDay?: number;
  },
) {
  const id = crypto.randomUUID();
  return db().creditCard.create({
    data: {
      id,
      userId,
      name: input.name,
      issuer: input.issuer,
      last4: input.last4,
      creditLimit: money(input.creditLimit, 4),
      currentBalance: money(input.currentBalance ?? "0", 4),
      unbilledAmount: "0.0000",
      currency: (input.currency || "INR").toUpperCase(),
      billingDay: input.billingDay ?? 1,
      dueDay: input.dueDay ?? 20,
    },
  });
}

export async function updateCard(
  userId: string,
  cardId: string,
  input: { name?: string; creditLimit?: string; billingDay?: number; dueDay?: number },
) {
  const existing = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!existing) throw new HttpError(404, "Credit card not found");
  return db().creditCard.update({
    where: { id: cardId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.creditLimit !== undefined ? { creditLimit: money(input.creditLimit, 4) } : {}),
      ...(input.billingDay !== undefined ? { billingDay: input.billingDay } : {}),
      ...(input.dueDay !== undefined ? { dueDay: input.dueDay } : {}),
    },
  });
}

export async function listCardCycles(userId: string, cardId: string) {
  return db().cardCycle.findMany({
    where: { userId, cardId, supersededById: null },
    orderBy: { statementDate: "desc" },
  });
}

export async function createCardCycle(
  userId: string,
  cardId: string,
  input: { statementDate: string; dueDate: string; mad: string; tad: string },
) {
  const card = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!card) throw new HttpError(404, "Credit card not found");
  const { mad, tad } = validateCardCycle(input.mad, input.tad);
  return db().cardCycle.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      cardId,
      statementDate: new Date(input.statementDate),
      dueDate: new Date(input.dueDate),
      mad,
      tad,
      status: "OPEN",
      version: 1,
    },
  });
}

export function allocateFifoSettlement(
  paymentAmount: string,
  madRemaining: string,
  tadRemaining: string,
  unbilledRemaining: string,
): {
  appliedToMad: string;
  appliedToTad: string;
  appliedToUnbilled: string;
  overpayment: string;
  forfeitsInterestFree: boolean;
} {
  let rem = new Decimal(paymentAmount);
  if (!rem.isFinite() || rem.lte(0)) {
    throw new HttpError(400, "Settlement amount must be positive");
  }
  const mad = new Decimal(madRemaining);
  const tadAboveMad = Decimal.max(new Decimal(tadRemaining).sub(mad), new Decimal("0"));
  const unbilled = new Decimal(unbilledRemaining);

  const toMad = Decimal.min(rem, mad);
  rem = rem.sub(toMad);

  const toTad = Decimal.min(rem, tadAboveMad);
  rem = rem.sub(toTad);

  const toUnbilled = Decimal.min(rem, unbilled);
  rem = rem.sub(toUnbilled);

  const overpayment = rem;
  const forfeitsInterestFree = new Decimal(paymentAmount).lt(new Decimal(tadRemaining));

  return {
    appliedToMad: money(toMad, 4),
    appliedToTad: money(toTad, 4),
    appliedToUnbilled: money(toUnbilled, 4),
    overpayment: money(overpayment, 4),
    forfeitsInterestFree,
  };
}

export async function settleCard(
  userId: string,
  cardId: string,
  input: { sourceAccountId: string; amount: string; transactionDate: string },
) {
  const card = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!card) throw new HttpError(404, "Credit card not found");

  const latestCycle = await db().cardCycle.findFirst({
    where: { userId, cardId, supersededById: null, status: "OPEN" },
    orderBy: { statementDate: "desc" },
  });

  const madRem = latestCycle?.mad?.toString() ?? "0";
  const tadRem = latestCycle?.tad?.toString() ?? card.currentBalance.toString();
  const unbilledRem = card.unbilledAmount.toString();
  const alloc = allocateFifoSettlement(input.amount, madRem, tadRem, unbilledRem);

  const entryId = crypto.randomUUID();
  const amountStr = money(input.amount, 4);
  const currency = card.currency || "INR";
  const lines = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: `LIABILITY:CARD:${cardId}`,
      amount: amountStr,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: `ASSET:${input.sourceAccountId}`,
      amount: amountStr,
      currency,
    },
  ];

  const settlementId = crypto.randomUUID();
  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "CARD_SETTLEMENT",
        sourceId: settlementId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
    db().cardSettlement.create({
      data: {
        id: settlementId,
        userId,
        cardId,
        sourceAccountId: input.sourceAccountId,
        amount: amountStr,
        appliedToMad: alloc.appliedToMad,
        appliedToTad: alloc.appliedToTad,
        appliedToUnbilled: alloc.appliedToUnbilled,
        overpayment: alloc.overpayment,
        forfeitsInterestFree: alloc.forfeitsInterestFree,
        journalEntryId: entryId,
      },
    }),
  ]);

  return {
    settlementId,
    journalEntryId: entryId,
    amount: amountStr,
    ...alloc,
    currency,
  };
}

export async function listCardSettlements(userId: string, cardId: string) {
  return db().cardSettlement.findMany({
    where: { userId, cardId },
    orderBy: { createdAt: "desc" },
  });
}

export type CardRefundScenario = "MERCHANT_REVERSAL" | "ISSUER_CHARGEBACK" | "PARTIAL";

export function validateCardRefund(
  scenario: CardRefundScenario,
  refundAmount: string,
  originalAmount: string,
): { amount: string; creditAccountPrefix: string } {
  const ref = new Decimal(refundAmount);
  const orig = new Decimal(originalAmount);
  if (!ref.isFinite() || ref.lte(0)) {
    throw new HttpError(400, "Refund amount must be positive");
  }
  if (ref.gt(orig)) {
    throw new HttpError(
      400,
      `Refund (${money(ref, 4)}) cannot exceed original purchase (${money(orig, 4)})`,
    );
  }
  if (scenario === "MERCHANT_REVERSAL" && !ref.equals(orig)) {
    throw new HttpError(400, "MERCHANT_REVERSAL must equal original purchase amount");
  }
  const creditAccountPrefix =
    scenario === "ISSUER_CHARGEBACK" ? "ASSET:DISPUTE_RECEIVABLE" : "EXPENSE:CARD_REFUND";
  return { amount: money(ref, 4), creditAccountPrefix };
}

export async function createCardRefund(
  userId: string,
  cardId: string,
  input: {
    originalEntryId: string;
    scenario: CardRefundScenario;
    amount: string;
    originalAmount: string;
    transactionDate: string;
  },
) {
  const card = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!card) throw new HttpError(404, "Credit card not found");

  const { amount, creditAccountPrefix } = validateCardRefund(
    input.scenario,
    input.amount,
    input.originalAmount,
  );

  const entryId = crypto.randomUUID();
  const refundId = crypto.randomUUID();
  const currency = card.currency || "INR";
  const lines = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: `LIABILITY:CARD:${cardId}`,
      amount,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: creditAccountPrefix,
      amount,
      currency,
    },
  ];

  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: `CARD_REFUND_${input.scenario}`,
        sourceId: refundId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
    db().cardRefund.create({
      data: {
        id: refundId,
        userId,
        cardId,
        originalEntryId: input.originalEntryId,
        scenario: input.scenario,
        amount,
        journalEntryId: entryId,
      },
    }),
  ]);

  return { refundId, journalEntryId: entryId, scenario: input.scenario, amount, currency };
}

export async function listCardRefunds(userId: string, cardId: string) {
  return db().cardRefund.findMany({
    where: { userId, cardId },
    orderBy: { createdAt: "desc" },
  });
}

export function computeAvailableLimit(
  creditLimit: string,
  currentBalance: string,
  unbilledAmount: string,
  outstandingEmiPrincipal: string,
): string {
  const avail = new Decimal(creditLimit)
    .sub(new Decimal(currentBalance))
    .sub(new Decimal(unbilledAmount))
    .sub(new Decimal(outstandingEmiPrincipal));
  return money(avail, 4);
}

export function validateCardEmi(input: {
  principal: string;
  interestRate: string;
  tenureMonths: number;
  isNoCost?: boolean;
  subsidyAmount?: string;
}): {
  principal: string;
  interestRate: string;
  subsidyAmount: string;
  monthlyInstallment: string;
} {
  const p = new Decimal(input.principal);
  const r = new Decimal(input.interestRate);
  const sub = new Decimal(input.subsidyAmount ?? "0");
  if (!p.isFinite() || p.lte(0)) throw new HttpError(400, "EMI principal must be positive");
  if (!r.isFinite() || r.lt(0)) throw new HttpError(400, "EMI interestRate cannot be negative");
  if (!Number.isInteger(input.tenureMonths) || input.tenureMonths < 1) {
    throw new HttpError(400, "tenureMonths must be >= 1");
  }
  if (!sub.isFinite() || sub.lt(0)) throw new HttpError(400, "subsidyAmount cannot be negative");
  if (input.isNoCost && sub.lte(0)) {
    throw new HttpError(400, "No-cost EMI requires a positive subsidyAmount");
  }

  const netPrincipal = input.isNoCost ? p.sub(sub) : p;
  const monthlyInstallment = money(netPrincipal.div(input.tenureMonths), 4);
  return {
    principal: money(p, 4),
    interestRate: money(r, 4),
    subsidyAmount: money(sub, 4),
    monthlyInstallment,
  };
}

export async function createCardEmi(
  userId: string,
  cardId: string,
  input: {
    principal: string;
    interestRate: string;
    tenureMonths: number;
    isNoCost?: boolean;
    subsidyAmount?: string;
    transactionDate: string;
  },
) {
  const card = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!card) throw new HttpError(404, "Credit card not found");

  const emi = validateCardEmi(input);
  const entryId = crypto.randomUUID();
  const emiId = crypto.randomUUID();
  const currency = card.currency || "INR";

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
      accountCode: `LIABILITY:CARD:${cardId}:EMI_PRINCIPAL`,
      amount: emi.principal,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: `LIABILITY:CARD:${cardId}`,
      amount: emi.principal,
      currency,
    },
  ];

  if (input.isNoCost && new Decimal(emi.subsidyAmount).gt(0)) {
    lines.push(
      {
        id: crypto.randomUUID(),
        entryId,
        lineNo: 3,
        side: "DEBIT",
        accountCode: `LIABILITY:CARD:${cardId}`,
        amount: emi.subsidyAmount,
        currency,
      },
      {
        id: crypto.randomUUID(),
        entryId,
        lineNo: 4,
        side: "CREDIT",
        accountCode: "INCOME:NO_COST_EMI_SUBSIDY",
        amount: emi.subsidyAmount,
        currency,
      },
    );
  }

  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: input.isNoCost ? "CARD_NO_COST_EMI" : "CARD_EMI",
        sourceId: emiId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
    db().cardEmi.create({
      data: {
        id: emiId,
        userId,
        cardId,
        principal: emi.principal,
        outstandingPrincipal: emi.principal,
        interestRate: emi.interestRate,
        tenureMonths: input.tenureMonths,
        isNoCost: Boolean(input.isNoCost),
        subsidyAmount: emi.subsidyAmount,
        monthlyInstallment: emi.monthlyInstallment,
        journalEntryId: entryId,
      },
    }),
  ]);

  return { emiId, journalEntryId: entryId, ...emi, isNoCost: Boolean(input.isNoCost), currency };
}

export async function listCardEmis(userId: string, cardId: string) {
  return db().cardEmi.findMany({
    where: { userId, cardId },
    orderBy: { createdAt: "desc" },
  });
}

export async function redeemCardRewards(
  userId: string,
  cardId: string,
  input: { amount: string; transactionDate: string },
) {
  const card = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!card) throw new HttpError(404, "Credit card not found");
  const amt = new Decimal(input.amount);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Reward amount must be positive");
  const amountStr = money(amt, 4);
  const currency = card.currency || "INR";
  const entryId = crypto.randomUUID();
  const lines = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: `LIABILITY:CARD:${cardId}`,
      amount: amountStr,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: "INCOME:REWARDS",
      amount: amountStr,
      currency,
    },
  ];
  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "CARD_REWARD_REDEMPTION",
        sourceId: cardId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);
  return { journalEntryId: entryId, amount: amountStr, currency };
}

export async function postCardAnnualFee(
  userId: string,
  cardId: string,
  input: { amount: string; transactionDate: string },
) {
  const card = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!card) throw new HttpError(404, "Credit card not found");
  const amt = new Decimal(input.amount);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Fee amount must be positive");
  const amountStr = money(amt, 4);
  const currency = card.currency || "INR";
  const entryId = crypto.randomUUID();
  const lines = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: "EXPENSE:CARD_ANNUAL_FEE",
      amount: amountStr,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: `LIABILITY:CARD:${cardId}`,
      amount: amountStr,
      currency,
    },
  ];
  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "CARD_ANNUAL_FEE",
        sourceId: cardId,
        entryDate: new Date(input.transactionDate),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);
  return { journalEntryId: entryId, amount: amountStr, currency };
}

export async function createCardAddon(
  userId: string,
  cardId: string,
  input: { holderName: string; last4: string; subLimit?: string },
) {
  const card = await db().creditCard.findFirst({ where: { id: cardId, userId, deleted: false } });
  if (!card) throw new HttpError(404, "Credit card not found");
  return db().cardAddon.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      cardId,
      holderName: input.holderName,
      last4: input.last4,
      subLimit: input.subLimit !== undefined ? money(input.subLimit, 4) : null,
      active: true,
    },
  });
}

export async function listCardAddons(userId: string, cardId: string) {
  return db().cardAddon.findMany({
    where: { userId, cardId, active: true },
    orderBy: { createdAt: "desc" },
  });
}

export async function editCardCycle(
  userId: string,
  cardId: string,
  cycleId: string,
  input: { mad?: string; tad?: string; dueDate?: string },
) {
  const existing = await db().cardCycle.findFirst({
    where: { id: cycleId, userId, cardId, supersededById: null },
  });
  if (!existing) throw new HttpError(404, "Active card cycle not found");

  const nextMad = input.mad ?? existing.mad.toString();
  const nextTad = input.tad ?? existing.tad.toString();
  const { mad, tad } = validateCardCycle(nextMad, nextTad);
  const newId = crypto.randomUUID();

  await db().$transaction([
    db().cardCycle.create({
      data: {
        id: newId,
        userId,
        cardId,
        statementDate: existing.statementDate,
        dueDate: input.dueDate ? new Date(input.dueDate) : existing.dueDate,
        mad,
        tad,
        status: existing.status,
        version: existing.version + 1,
        supersededById: null,
      },
    }),
    db().cardCycle.update({
      where: { id: existing.id },
      data: { supersededById: newId },
    }),
  ]);

  return { id: newId, version: existing.version + 1, mad, tad, supersededCycleId: existing.id };
}
