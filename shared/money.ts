import { Decimal } from "decimal.js";

// Banker's rounding matches the Java BigDecimal HALF_EVEN money path from Sub-Phase 1.1.
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });

export { Decimal };

export type MoneyScale = 2 | 4 | 6;

export function D(value: string | Decimal): Decimal {
  if (value instanceof Decimal) return value;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("decimal value must be a string");
  }
  const parsed = new Decimal(value.trim());
  if (!parsed.isFinite()) throw new Error("decimal value must be finite");
  return parsed;
}

export function money(value: string | Decimal, scale: MoneyScale | number = 4): string {
  return D(value).toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN).toFixed(scale);
}

/** Scale a decimal string, Decimal, or finite JSON number. Empty and non-finite values become zero. */
export function moneyFrom(
  value: string | number | Decimal | null | undefined,
  scale: MoneyScale | number = 4,
): string {
  if (value instanceof Decimal) return money(value, scale);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return money('0', scale);
    return money(new Decimal(value), scale);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return money('0', scale);
    return money(trimmed, scale);
  }
  return money('0', scale);
}

export function add(a: string, b: string, scale = 4): string {
  return money(D(a).add(D(b)), scale);
}

export function sub(a: string, b: string, scale = 4): string {
  return money(D(a).sub(D(b)), scale);
}

export function mul(a: string, b: string, scale = 4): string {
  return money(D(a).mul(D(b)), scale);
}

export function div(a: string, b: string, scale = 4): string {
  const divisor = D(b);
  if (divisor.isZero()) throw new Error("division by zero");
  return money(D(a).div(divisor), scale);
}

export function abs(value: string, scale = 4): string {
  return money(D(value).abs(), scale);
}

export function cmp(a: string, b: string): number {
  return D(a).cmp(D(b));
}

export function max(a: string, b: string, scale = 4): string {
  return money(Decimal.max(D(a), D(b)), scale);
}

export function min(a: string, b: string, scale = 4): string {
  return money(Decimal.min(D(a), D(b)), scale);
}

export function isZero(value: string): boolean {
  return D(value).isZero();
}

export function isNeg(value: string): boolean {
  return D(value).isNegative();
}

export function sum(values: string[], scale = 4): string {
  return money(values.reduce((acc, v) => acc.add(D(v)), new Decimal(0)), scale);
}

/**
 * recharts requires a JS number. Exact decimal strings stay exact until this
 * display cast. Throws when the scale-4 integer cannot fit in a safe integer,
 * so charts never silently drop cents on huge balances.
 */
export function chartNumber(value: string): number {
  const scaled = D(value || "0").mul(10000).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
  if (scaled.abs().gt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("amount exceeds exact chart range");
  }
  return scaled.div(10000).toNumber();
}

export function zero(scale = 4): string {
  return money("0", scale);
}
