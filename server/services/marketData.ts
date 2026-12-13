import crypto from "node:crypto";
import { Decimal } from "../../shared/money.js";
import { HttpError } from "../lib/http.js";
import { db } from "../lib/prisma.js";

export interface AmfiNavRecord {
  schemeCode: string;
  schemeName: string;
  nav: string;
  asOfDate: Date;
}

export function parseAmfiNavLine(line: string): AmfiNavRecord | null {
  const parts = line.split(";").map((p) => p.trim());
  if (parts.length < 6) return null;
  const [schemeCode, , , schemeName, navRaw, dateRaw] = parts;
  if (!/^\d{4,10}$/.test(schemeCode)) return null;
  const dec = new Decimal(navRaw);
  if (!dec.isFinite() || dec.lte(0)) return null;
  const parsedDate = new Date(dateRaw);
  if (Number.isNaN(parsedDate.getTime())) return null;
  return {
    schemeCode,
    schemeName: schemeName || `Scheme ${schemeCode}`,
    nav: dec.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6),
    asOfDate: parsedDate,
  };
}

export function isPriceStale(
  asOfDate: Date,
  now: Date = new Date(),
  maxAgeHours: number = 24,
): boolean {
  return now.getTime() - asOfDate.getTime() > maxAgeHours * 60 * 60 * 1000;
}

export function needsKiteMorningReauth(lastAuthAt: Date | null, now: Date = new Date()): boolean {
  if (!lastAuthAt) return true;
  // Kite tokens expire daily at 06:00 IST (00:30 UTC)
  const utcReset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 30, 0, 0));
  const lastReset = now >= utcReset ? utcReset : new Date(utcReset.getTime() - 24 * 60 * 60 * 1000);
  return lastAuthAt < lastReset;
}

export async function upsertInstrumentPrice(input: {
  symbol: string;
  source: "AMFI" | "KITE" | "ALPHAVANTAGE";
  nav: string;
  currency?: string;
  asOfDate: Date;
}) {
  const dec = new Decimal(input.nav);
  if (!dec.isFinite() || dec.lte(0)) throw new HttpError(400, "NAV/price must be positive");
  const navStr = dec.toDecimalPlaces(6, Decimal.ROUND_HALF_EVEN).toFixed(6);
  const symbol = input.symbol.toUpperCase();
  return db().instrumentPrice.upsert({
    where: {
      symbol_source_asOfDate: {
        symbol,
        source: input.source,
        asOfDate: input.asOfDate,
      },
    },
    update: { nav: navStr },
    create: {
      id: crypto.randomUUID(),
      symbol,
      source: input.source,
      nav: navStr,
      currency: (input.currency || "INR").toUpperCase(),
      asOfDate: input.asOfDate,
    },
  });
}

export async function getLatestInstrumentPrice(symbol: string) {
  const row = await db().instrumentPrice.findFirst({
    where: { symbol: symbol.toUpperCase() },
    orderBy: { asOfDate: "desc" },
  });
  if (!row) return null;
  return {
    symbol: row.symbol,
    source: row.source,
    nav: row.nav.toString(),
    currency: row.currency,
    asOfDate: row.asOfDate.toISOString(),
    stale: isPriceStale(row.asOfDate),
  };
}
