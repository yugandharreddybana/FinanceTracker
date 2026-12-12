import { Decimal, money } from "../../shared/money.js";
import { db } from "../lib/prisma.js";
import { addMonthsUtc, formatIsoDate, todayUtc } from "../lib/dates.js";
import { createTransaction } from "../services/ledger.js";

let started = false;
let lastRecurringDay = "";
let lastBudgetHour = "";
let lastPriceSlot = "";

function nextDue(frequency: string | null, from: Date): Date {
  const freq = (frequency || "MONTHLY").toUpperCase();
  const next = new Date(from.getTime());
  if (freq === "WEEKLY") next.setUTCDate(next.getUTCDate() + 7);
  else if (freq === "BI_WEEKLY" || freq === "BIWEEKLY") next.setUTCDate(next.getUTCDate() + 14);
  else if (freq === "QUARTERLY") next.setUTCMonth(next.getUTCMonth() + 3);
  else if (freq === "ANNUAL" || freq === "YEARLY") next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

export async function runRecurringPayments(today = todayUtc()): Promise<number> {
  const due = await db().recurringPayment.findMany({
    where: { deleted: false, status: { not: "CANCELLED" }, dueDate: { lte: today } },
  });
  let fired = 0;
  for (const payment of due) {
    try {
      const day = formatIsoDate(today) || "";
      const created = await createTransaction(
        payment.userId,
        {
          merchant: payment.name,
          amount: payment.amount.toString(),
          category: payment.category || "",
          type: "expense",
          status: "CLEARED",
          account: payment.paymentMethod || undefined,
          currency: payment.currency || "INR",
          date: day,
        },
        `rec-${payment.id}-${day}`,
      );
      const history = Array.isArray(payment.history) ? [...payment.history] : [];
      history.push({ date: day, amount: money(payment.amount.toString(), 4), status: "PAID" });
      await db().recurringPayment.update({
        where: { id: payment.id },
        data: {
          history,
          dueDate: nextDue(payment.frequency, payment.dueDate || today),
          retryCount: 0,
          status: "Active",
        },
      });
      if (created.id) fired += 1;
    } catch (error) {
      console.error("[recurring] failed", payment.id, error);
    }
  }
  return fired;
}

export async function runBudgetRollover(now = new Date()): Promise<number> {
  const profiles = await db().userProfile.findMany();
  let rolled = 0;
  for (const profile of profiles) {
    let zone = "UTC";
    try {
      Intl.DateTimeFormat(undefined, { timeZone: profile.timezone || "UTC" });
      zone = profile.timezone || "UTC";
    } catch {
      zone = "UTC";
    }
    const local = new Date(now.toLocaleString("en-US", { timeZone: zone }));
    if (local.getDate() !== 1 || local.getHours() !== 0) continue;
    const start = new Date(Date.UTC(local.getFullYear(), local.getMonth(), 1));
    const end = addMonthsUtc(start, 1);
    end.setUTCDate(end.getUTCDate() - 1);
    const budgets = await db().budget.findMany({
      where: { userId: profile.id, deleted: false, periodType: "MONTHLY" },
    });
    for (const budget of budgets) {
      if (budget.periodStart && budget.periodStart.getTime() === start.getTime()) continue;
      const spent = new Decimal(budget.spent?.toString() || "0");
      const limit = new Decimal(budget.budgetLimit?.toString() || "0");
      const unspent = Decimal.max(limit.sub(spent), 0);
      await db().budget.update({
        where: { id: budget.id },
        data: {
          rolloverAmount: budget.rolloverEnabled ? money(unspent, 4) : budget.rolloverAmount,
          spent: "0.0000",
          periodStart: start,
          periodEnd: end,
        },
      });
      rolled += 1;
    }
  }
  return rolled;
}

export async function refreshInvestmentPrices(): Promise<void> {
  const apiKey = process.env.ALPHA_VANTAGE_API_KEY;
  if (!apiKey || apiKey.startsWith("your")) return;
  const symbols = [...new Set((await db().investment.findMany({ where: { deleted: false }, select: { symbol: true } })).map((row) => row.symbol))];
  for (const symbol of symbols) {
    if (!/^[A-Z0-9.\-]{1,12}$/i.test(symbol)) continue;
    try {
      const response = await fetch(`https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`);
      const body = await response.json() as { "Global Quote"?: Record<string, string> };
      const price = body["Global Quote"]?.["05. price"];
      if (!price) continue;
      await db().investment.updateMany({
        where: { symbol, deleted: false, currency: { not: null } },
        data: { currentPrice: money(price, 4), lastUpdated: new Date() },
      });
    } catch (error) {
      console.error("[prices] failed", symbol, error);
    }
  }
}

export function startSchedulers(): void {
  if (started || process.env.ENABLE_JOBS === "false") return;
  started = true;
  setInterval(() => {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (now.getUTCHours() === 0 && now.getUTCMinutes() === 1 && lastRecurringDay !== day) {
      lastRecurringDay = day;
      runRecurringPayments().catch((error) => console.error("[recurring]", error));
    }
    const hourKey = now.toISOString().slice(0, 13);
    if (now.getUTCMinutes() === 0 && lastBudgetHour !== hourKey) {
      lastBudgetHour = hourKey;
      runBudgetRollover().catch((error) => console.error("[rollover]", error));
    }
    const weekday = now.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && now.getUTCHours() === 21 && now.getUTCMinutes() === 0 && lastPriceSlot !== hourKey) {
      lastPriceSlot = hourKey;
      refreshInvestmentPrices().catch((error) => console.error("[prices]", error));
    }
  }, 60_000).unref();
}
