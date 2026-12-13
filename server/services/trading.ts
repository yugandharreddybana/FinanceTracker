import crypto from "node:crypto";
import { Decimal, money } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export const MIN_TRADE_SCORE = 78;
export const CNC_DP_CHARGE = "15.9300";

export function isNseTradingDay(date: Date, holidayIsoDates: Set<string> = new Set()): boolean {
  const day = date.getUTCDay();
  if (day === 0 || day === 6) return false;
  const iso = date.toISOString().slice(0, 10);
  return !holidayIsoDates.has(iso);
}

export function shouldAutoSquareOffMis(now: Date): boolean {
  // 15:05 IST == 09:35 UTC
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return utcMinutes >= 9 * 60 + 35;
}

export function isOvernightEventTrap(now: Date): boolean {
  // After 15:30 IST (10:00 UTC) cash close blocks new MIS until next open
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return utcMinutes >= 10 * 60;
}

export function computeTradeCharges(
  product: "MIS" | "CNC",
  turnover: string,
  capital: string,
): { brokerage: string; stt: string; dpCharge: string; total: string } {
  const t = new Decimal(turnover);
  const cap = new Decimal(capital);
  if (!t.isFinite() || t.lte(0)) throw new HttpError(400, "Turnover must be positive");
  const brokerage = product === "MIS"
    ? Decimal.min(t.mul("0.0003"), new Decimal("20.0000"))
    : new Decimal("0.0000");
  const stt = product === "MIS" ? t.mul("0.00025") : t.mul("0.001");
  const dpCharge = product === "CNC" ? new Decimal(CNC_DP_CHARGE) : new Decimal("0.0000");
  const total = brokerage.add(stt).add(dpCharge);

  if (product === "CNC" && cap.lte(dpCharge)) {
    throw new HttpError(400, "CNC plan refused: stated capital cannot clear DP charges");
  }

  return {
    brokerage: money(brokerage, 4),
    stt: money(stt, 4),
    dpCharge: money(dpCharge, 4),
    total: money(total, 4),
  };
}

export async function createTradePlan(
  userId: string,
  input: {
    symbol: string;
    product: "MIS" | "CNC";
    entryPrice: string;
    target1: string;
    target2: string;
    target3: string;
    stopLoss: string;
    score: number;
    capital: string;
  },
) {
  if (input.score < MIN_TRADE_SCORE) {
    throw new HttpError(400, `Trade plan refused: score ${input.score} is below ${MIN_TRADE_SCORE}`);
  }
  const charges = computeTradeCharges(input.product, input.entryPrice, input.capital);
  const id = crypto.randomUUID();
  const plan = await db().tradePlan.create({
    data: {
      id,
      userId,
      symbol: input.symbol.toUpperCase(),
      product: input.product,
      entryPrice: money(input.entryPrice, 4),
      target1: money(input.target1, 4),
      target2: money(input.target2, 4),
      target3: money(input.target3, 4),
      stopLoss: money(input.stopLoss, 4),
      score: input.score,
      status: "SHADOW",
    },
  });
  await db().tradeCharge.create({
    data: {
      id: crypto.randomUUID(),
      tradeId: id,
      ...charges,
    },
  });
  return { plan, charges };
}

export async function listTradePlans(userId: string) {
  return db().tradePlan.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
}

export async function promoteTradePlanToHitl(
  userId: string,
  tradeId: string,
  nseTradingDaysObserved: number,
) {
  if (nseTradingDaysObserved < 20) {
    throw new HttpError(400, "Live promotion requires at least 20 NSE trading days in SHADOW");
  }
  const plan = await db().tradePlan.findFirst({ where: { id: tradeId, userId } });
  if (!plan) throw new HttpError(404, "Trade plan not found");
  const approvalId = crypto.randomUUID();
  await db().$transaction([
    db().hitlActionQueue.create({
      data: {
        id: approvalId,
        userId,
        checkpoint: "TRADE_EXECUTION",
        riskTier: 2,
        status: "PROPOSED",
        title: `Promote ${plan.symbol} (${plan.product}) to LIVE`,
        diffJson: {},
        proposalJson: { tradeId, symbol: plan.symbol, product: plan.product, score: plan.score },
      },
    }),
    db().tradePlan.update({
      where: { id: tradeId },
      data: { status: "PENDING_HITL" },
    }),
  ]);
  return { tradeId, approvalId, status: "PENDING_HITL" };
}
