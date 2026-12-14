import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export interface FifoLotInput {
  id: string;
  openQuantity: string;
  costPerUnit: string;
}

export function allocateFifoDisposal(
  lots: FifoLotInput[],
  disposeQty: string,
  sellPricePerUnit: string,
): Array<{
  lotId: string;
  consumedQty: string;
  remainingQty: string;
  costBasis: string;
  proceeds: string;
  realizedPnl: string;
}> {
  let rem = new Decimal(disposeQty);
  const sellPrice = new Decimal(sellPricePerUnit);
  if (!rem.isFinite() || rem.lte(0)) throw new HttpError(400, "disposeQty must be positive");
  if (!sellPrice.isFinite() || sellPrice.lt(0)) throw new HttpError(400, "sellPricePerUnit cannot be negative");

  const totalOpen = lots.reduce((acc, l) => acc.add(new Decimal(l.openQuantity)), new Decimal("0"));
  if (rem.gt(totalOpen)) {
    throw new HttpError(400, `Insufficient open quantity (${totalOpen.toFixed(6)}) for disposal (${rem.toFixed(6)})`);
  }

  const allocations = [];
  for (const lot of lots) {
    if (rem.lte(0)) break;
    const open = new Decimal(lot.openQuantity);
    if (open.lte(0)) continue;
    const consumed = Decimal.min(rem, open);
    const remaining = open.sub(consumed);
    const costBasis = consumed.mul(new Decimal(lot.costPerUnit)).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
    const proceeds = consumed.mul(sellPrice).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
    const realizedPnl = proceeds.sub(costBasis);

    allocations.push({
      lotId: lot.id,
      consumedQty: consumed.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6),
      remainingQty: remaining.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6),
      costBasis: money(costBasis, 4),
      proceeds: money(proceeds, 4),
      realizedPnl: money(realizedPnl, 4),
    });
    rem = rem.sub(consumed);
  }
  return allocations;
}

export function applyCorporateActionRatio(
  openQty: string,
  costPerUnit: string,
  ratio: string,
): { newQty: string; newCostPerUnit: string } {
  const q = new Decimal(openQty);
  const c = new Decimal(costPerUnit);
  const r = new Decimal(ratio);
  if (!r.isFinite() || r.lte(0)) throw new HttpError(400, "Corporate action ratio must be positive");
  const newQty = q.mul(r).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6);
  const newCost = c.div(r).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN);
  return { newQty, newCostPerUnit: money(newCost, 4) };
}

export async function createTaxLot(
  userId: string,
  input: { symbol: string; acquiredAt: string; quantity: string; costPerUnit: string; currency?: string },
) {
  const qty = new Decimal(input.quantity).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6);
  return db().taxLot.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      symbol: input.symbol.toUpperCase(),
      acquiredAt: new Date(input.acquiredAt),
      quantity: qty,
      openQuantity: qty,
      costPerUnit: money(input.costPerUnit, 4),
      currency: (input.currency || "INR").toUpperCase(),
      status: "OPEN",
    },
  });
}

export async function listTaxLots(userId: string, symbol?: string) {
  return db().taxLot.findMany({
    where: { userId, ...(symbol ? { symbol: symbol.toUpperCase() } : {}) },
    orderBy: { acquiredAt: "asc" },
  });
}

export async function disposeTaxLots(
  userId: string,
  input: { symbol: string; quantity: string; sellPricePerUnit: string; disposedAt: string },
) {
  const symbol = input.symbol.toUpperCase();
  const openLots = await db().taxLot.findMany({
    where: { userId, symbol, status: "OPEN" },
    orderBy: { acquiredAt: "asc" },
  });
  const [activePledges, pendingSettlements] = await Promise.all([
    db().pledge.findMany({ where: { userId, symbol, status: "ACTIVE" } }),
    db().settlementInstruction.findMany({ where: { userId, symbol, status: "PENDING_SETTLEMENT" } }),
  ]);
  const totalOpen = openLots.reduce(
    (sum, lot) => sum.add(new Decimal(lot.openQuantity.toString())),
    new Decimal(0),
  );
  const pledged = activePledges.reduce(
    (sum, pledge) => sum.add(new Decimal(pledge.quantity.toString())),
    new Decimal(0),
  );
  const pending = pendingSettlements.reduce(
    (sum, instruction) => sum.add(new Decimal(instruction.quantity.toString())),
    new Decimal(0),
  );
  validateSellableQuantity(
    totalOpen.toFixed(6),
    pending.toFixed(6),
    pledged.toFixed(6),
    input.quantity,
  );
  const allocations = allocateFifoDisposal(
    openLots.map((l) => ({
      id: l.id,
      openQuantity: l.openQuantity.toString(),
      costPerUnit: l.costPerUnit.toString(),
    })),
    input.quantity,
    input.sellPricePerUnit,
  );

  const disposedAt = new Date(input.disposedAt);
  await db().$transaction(async (tx) => {
    for (const a of allocations) {
      await tx.taxLot.update({
        where: { id: a.lotId },
        data: {
          openQuantity: a.remainingQty,
          status: new Decimal(a.remainingQty).isZero() ? "CLOSED" : "OPEN",
        },
      });
      await tx.lotDisposal.create({
        data: {
          id: crypto.randomUUID(),
          userId,
          lotId: a.lotId,
          symbol,
          quantity: a.consumedQty,
          proceeds: a.proceeds,
          costBasis: a.costBasis,
          realizedPnl: a.realizedPnl,
          disposedAt,
        },
      });
    }
  });

  return { symbol, allocations };
}

