export interface Transaction {
  id: string;
  date: string;
  merchant: string;
  amount: string;
  category: string;
  type: 'expense' | 'income';
  status: 'confirmed' | 'pending';
  aiTag?: string;
  account?: string;
  confidence?: number;
  savingsGoalId?: string;
  currency?: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  target: string;
  current: string;
  emoji: string;
  deadline?: string;
  isHero?: boolean;
  currency?: string;
}

export interface FinancialHealth {
  savingsRate: number;
  debtRatio: number;
  emergencyFund: number;
  budgetAdherence: number;
  score: number;
}

export interface BankAccount {
  id: string;
  name: string;
  type: 'Current' | 'Savings' | 'Credit';
  balance: string;
  bank: string;
  color: string;
  lastSynced: string;
  currency?: string;
  creditLimit?: string;
  dueDate?: string;
  apr?: string;
  minPayment?: string;
  cardNetwork?: 'Visa' | 'Mastercard' | 'Amex' | 'Discover';
  cardNumberLast4?: string;
  isJoint?: boolean;
  isPrimary?: boolean;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: 'income' | 'expense';
}


export interface Budget {
  id: string;
  category: string;
  emoji: string;
  limit: string;
  spent: string;
  color: string;
  period?: 'Monthly' | 'Weekly' | 'Annual';
  rolloverEnabled?: boolean;
  rolloverAmount?: string;
  perTransactionLimit?: string;
  dueDate?: string;
  currency?: string;
}

export interface RecurringPayment {
  id: string;
  name: string;
  amount: string;
  date: number; // day of month
  dueDate?: string;
  category: string;
  frequency: 'Monthly' | 'Weekly' | 'Annual';
  status: 'Active' | 'Paused';
  currency?: string;
  description?: string;
  paymentMethod?: string;
  history?: {
    date: string;
    amount: string;
    status: 'Success' | 'Failed';
  }[];
}

export interface IncomeSource {
  id: string;
  source: string;
  amount: string;
  lastReceivedDate: string;
  nextPaymentDate?: string;
  frequency: string;
  color: string;
  currency?: string;
}

export interface Loan {
  id: string;
  name: string;
  totalAmount: string;
  remainingAmount: string;
  monthlyEMI: string;
  interestRate: string;
  tenureYears: number;
  startDate: string;
  endDate: string;
  category: string;
  color: string;
  currency?: string;
  payments?: {
    date: string;
    amount: string;
    principal: string;
    interest: string;
  }[];
}

export interface Insight {
  id: string;
  type: 'ALERT' | 'WARNING' | 'WIN' | 'TIP' | 'TREND';
  title: string;
  description: string;
  date: string;
}

export interface UserProfile {
  name: string;
  email: string;
  role: string;
  avatar?: string;
  preferences: {
    theme: 'dark' | 'light' | 'glass';
    currency: string;
    language: string;
    notifications: boolean;
  };
  familyId?: string;
}

/** Context bundled with Yugi Oracle streaming chat (trimmed server-side). */
export interface OracleFinanceContextPayload {
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  loans: Loan[];
  recurringPayments: RecurringPayment[];
  investments: Investment[];
  incomeSources: IncomeSource[];
  netWorthByCurrency: Record<string, {
    total: string;
    assets: string;
    liabilities: string;
    income: string;
    expenses: string;
    change: string;
  }>;
  healthMetricsByCurrency: Record<string, {
    savingsRate: string;
    debtRatio: string;
    emergencyFund: string;
    budgetAdherence: string;
    overallScore: string;
  }>;
  preferences: UserProfile['preferences'];
  customCategories: { name: string; color: string; icon: string }[];
  monthlyTrends: { month: string; [key: string]: number | string }[];
}

export interface Investment {
  id: string;
  symbol: string;
  name: string;
  type: 'Stock' | 'Crypto' | 'ETF';
  quantity: string;
  averagePrice: string;
  currentPrice: string;
  currency: string;
  lastUpdated: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  action: string;
  details: string;
  entityType: string;
  entityId: string;
}

export interface FamilyAccount {
  id: string;
  name: string;
  members: {
    uid: string;
    name: string;
    role: 'Admin' | 'Member';
  }[];
  sharedBudgets: string[]; // Budget IDs
  sharedAccounts: string[]; // BankAccount IDs
}

export interface CarbonEntry {
  id: string;
  date: string;
  category: 'transport' | 'food' | 'energy' | 'shopping' | 'other';
  description: string;
  kgCO2: number;
  currency?: string;
}

export interface TaxReport {
  id: string;
  year: number;
  generatedAt: string;
  summary: string;
  totalIncome: string;
  estimatedTax: string;
  currency: string;
}

export interface ForecastResult {
  id: string;
  generatedAt: string;
  months: { month: string; projected: string; currency: string }[];
  summary: string;
}

export type HitlStatus = 'PENDING' | 'APPROVED' | 'EDITED_APPROVED' | 'REJECTED' | 'EXPIRED';
export type HitlCheckpoint = 'DOCUMENT_INGESTION' | 'CHAT_WRITE' | 'EXPENSE_RULE' | 'TRADE_EXECUTION' | 'AI_CALIBRATION' | 'RULES_FRESHNESS' | 'PLAN_MUTATION' | 'BUILD_EXECUTION';

export interface HitlActionLine {
  lineNo: number;
  side: 'DEBIT' | 'CREDIT';
  accountCode: string;
  amount: string;
  currency: string;
}

export interface HitlAction {
  id: string;
  userId: string;
  checkpoint: HitlCheckpoint;
  riskTier: number;
  status: HitlStatus;
  title: string;
  proposalJson: Record<string, unknown>;
  editedJson?: Record<string, unknown>;
  diffJson: Record<string, unknown>;
  citedCalcIds: string[];
  citedRecordIds: string[];
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
}

export interface HitlActionSummary {
  id: string;
  userId: string;
  checkpoint: HitlCheckpoint;
  riskTier: number;
  status: HitlStatus;
  title: string;
  createdAt: string;
  decidedAt?: string;
}

export interface HitlActionDetail extends HitlAction {
  audit: Array<{
    id: string;
    event: string;
    actorId: string;
    payload: Record<string, unknown>;
    createdAt: string;
  }>;
}

export type HitlCreatePayload = {
  checkpoint: HitlCheckpoint;
  riskTier: number;
  title: string;
  proposalJson: Record<string, unknown>;
  citedCalcIds?: string[];
  citedRecordIds?: string[];
};

export type HitlEditPayload = {
  proposalJson: Record<string, unknown>;
};

export type HitlRejectPayload = {
  reason?: string;
};

export type TradePlanCreateResponse = {
  plan: { id: string; status: string; symbol: string; product: string };
  charges: { total: string; brokerage: string; taxes: string };
};
