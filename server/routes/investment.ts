import { Router } from "express";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import { Decimal, money } from "../../shared/money.js";
import { authMiddleware } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../lib/http.js";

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

export const investmentRouter = router;
