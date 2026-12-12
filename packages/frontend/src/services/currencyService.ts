import { formatMoney, money, MONEY_ZERO } from '../lib/money';
import Decimal from 'decimal.js';

export interface ExchangeRates {
  [key: string]: number;
}

class CurrencyService {
  private rates: ExchangeRates = {
    EUR: 1,
    INR: 90.5,
  };

  async fetchLatestRates(base: string = 'EUR'): Promise<ExchangeRates> {
    try {
      const response = await fetch(`https://api.exchangerate-api.com/v4/latest/${base}`);
      if (response.ok) {
        const data = await response.json();
        this.rates = data.rates;
        return data.rates;
      }
    } catch (error) {
      console.error('Failed to fetch exchange rates:', error);
    }
    return this.rates;
  }

  convert(amount: string, from: string, to: string): string {
    const value = money(amount || MONEY_ZERO);
    if (from === to) return value.toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN).toFixed(4);
    const fromRate = this.rates[from];
    const toRate = this.rates[to];
    if (typeof fromRate !== 'number' || typeof toRate !== 'number' || !Number.isFinite(fromRate) || !Number.isFinite(toRate)) {
      return value.toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN).toFixed(4);
    }
    return value.div(fromRate.toString()).mul(toRate.toString()).toDecimalPlaces(4, Decimal.ROUND_HALF_EVEN).toFixed(4);
  }

  formatCurrency(amount: string, currency: string): string {
    return formatMoney(amount || MONEY_ZERO, currency || 'EUR');
  }
}

export const currencyService = new CurrencyService();
