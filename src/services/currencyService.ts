import { Decimal, money } from '../../shared/money';

export interface ExchangeRates {
  [key: string]: string;
}

class CurrencyService {
  private rates: ExchangeRates = {
    EUR: '1',
    INR: '90.5',
  };

  async fetchLatestRates(base: string = 'EUR'): Promise<ExchangeRates> {
    try {
      const response = await fetch(`https://api.exchangerate-api.com/v4/latest/${base}`);
      if (response.ok) {
        const data = await response.json();
        const rates: ExchangeRates = {};
        for (const [code, value] of Object.entries(data.rates || {})) {
          rates[code] = new Decimal(String(value)).toString();
        }
        this.rates = rates;
        return rates;
      }
    } catch (error) {
      console.error('Failed to fetch exchange rates:', error);
    }
    return this.rates;
  }

  convert(amount: string, from: string, to: string): string {
    const value = new Decimal(amount || '0');
    if (from === to) return money(value, 4);
    const fromRate = this.rates[from];
    const toRate = this.rates[to];
    if (!fromRate || !toRate) return money(value, 4);
    return money(value.div(fromRate).mul(toRate), 4);
  }

  formatCurrency(amount: string, currency: string): string {
    const value = new Decimal(amount || '0');
    const negative = value.isNeg();
    const digits = value.abs().toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toFixed(2);
    try {
      const symbol = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: currency || 'EUR',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).formatToParts(0).find((part) => part.type === 'currency')?.value || currency;
      return `${negative ? '-' : ''}${symbol}${digits}`;
    } catch {
      return `${negative ? '-' : ''}${digits} ${currency}`;
    }
  }
}

export const currencyService = new CurrencyService();
