import React from 'react';
import { motion } from 'motion/react';
import { useFinance } from '../context/FinanceContext';
import { Activity, Shield, Wallet, PieChart, ArrowUp, Zap, Target } from 'lucide-react';
import { cn } from '../lib/utils';
import { Decimal, money } from '../../shared/money';


interface HealthScorePageProps {
  onNavigate?: (tab: string) => void;
}

export const HealthScorePage: React.FC<HealthScorePageProps> = ({ onNavigate }) => {
  const { healthMetricsByCurrency, transactions } = useFinance();
  const metrics = healthMetricsByCurrency['INR'] || Object.values(healthMetricsByCurrency)[0] || {
    savingsRate: '0',
    debtRatio: '0',
    emergencyFund: '0',
    budgetAdherence: '0',
    overallScore: '0'
  };

  const savingsRate = new Decimal(metrics.savingsRate || '0');
  const debtRatio = new Decimal(metrics.debtRatio || '0');
  const emergencyFund = new Decimal(metrics.emergencyFund || '0');
  const budgetAdherence = new Decimal(metrics.budgetAdherence || '0');
  const overallScore = new Decimal(metrics.overallScore || '0');

  const now = new Date();
  const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1);
  const prevMonthStr = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}`;

  const currentIncome = money(transactions
    .filter(t => t.type === 'income' && t.date?.startsWith(currentMonthStr))
    .reduce((s, t) => s.add(t.amount || '0'), new Decimal(0)), 4);
  const prevIncome = money(transactions
    .filter(t => t.type === 'income' && t.date?.startsWith(prevMonthStr))
    .reduce((s, t) => s.add(t.amount || '0'), new Decimal(0)), 4);
  const savingsDelta = new Decimal(prevIncome).gt(0)
    ? new Decimal(currentIncome).sub(prevIncome).div(prevIncome).mul(100).toFixed(1)
    : null;

  const VITALS = [
    { label: 'Savings Rate', value: savingsRate.toFixed(2), icon: Activity, color: '#7C6EFA', text: `${savingsRate.mul(100).toFixed(0)}% of income saved` },
    { label: 'Debt-to-Income', value: debtRatio.toFixed(2), icon: Shield, color: '#22D3A5', text: `${debtRatio.mul(100).toFixed(0)}% ratio`, inverse: true },
    { label: 'Emergency Fund', value: emergencyFund.toFixed(2), icon: Wallet, color: '#F59E0B', text: `${emergencyFund.mul(6).toFixed(0)} months covered` },
    { label: 'Budget Adherence', value: budgetAdherence.toFixed(2), icon: PieChart, color: '#F43F5E', text: `${budgetAdherence.mul(100).toFixed(0)}% on budget` },
  ];

  const getScoreText = (score: number) => {
    if (score >= 90) return "Excellent";
    if (score >= 75) return "Good";
    if (score >= 50) return "Fair";
    return "Needs Attention";
  };
  return (
    <motion.div
      data-testid="page-health"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="max-w-7xl mx-auto"
    >
      <div className="flex justify-between items-end mb-12">
        <div>
          <h1 className="text-4xl font-bold tracking-tight mb-2">Health Score</h1>
          <p className="text-white/40">Real-time analysis of your financial well-being</p>
        </div>
      </div>

      <div className="glass-card p-12 mb-12 flex flex-col items-center text-center relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-accent/5 to-transparent pointer-events-none" />
        
        <div className="relative w-64 h-64 mb-8">
          <svg className="w-full h-full -rotate-90">
            <circle
              cx="128"
              cy="128"
              r="120"
              className="stroke-white/5 fill-none"
              strokeWidth="12"
            />
            <motion.circle
              cx="128"
              cy="128"
              r="120"
              className="fill-none"
              stroke="url(#scoreGradient)"
              strokeWidth="12"
              strokeDasharray={2 * Math.PI * 120}
              initial={{ strokeDashoffset: 2 * Math.PI * 120 }}
              animate={{ strokeDashoffset: 2 * Math.PI * 120 * (1 - overallScore.div(100).toNumber()) }}
              transition={{ duration: 2, ease: "easeOut" }}
              strokeLinecap="round"
            />
            <defs>
              <linearGradient id="scoreGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#F59E0B" />
                <stop offset="50%" stopColor="#7C6EFA" />
                <stop offset="100%" stopColor="#22D3A5" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <motion.span 
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-8xl font-bold font-mono tracking-tighter"
            >
              {overallScore.toFixed(2)}
            </motion.span>
            <span className="text-xl font-bold text-accent uppercase tracking-widest">{getScoreText(overallScore.toNumber())}</span>
          </div>
        </div>
        
        <p className="max-w-md text-white/60 leading-relaxed">
          {overallScore.gte(75) 
            ? "Your financial health is strong. Keep maintaining your savings rate to reach your long-term goals."
            : "There are opportunities to improve your financial health. Focus on reducing debt and building an emergency fund."}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-12">
        {VITALS.map((v) => {
          const Icon = v.icon;
          return (
            <div key={v.label} className="glass-card p-6 flex flex-col items-center text-center">
              <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-white/40 mb-4">
                <Icon className="w-5 h-5" />
              </div>
              <h4 className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">{v.label}</h4>
              
              <div className="relative w-24 h-24 mb-4">
                <svg className="w-full h-full -rotate-90">
                  <circle cx="48" cy="48" r="40" className="stroke-white/5 fill-none" strokeWidth="6" />
                  <circle 
                    cx="48" cy="48" r="40" className="fill-none" 
                    stroke={v.color} strokeWidth="6" 
                    strokeDasharray={2 * Math.PI * 40}
                    strokeDashoffset={2 * Math.PI * 40 * (1 - new Decimal(v.value || '0').toNumber())}
                    strokeLinecap="round"
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center font-mono font-bold">
                  {Math.round(new Decimal(v.value || '0').toNumber() * 100)}%
                </div>
              </div>
              
              <p className="text-xs font-medium text-white/60 mb-2">{v.text}</p>
              {savingsDelta !== null ? (
                <div className={cn("flex items-center gap-1 text-[10px] font-bold", Number(savingsDelta) >= 0 ? "text-positive" : "text-negative")}>
                  <ArrowUp className={cn("w-3 h-3", Number(savingsDelta) < 0 ? "rotate-180" : "")} />
                  <span>{Number(savingsDelta) >= 0 ? '+' : ''}{savingsDelta}% vs last month</span>
                </div>
              ) : (
                <span className="text-[10px] text-white/20 font-bold">No prior data</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-4">
        <h3 className="text-sm font-bold text-white/40 uppercase tracking-widest mb-4">Improvement Feed</h3>
        {[
          { icon: Target, title: "Pay extra on credit card", impact: "+4 points", effort: "Easy", color: "accent", tab: "loans" },
          { icon: Zap, title: "Consolidate high-interest loans", impact: "+12 points", effort: "Medium", color: "positive", tab: "loans" },
        ].map((rec, i) => (
          <div key={i} className="glass-card p-4 flex items-center justify-between group hover:border-accent/30 transition-all cursor-pointer">
            <div className="flex items-center gap-4">
              <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center", `bg-${rec.color}/10 text-${rec.color}`)}>
                <rec.icon className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm">{rec.title}</h4>
                <div className="flex gap-2 mt-1">
                  <span className="text-[10px] font-bold text-accent uppercase tracking-widest">{rec.impact}</span>
                  <span className="text-[10px] font-bold text-white/20 uppercase tracking-widest">{rec.effort} Effort</span>
                </div>
              </div>
            </div>
            <button
              onClick={() => onNavigate?.(rec.tab)}
              className="px-4 py-2 rounded-lg bg-white/5 text-xs font-bold hover:bg-accent transition-all"
            >
              Action
            </button>
          </div>
        ))}
      </div>
    </motion.div>
  );
};


