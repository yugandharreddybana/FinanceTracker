import type { Transaction, IncomeSource } from '../types';
import { Decimal, money } from '../../shared/money';

export function signedTransactionImpact(t: Transaction): string {
  const amount = new Decimal(t.amount || '0').abs();
  if (t.type === 'income') return money(amount, 4);
  if (t.type === 'expense') return money(amount.neg(), 4);
  return '0.0000';
}

/** Approximates month-end net worth for one currency from cash flows after each month (no persisted snapshots). */
export function estimateNetWorthHistory(params: {
  transactions: Transaction[];
  currentNetWorth: string;
  currency: string;
  months?: number;
}): { month: string; value: string }[] {
  const { transactions, currentNetWorth, currency, months = 6 } = params;
  const filtered = transactions.filter((t) => (t.currency || 'INR') === currency);
  const now = new Date();
  const points: { month: string; value: string }[] = [];

  for (let i = months - 1; i >= 0; i--) {
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59, 999);
    const flowAfter = filtered.reduce((sum, t) => {
      const td = new Date(t.date);
      if (td <= end) return sum;
      return sum.add(signedTransactionImpact(t));
    }, new Decimal(0));
    points.push({
      month: end.toLocaleDateString('en', { month: 'short' }),
      value: money(new Decimal(currentNetWorth || '0').sub(flowAfter), 4),
    });
  }

  return points;
}

export function monthlyEquivalentIncome(amount: string, frequency: string): string {
  const value = new Decimal(amount || '0');
  const f = (frequency || 'Monthly').toLowerCase();
  if (f.includes('bi') && f.includes('week')) return money(value.mul(26).div(12), 4);
  if (f.includes('week')) return money(value.mul(52).div(12), 4);
  if (f.includes('quarter')) return money(value.div(3), 4);
  if (f.includes('annual') || f.includes('year')) return money(value.div(12), 4);
  return money(value, 4);
}

function advancePayDate(from: Date, freq: string): Date {
  const d = new Date(from);
  const f = freq.toLowerCase();
  if (f.includes('bi') && f.includes('week')) {
    d.setDate(d.getDate() + 14);
    return d;
  }
  if (f.includes('week')) {
    d.setDate(d.getDate() + 7);
    return d;
  }
  if (f.includes('quarter')) {
    d.setMonth(d.getMonth() + 3);
    return d;
  }
  if (f.includes('annual') || f.includes('year')) {
    d.setFullYear(d.getFullYear() + 1);
    return d;
  }
  d.setMonth(d.getMonth() + 1);
  return d;
}

function computeNextPayDate(s: IncomeSource): Date | null {
  const base = s.lastReceivedDate ? new Date(s.lastReceivedDate) : new Date();
  if (Number.isNaN(base.getTime())) return null;
  const freq = (s.frequency || 'Monthly').toLowerCase();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let next = new Date(base);
  next.setHours(0, 0, 0, 0);
  let guard = 0;
  while (next < today && guard++ < 200) {
    next = advancePayDate(next, freq);
  }
  return next;
}

export function nextPaydayLabel(sources: IncomeSource[], currency: string): string {
  const filtered = sources.filter((s) => (s.currency || 'INR') === currency);
  if (filtered.length === 0) return '—';
  const upcoming = filtered.map((s) => computeNextPayDate(s)).filter((d): d is Date => d !== null);
  if (upcoming.length === 0) return '—';
  upcoming.sort((a, b) => a.getTime() - b.getTime());
  return upcoming[0].toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function compoundNetWorth(pv: string, annualRateDecimal: string, years: number): string {
  const principal = new Decimal(pv || '0');
  const rate = new Decimal(annualRateDecimal || '0');
  if (!principal.isFinite() || !rate.isFinite() || !Number.isInteger(years)) return money(principal, 4);
  return money(principal.mul(new Decimal(1).add(rate).pow(years)), 4);
}
