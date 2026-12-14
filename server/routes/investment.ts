import { Router } from "express";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import { Decimal, money } from "../../shared/money.js";
import { authMiddleware } from "../middleware/auth.js";
import { asyncHandler, HttpError, requireUser } from "../lib/http.js";
import * as marketData from "../services/marketData.js";
import * as invModule from "../services/investmentsModule.js";

const router = Router();
router.use(authMiddleware);
router.use(rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === "production" ? 30 : 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please slow down" },
}));

const CATALOG: Record<string, { price: string; change: string }> = {
  RELIANCE: { price: "2921.4500", change: "1.200000" },
  TCS: { price: "3712.8000", change: "-0.500000" },
  INFY: { price: "1689.3000", change: "0.800000" },
  HDFCBANK: { price: "1723.5500", change: "1.500000" },
  ICICIBANK: { price: "1301.2000", change: "-1.100000" },
  WIPRO: { price: "293.7500", change: "0.600000" },
  TATAMOTORS: { price: "913.6000", change: "2.300000" },
  BAJFINANCE: { price: "6812.4000", change: "-0.900000" },
  SBIN: { price: "782.1500", change: "1.800000" },
  AXISBANK: { price: "1098.9000", change: "0.400000" },
  KOTAKBANK: { price: "1756.7000", change: "-0.300000" },
  MARUTI: { price: "11842.3000", change: "1.100000" },
  SUNPHARMA: { price: "1612.4500", change: "0.700000" },
  HCLTECH: { price: "1823.6000", change: "-0.600000" },
  LT: { price: "3789.2000", change: "1.400000" },
  TATASTEEL: { price: "154.3000", change: "2.100000" },
  ITC: { price: "455.6000", change: "0.900000" },
  NIFTYBEES: { price: "248.4000", change: "0.500000" },
  BANKBEES: { price: "521.3000", change: "1.000000" },
};

function jitter(symbol: string, base: string): string {
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) hash = (hash * 31 + symbol.charCodeAt(i)) | 0;
  const unit = new Decimal(Math.abs(hash % 1001)).div(1000).minus("0.5").mul(2);
  const delta = new Decimal(base).mul(unit).mul("0.002");
  const next = new Decimal(base).add(delta);
  return money(next.isNegative() ? "0" : next, 4);
}

router.get("/stock/:symbol", asyncHandler(async (req, res) => {
  const symbol = String(req.params.symbol || "");
  if (!/^[A-Za-z0-9]{1,20}$/.test(symbol)) throw new HttpError(400, "Invalid symbol format");
  const upper = symbol.toUpperCase();
  const apiKey = process.env.ALPHA_VANTAGE_API_KEY;
  if (!apiKey || apiKey.startsWith("your")) {
    if (process.env.NODE_ENV === "production") {
      throw new HttpError(503, "Market data is not configured");
    }
    const row = CATALOG[upper];
    if (!row) throw new HttpError(404, "Stock not found. Configure ALPHA_VANTAGE_API_KEY for live prices.");
    res.json({
      symbol: upper,
      price: process.env.INVESTMENT_MOCK_JITTER === "random" ? money(new Decimal(row.price).mul(new Decimal(crypto.randomInt(999, 1001)).div(1000)), 4) : jitter(upper, row.price),
      change24h: row.change,
      lastUpdated: new Date().toISOString(),
      currency: "INR",
      source: "catalog",
    });
    return;
  }
  const response = await fetch(`https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(upper)}&apikey=${encodeURIComponent(apiKey)}`);
  const data = await response.json() as { Note?: string; "Global Quote"?: Record<string, string> };
  if (data.Note) throw new HttpError(429, "API rate limit reached. Please try again later.");
  const quote = data["Global Quote"];
  const price = quote?.["05. price"];
  if (!price) throw new HttpError(404, "Stock not found");
  const change = (quote?.["10. change percent"] || "0").replace("%", "");
  res.json({
    symbol: quote?.["01. symbol"] || upper,
    price: money(price, 4),
    change24h: money(change, 6),
    lastUpdated: new Date().toISOString(),
    currency: "USD",
    source: "alphavantage",
  });
}));

router.get("/nav/:schemeCode", asyncHandler(async (req, res) => {
  const schemeCode = String(req.params.schemeCode || "");
  if (!/^\d{4,10}$/.test(schemeCode)) throw new HttpError(400, "Invalid AMFI scheme code");
  const latest = await marketData.getLatestInstrumentPrice(schemeCode);
  if (!latest) {
    if (process.env.NODE_ENV === "production") {
      throw new HttpError(503, "Market data is not configured");
    }
    throw new HttpError(404, "NAV not found");
  }
  res.json(latest);
}));

router.post("/prices/refresh", asyncHandler(async (req, res) => {
  const symbol = String(req.body?.symbol || "").toUpperCase();
  const source = (String(req.body?.source || "AMFI").toUpperCase()) as "AMFI" | "KITE" | "ALPHAVANTAGE";
  const nav = String(req.body?.nav || "");
  const asOfDate = req.body?.asOfDate ? new Date(String(req.body.asOfDate)) : new Date();
  if (!symbol || !nav) throw new HttpError(400, "symbol and nav are required");
  const saved = await marketData.upsertInstrumentPrice({ symbol, source, nav, asOfDate });
  res.status(201).json(saved);
}));

