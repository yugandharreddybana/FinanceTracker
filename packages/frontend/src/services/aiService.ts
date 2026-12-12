import { MIDDLEWARE_BASE } from './api';
import { moneyText } from '../lib/money';

export interface ForecastData {
  year: number;
  estimatedNetWorth: string;
  confidence: 'low' | 'medium' | 'high';
  reasoning: string;
}

export interface TaxSuggestion {
  title: string;
  description: string;
  potentialSavings: string;
  difficulty: 'easy' | 'medium' | 'hard';
  steps?: string[];
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeTaxSuggestion(value: unknown): TaxSuggestion | null {
  const row = readObject(value);
  if (!row) return null;
  const difficulty = row.difficulty === 'easy' || row.difficulty === 'medium' || row.difficulty === 'hard'
    ? row.difficulty
    : 'medium';
  const steps = Array.isArray(row.steps)
    ? row.steps.filter((step): step is string => typeof step === 'string')
    : undefined;
  return {
    title: typeof row.title === 'string' ? row.title : '',
    description: typeof row.description === 'string' ? row.description : '',
    potentialSavings: moneyText(row.potentialSavings),
    difficulty,
    steps,
  };
}

const DEFAULT_TAX_DISCLAIMER =
  'Estimates only — not legal, tax, or investment advice. Confirm rules for your jurisdiction with a qualified professional.';

export interface TaxOptimizationResponse {
  suggestions: TaxSuggestion[];
  disclaimer: string;
  jurisdiction: string;
}

export interface AIInsight {
  id: string;
  type: 'ALERT' | 'WIN' | 'TIP' | 'TREND';
  title: string;
  description: string;
  date: string;
}

class AIService {
  private get baseUrl() {
    return `${MIDDLEWARE_BASE}/api/ai`;
  }

  async getInsights(transactions: any[], selectedBank: string = 'ALL'): Promise<AIInsight[]> {
    try {
      const res = await fetch(`${this.baseUrl}/insights`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactions, selectedBank }),
      });
      if (!res.ok) throw new Error('Insights request failed');
      return res.json();
    } catch (error) {
      console.error('AI Insights error:', error);
      return [];
    }
  }

  async getNetWorthForecast(currentNetWorth: string, monthlySavings: string, riskProfile: string): Promise<ForecastData[]> {
    try {
      const res = await fetch(`${this.baseUrl}/forecast`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentNetWorth, monthlySavings, riskProfile }),
      });
      if (!res.ok) throw new Error('Forecast request failed');
      const data: unknown = await res.json();
      if (Array.isArray(data)) {
        return data.flatMap((item) => {
          const row = readObject(item);
          if (!row) return [];
          const year = typeof row.year === 'number' ? row.year : Number(row.year);
          if (!Number.isFinite(year)) return [];
          const confidence = row.confidence === 'low' || row.confidence === 'medium' || row.confidence === 'high'
            ? row.confidence
            : 'medium';
          return [{
            year,
            estimatedNetWorth: moneyText(row.estimatedNetWorth),
            confidence,
            reasoning: typeof row.reasoning === 'string' ? row.reasoning : '',
          }];
        });
      }
      const record = readObject(data);
      if (record && (typeof record.years5 === 'number' || typeof record.years5 === 'string')) {
        const summary = typeof record.summary === 'string' ? record.summary : '';
        return [5, 10, 20].map((year) => ({
          year,
          estimatedNetWorth: moneyText(record[`years${year}`]),
          confidence: 'medium' as const,
          reasoning: summary,
        }));
      }
      return [];
    } catch (error) {
      console.error('AI Forecast error:', error);
      return [];
    }
  }

  async getTaxOptimizationSuggestions(
    spendingData: unknown,
    jurisdiction?: string
  ): Promise<TaxOptimizationResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/tax-suggestions`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spendingData,
          ...(jurisdiction ? { jurisdiction } : {}),
        }),
      });
      if (!res.ok) throw new Error('Tax suggestions request failed');
      const data: unknown = await res.json();
      if (Array.isArray(data)) {
        return {
          suggestions: data.flatMap((item) => {
            const suggestion = normalizeTaxSuggestion(item);
            return suggestion ? [suggestion] : [];
          }),
          disclaimer: DEFAULT_TAX_DISCLAIMER,
          jurisdiction: 'UNSPECIFIED',
        };
      }
      const record = readObject(data);
      const suggestions = record && Array.isArray(record.suggestions)
        ? record.suggestions.flatMap((item) => {
            const suggestion = normalizeTaxSuggestion(item);
            return suggestion ? [suggestion] : [];
          })
        : [];
      return {
        suggestions,
        disclaimer: typeof record?.disclaimer === 'string' ? record.disclaimer : DEFAULT_TAX_DISCLAIMER,
        jurisdiction: typeof record?.jurisdiction === 'string' ? record.jurisdiction : 'UNSPECIFIED',
      };
    } catch (error) {
      console.error('AI Tax Suggestion error:', error);
      return {
        suggestions: [],
        disclaimer: DEFAULT_TAX_DISCLAIMER,
        jurisdiction: 'UNSPECIFIED',
      };
    }
  }
}

export const aiService = new AIService();