export async function applyCorporateAction(
  userId: string,
  input: { symbol: string; actionType: "BONUS" | "SPLIT" | "MERGER"; ratio: string; effectiveAt: string },
) {
  const symbol = input.symbol.toUpperCase();
  const openLots = await db().taxLot.findMany({
    where: { userId, symbol, status: "OPEN" },
  });
  const actionId = crypto.randomUUID();
  await db().$transaction(async (tx) => {
    await tx.corporateAction.create({
      data: {
        id: actionId,
        userId,
        symbol,
        actionType: input.actionType,
        ratio: new Decimal(input.ratio).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6),
        effectiveAt: new Date(input.effectiveAt),
      },
    });
    for (const lot of openLots) {
      const { newQty, newCostPerUnit } = applyCorporateActionRatio(
        lot.openQuantity.toString(),
        lot.costPerUnit.toString(),
        input.ratio,
      );
      await tx.taxLot.update({
        where: { id: lot.id },
        data: { openQuantity: newQty, costPerUnit: newCostPerUnit },
      });
    }
  });
  return { actionId, symbol, updatedLots: openLots.length };
}

export function computeSwitchUnits(amount: string, targetNav: string): string {
  const amt = new Decimal(amount);
  const nav = new Decimal(targetNav);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Switch amount must be positive");
  if (!nav.isFinite() || nav.lte(0)) throw new HttpError(400, "Target NAV must be positive");
  return amt.div(nav).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6);
}

export async function postDividend(
  userId: string,
  input: { accountId: string; symbol: string; amount: string; receivedAt: string; currency?: string },
) {
  const amt = new Decimal(input.amount);
  if (!amt.isFinite() || amt.lte(0)) throw new HttpError(400, "Dividend amount must be positive");
  const amountStr = money(amt, 4);
  const currency = (input.currency || "INR").toUpperCase();
  const entryId = crypto.randomUUID();
  const lines = [
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 1,
      side: "DEBIT",
      accountCode: `ASSET:${input.accountId}`,
      amount: amountStr,
      currency,
    },
    {
      id: crypto.randomUUID(),
      entryId,
      lineNo: 2,
      side: "CREDIT",
      accountCode: `INCOME:DIVIDEND:${input.symbol.toUpperCase()}`,
      amount: amountStr,
      currency,
    },
  ];
  await db().$transaction([
    db().journalEntry.create({
      data: {
        id: entryId,
        userId,
        sourceType: "INVESTMENT_DIVIDEND",
        sourceId: entryId,
        entryDate: new Date(input.receivedAt),
        currency,
        contentSha256: crypto.createHash("sha256").update(JSON.stringify(lines)).digest("hex"),
      },
    }),
    db().journalLine.createMany({ data: lines }),
  ]);
  return { journalEntryId: entryId, symbol: input.symbol.toUpperCase(), amount: amountStr, currency };
}

export async function executeMfSwitch(
  userId: string,
  input: {
    sourceScheme: string;
    targetScheme: string;
    amount: string;
    sourceNav: string;
    targetNav: string;
    executedAt: string;
  },
) {
  const sourceUnits = computeSwitchUnits(input.amount, input.sourceNav);
  const targetUnits = computeSwitchUnits(input.amount, input.targetNav);
  const disposal = await disposeTaxLots(userId, {
    symbol: input.sourceScheme,
    quantity: sourceUnits,
    sellPricePerUnit: input.sourceNav,
    disposedAt: input.executedAt,
  });
  const newLot = await createTaxLot(userId, {
    symbol: input.targetScheme,
    acquiredAt: input.executedAt,
    quantity: targetUnits,
    costPerUnit: input.targetNav,
  });
  const order = await db().mfOrder.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      orderType: "SWITCH",
      sourceScheme: input.sourceScheme.toUpperCase(),
      targetScheme: input.targetScheme.toUpperCase(),
      amount: money(input.amount, 4),
      nav: new Decimal(input.targetNav).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6),
      status: "EXECUTED",
      executedAt: new Date(input.executedAt),
    },
  });
  return { order, disposal, newLot };
}

export async function createMfScheduledOrder(
  userId: string,
  input: {
    orderType: "STP" | "SWP";
    sourceScheme: string;
    targetScheme?: string;
    amount: string;
    cadence: string;
    executedAt: string;
  },
) {
  return db().mfOrder.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      orderType: input.orderType,
      sourceScheme: input.sourceScheme.toUpperCase(),
      targetScheme: input.targetScheme ? input.targetScheme.toUpperCase() : null,
      amount: money(input.amount, 4),
      cadence: input.cadence.toUpperCase(),
      status: "ACTIVE",
      executedAt: new Date(input.executedAt),
    },
  });
}

