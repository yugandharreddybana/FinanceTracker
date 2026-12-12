import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Decimal } from '../../shared/money';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function sanitizeFinanceText(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[<>]/g, '').trim().slice(0, 500);
}

function currencySymbol(currency: string): string {
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).formatToParts(0).find((part) => part.type === 'currency')?.value || currency;
  } catch {
    return currency;
  }
}

function groupDigits(digits: string, currency: string): string {
  if (currency === 'INR' && digits.length > 3) {
    const head = digits.slice(0, -3);
    const tail = digits.slice(-3);
    return `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')} ,${tail}`.replace(' ,', ',');
  }
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatCurrency(amount: string, currency: string = 'INR'): string {
  const activeCurrency = currency || 'INR';
  const value = new Decimal(amount || '0').toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);
  const negative = value.isNeg();
  const digits = groupDigits(value.abs().toFixed(0), activeCurrency);
  return `${negative ? '-' : ''}${currencySymbol(activeCurrency)}${digits}`;
}

export function formatAxisMoney(amount: string, currency: string): string {
  const c = currency || 'INR';
  const value = new Decimal(amount || '0');
  const magnitude = value.abs();
  const symbol = c === 'EUR' ? '€' : '₹';
  if (c === 'EUR') {
    if (magnitude.gte(1_000_000)) return `${symbol}${value.div(1_000_000).toFixed(1)}M`;
    if (magnitude.gte(1000)) return `${symbol}${value.div(1000).toFixed(1)}k`;
    return `${symbol}${value.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toFixed(0)}`;
  }
  if (magnitude.gte(100000)) return `${symbol}${value.div(100000).toFixed(1)}L`;
  if (magnitude.gte(1000)) return `${symbol}${value.div(1000).toFixed(1)}k`;
  return `${symbol}${value.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toFixed(0)}`;
}

export function formatDate(date: string | Date): string {
  return new Date(date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDate(date: string | Date): string {
  return new Date(date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const letters = parts.map((n) => n[0] ?? '').join('');
  return letters.toUpperCase().slice(0, 2);
}

/** Matches `Dashboard` monthly headline currency: prefer INR when that bucket is active, else first active currency. */
export function resolveDashboardChartCurrency(
  netWorthByCurrency: Record<string, { assets: string; liabilities: string; income: string; expenses: string }>
): string {
  const positive = (value: string | undefined) => new Decimal(value || '0').gt(0);
  const currencies = Object.keys(netWorthByCurrency || {});
  const displayCurrencies = currencies.filter(
    (c) =>
      positive(netWorthByCurrency[c]?.assets) ||
      positive(netWorthByCurrency[c]?.liabilities) ||
      positive(netWorthByCurrency[c]?.income) ||
      positive(netWorthByCurrency[c]?.expenses)
  );
  const finalList = displayCurrencies.length > 0 ? displayCurrencies : ['INR'];
  return finalList.includes('INR') ? 'INR' : finalList[0] || 'INR';
}

const ISO_CCY = /^[A-Z]{3}$/;
export function transactionCurrency(tx: { currency?: string }, fallback = 'INR'): string {
  const raw = typeof tx.currency === 'string' ? tx.currency.trim().toUpperCase().replace(/[^A-Z]/g, '') : '';
  const c = raw.length >= 3 ? raw.slice(0, 3) : '';
  return ISO_CCY.test(c) ? c : fallback;
}

export const safeStorage = {
  getItem: (key: string): string | null => {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem: (key: string, value: string): void => {
    try { localStorage.setItem(key, value); } catch {}
  },
  removeItem: (key: string): void => {
    try { localStorage.removeItem(key); } catch {}
  },
  remove: (key: string): void => {
    try { localStorage.removeItem(key); } catch {}
  }
};

export const DASHBOARD_LENS_STORAGE_KEY = 'ft_dashboard_lens';
export type DashboardDisplayLens = 'INR' | 'EUR';

export function readStoredDashboardLens(): DashboardDisplayLens | null {
  const v = safeStorage.getItem(DASHBOARD_LENS_STORAGE_KEY);
  return v === 'INR' || v === 'EUR' ? v : null;
}

export function defaultDashboardDisplayLens(
  prefCurrency: string,
  netWorthByCurrency: Record<string, { assets: string; liabilities: string; income: string; expenses: string }>
): DashboardDisplayLens {
  const p = (prefCurrency || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  if (p === 'INR' || p === 'EUR') return p;
  const auto = resolveDashboardChartCurrency(netWorthByCurrency);
  return auto === 'EUR' ? 'EUR' : 'INR';
}