router.get("/lots", asyncHandler(async (req, res) => {
  const symbol = typeof req.query.symbol === "string" ? req.query.symbol : undefined;
  res.json(await invModule.listTaxLots(requireUser(req).uid, symbol));
}));

router.post("/lots", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { symbol, acquiredAt, quantity, costPerUnit, currency } = req.body || {};
  res.status(201).json(await invModule.createTaxLot(user.uid, { symbol, acquiredAt, quantity, costPerUnit, currency }));
}));

router.post("/lots/dispose", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { symbol, quantity, sellPricePerUnit, disposedAt } = req.body || {};
  res.status(201).json(await invModule.disposeTaxLots(user.uid, { symbol, quantity, sellPricePerUnit, disposedAt }));
}));

router.post("/corporate-actions", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { symbol, actionType, ratio, effectiveAt } = req.body || {};
  res.status(201).json(await invModule.applyCorporateAction(user.uid, { symbol, actionType, ratio, effectiveAt }));
}));

router.post("/dividends", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { accountId, symbol, amount, receivedAt, currency } = req.body || {};
  res.status(201).json(await invModule.postDividend(user.uid, { accountId, symbol, amount, receivedAt, currency }));
}));

router.post("/mf-switch", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { sourceScheme, targetScheme, amount, sourceNav, targetNav, executedAt } = req.body || {};
  res.status(201).json(await invModule.executeMfSwitch(user.uid, { sourceScheme, targetScheme, amount, sourceNav, targetNav, executedAt }));
}));

router.get("/mf-orders", asyncHandler(async (req, res) => {
  res.json(await invModule.listMfOrders(requireUser(req).uid));
}));

router.post("/mf-orders", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { orderType, sourceScheme, targetScheme, amount, cadence, executedAt } = req.body || {};
  res.status(201).json(await invModule.createMfScheduledOrder(user.uid, { orderType, sourceScheme, targetScheme, amount, cadence, executedAt }));
}));

router.post("/settlements", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { symbol, quantity, tradeDate } = req.body || {};
  res.status(201).json(await invModule.createSettlementInstruction(user.uid, { symbol, quantity, tradeDate }));
}));

router.post("/settlements/:id/settle", asyncHandler(async (req, res) => {
  res.json(await invModule.settleInstruction(requireUser(req).uid, String(req.params.id || "")));
}));

router.get("/pledges", asyncHandler(async (req, res) => {
  const symbol = typeof req.query.symbol === "string" ? req.query.symbol : undefined;
  res.json(await invModule.listPledges(requireUser(req).uid, symbol));
}));

router.post("/pledges", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { symbol, quantity, lender } = req.body || {};
  res.status(201).json(await invModule.createPledge(user.uid, { symbol, quantity, lender }));
}));

router.post("/analytics/xirr", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const cashflows: Array<{ date: Date; amount: number }> = Array.isArray(req.body?.cashflows)
    ? req.body.cashflows.map((c: { date: string; amount: number }) => ({
        date: new Date(c.date),
        amount: Number(c.amount),
      }))
    : [];
  const xirrPct = invModule.computeXirr(cashflows);
  const calculationRunId = await invModule.recordAnalyticsRun(user.uid, "xirr", "xirr_newton_raphson_v1", {
    cashflows: cashflows.map((row) => ({ date: row.date.toISOString(), amount: row.amount })),
    xirrPct,
  });
  res.json({ xirrPct, calculationRunId });
}));

router.post("/analytics/overlap", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const a = Array.isArray(req.body?.holdingsA) ? req.body.holdingsA : [];
  const b = Array.isArray(req.body?.holdingsB) ? req.body.holdingsB : [];
  const overlapPct = invModule.computeMfOverlap(a, b);
  const calculationRunId = await invModule.recordAnalyticsRun(user.uid, "mf_overlap", "mf_overlap_jaccard_v1", {
    holdingsA: a,
    holdingsB: b,
    overlapPct,
  });
  res.json({ overlapPct, calculationRunId });
}));

router.post("/analytics/sip-stepup", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const { monthlySip, annualStepUpPct, annualReturnPct, years } = req.body || {};
  const projectedCorpus = invModule.computeSipStepUp(
    String(monthlySip || "0"),
    String(annualStepUpPct || "0"),
    String(annualReturnPct || "0"),
    Number(years || 1),
  );
  const calculationRunId = await invModule.recordAnalyticsRun(user.uid, "sip_stepup", "sip_stepup_v1", {
    monthlySip: String(monthlySip || "0"),
    annualStepUpPct: String(annualStepUpPct || "0"),
    annualReturnPct: String(annualReturnPct || "0"),
    years: Number(years || 1),
    projectedCorpus,
  });
  res.json({ projectedCorpus, calculationRunId });
}));

export const investmentRouter = router;