export async function listMfOrders(userId: string) {
  return db().mfOrder.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
}

export function validateSellableQuantity(
  totalOpenQty: string,
  pendingSettlementQty: string,
  pledgedQty: string,
  requestedSellQty: string,
): string {
  const total = new Decimal(totalOpenQty);
  const pending = new Decimal(pendingSettlementQty);
  const pledged = new Decimal(pledgedQty);
  const req = new Decimal(requestedSellQty);
  if (!req.isFinite() || req.lte(0)) throw new HttpError(400, "Sell quantity must be positive");
  const sellable = total.sub(pending).sub(pledged);
  if (req.gt(sellable)) {
    throw new HttpError(
      400,
      `Sell quantity (${req.toFixed(6)}) exceeds free sellable quantity (${sellable.toFixed(6)}; pledged/pending excluded)`,
    );
  }
  return sellable.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6);
}

export async function createSettlementInstruction(
  userId: string,
  input: { symbol: string; quantity: string; tradeDate: string },
) {
  const tradeDate = new Date(input.tradeDate);
  const settleDate = new Date(tradeDate.getTime() + 24 * 60 * 60 * 1000);
  const qty = new Decimal(input.quantity).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6);
  return db().settlementInstruction.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      symbol: input.symbol.toUpperCase(),
      quantity: qty,
      tradeDate,
      settleDate,
      status: "PENDING_SETTLEMENT",
    },
  });
}

export async function settleInstruction(userId: string, id: string) {
  const row = await db().settlementInstruction.findFirst({ where: { id, userId } });
  if (!row) throw new HttpError(404, "Settlement instruction not found");
  return db().settlementInstruction.update({
    where: { id },
    data: { status: "SETTLED" },
  });
}

export async function createPledge(
  userId: string,
  input: { symbol: string; quantity: string; lender: string },
) {
  const qty = new Decimal(input.quantity).toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6);
  return db().pledge.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      symbol: input.symbol.toUpperCase(),
      quantity: qty,
      lender: input.lender,
      status: "ACTIVE",
    },
  });
}

export async function listPledges(userId: string, symbol?: string) {
  return db().pledge.findMany({
    where: { userId, status: "ACTIVE", ...(symbol ? { symbol: symbol.toUpperCase() } : {}) },
    orderBy: { createdAt: "desc" },
  });
}

export async function recordAnalyticsRun(
  userId: string,
  domain: string,
  formulaVersion: string,
  resultJson: Record<string, unknown>,
): Promise<string> {
  const id = `calc_${domain}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  await db().calculationRun.create({
    data: {
      id,
      domain,
      formulaVersion,
      resultJson: { userId, formulaVersion, ...resultJson } as Prisma.InputJsonValue,
    },
  });
  return id;
}

export function computeXirr(cashflows: Array<{ date: Date; amount: number }>): string {
  if (cashflows.length < 2) throw new HttpError(400, "At least 2 cashflows required for XIRR");
  const t0 = cashflows[0].date.getTime();
  const days = cashflows.map((c) => (c.date.getTime() - t0) / (1000 * 60 * 60 * 24 * 365));
  let rate = 0.1;
  for (let iter = 0; iter < 100; iter++) {
    let f = 0;
    let df = 0;
    for (let i = 0; i < cashflows.length; i++) {
      const denom = Math.pow(1 + rate, days[i]);
      f += cashflows[i].amount / denom;
      df -= (days[i] * cashflows[i].amount) / (denom * (1 + rate));
    }
    if (Math.abs(f) < 1e-9) break;
    if (Math.abs(df) < 1e-12) break;
    const next = rate - f / df;
    if (next <= -0.9999) break;
    rate = next;
  }
  return new Decimal(rate * 100).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN).toFixed(4);
}

export function computeMfOverlap(holdingsA: string[], holdingsB: string[]): string {
  const setA = new Set(holdingsA.map((s) => s.trim().toUpperCase()).filter(Boolean));
  const setB = new Set(holdingsB.map((s) => s.trim().toUpperCase()).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return "0.0000";
  let intersection = 0;
  for (const s of setA) if (setB.has(s)) intersection++;
  const union = new Set([...setA, ...setB]).size;
  return new Decimal(intersection).div(union).mul(100).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN).toFixed(4);
}

export function computeSipStepUp(
  monthlySip: string,
  annualStepUpPct: string,
  annualReturnPct: string,
  years: number,
): string {
  let sip = new Decimal(monthlySip);
  const stepUp = new Decimal(annualStepUpPct).div(100);
  const monthlyRate = new Decimal(annualReturnPct).div(100).div(12);
  let corpus = new Decimal("0");
  for (let y = 0; y < years; y++) {
    for (let m = 0; m < 12; m++) {
      corpus = corpus.add(sip).mul(new Decimal("1").add(monthlyRate));
    }
    sip = sip.mul(new Decimal("1").add(stepUp));
  }
  return money(corpus, 4);
}
