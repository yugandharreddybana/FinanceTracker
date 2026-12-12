import Decimal from 'decimal.js';

export const MONEY_ZERO = '0.0000';

function configure(): void {
  Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_EVEN });
}

export function money(value: string): Decimal {
  configure();
  return new Decimal(value);
}

export function addMoney(a: string, b: string): string {
  configure();
  return new Decimal(a).plus(new Decimal(b)).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN).toFixed(4);
}

export function subMoney(a: string, b: string): string {
  return addMoney(a, money(b).neg().toFixed(4));
}

export function absMoney(value: string): string {
  return money(value).abs().toFixed(4);
}

export function mulMoney(a: string, b: string): string {
  return money(a).mul(money(b)).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN).toFixed(4);
}

export function sumMoney(values: readonly string[]): string {
  return values.reduce((acc, value) => addMoney(acc, value || MONEY_ZERO), MONEY_ZERO);
}

export function cmpMoney(a: string, b: string): number {
  return money(a).cmp(money(b));
}

/** Display-only percent. The division is decimal; the number is a ratio, not a stored amount. */
export function ratio(part: string, whole: string): number {
  const denominator = money(whole);
  if (denominator.isZero()) return 0;
  return money(part).div(denominator).toNumber();
}

/**
 * ponytail: Recharts needs a JS number for the pixel scale. Sums stay decimal strings.
 * Ceiling: magnitudes above 2^53 lose chart precision. Upgrade path is a decimal axis.
 */
export function chartCoordinate(amount: string): number {
  return money(amount || MONEY_ZERO).toNumber();
}

/**
 * ponytail: AI JSON numbers are already parsed by JSON.parse. String() is the shortest
 * round-trip, not the original token. Ceiling: drop the number branch when AI emits strings.
 */
export function moneyText(value: unknown, scale = 4): string {
  configure();
  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return new Decimal(0).toFixed(scale);
    return new Decimal(text).toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN).toFixed(scale);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Decimal(value.toString()).toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN).toFixed(scale);
  }
  return new Decimal(0).toFixed(scale);
}

export function formatMoney(amount: string, currency: string): string {
  configure();
  const ccy = (currency || 'INR').trim().toUpperCase() || 'INR';
  const scale = ccy === 'JPY' ? 0 : 2;
  const quantized = new Decimal(amount || MONEY_ZERO).toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN);
  return formatQuantized(quantized, ccy, scale);
}

function formatQuantized(quantized: Decimal, currency: string, scale: number): string {
  const negative = quantized.isNeg() && !quantized.isZero();
  const [intRaw, frac = ''] = quantized.abs().toFixed(scale).split('.');
  const locale = currency === 'INR' ? 'en-IN' : undefined;
  let grouped = intRaw;
  try {
    grouped = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 0,
      useGrouping: true,
    }).format(BigInt(intRaw));
  } catch {
    grouped = intRaw;
  }
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: scale,
      maximumFractionDigits: scale,
    }).formatToParts(negative ? -1 : 1);
    let replacedInteger = false;
    return parts.map((part) => {
      if (part.type === 'integer') {
        if (replacedInteger) return '';
        replacedInteger = true;
        return grouped;
      }
      if (part.type === 'group') return '';
      if (part.type === 'fraction') return scale > 0 ? frac : '';
      if (part.type === 'decimal') return scale > 0 ? part.value : '';
      if (part.type === 'minusSign') return negative ? part.value : '';
      return part.value;
    }).join('');
  } catch {
    const body = scale > 0 ? `${grouped}.${frac}` : grouped;
    return `${negative ? '-' : ''}${body} ${currency}`;
  }
}
