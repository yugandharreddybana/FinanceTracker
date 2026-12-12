import { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatCurrency, formatAxisMoney } from '../lib/utils';
import { absMoney, addMoney, chartCoordinate, cmpMoney, money, moneyText, MONEY_ZERO, mulMoney, ratio, subMoney, sumMoney } from '../lib/money';
import { compoundNetWorth, estimateNetWorthHistory } from '../lib/financeHelpers';
import { motion } from 'motion/react';
import { Wallet, TrendingUp, CreditCard, Building2, Briefcase, Calculator } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';

const ASSET_COLORS = ['#10B981', '#3B82F6'];
const LIAB_COLORS = ['#F59E0B', '#EF4444'];

export function NetWorthPage() {
  const { bankAccounts, investments, loans, transactions, getNetWorth, userProfile } = useFinance();
  const [assumedGrowth] = useState('0.0600');

  const displayCurrency = userProfile.preferences?.currency || 'INR';

  const cash = sumMoney(bankAccounts.filter(a => a.type === 'Savings' || a.type === 'Current').map(a => a.balance || MONEY_ZERO));
  const invTotal = sumMoney(investments.map(i => mulMoney(i.quantity || MONEY_ZERO, i.currentPrice || MONEY_ZERO)));
  const creditDebt = sumMoney(bankAccounts.filter(a => a.type === 'Credit').map(a => absMoney(a.balance || MONEY_ZERO)));
  const loanDebt = sumMoney(loans.map(l => l.remainingAmount || MONEY_ZERO));
  const totalAssets = addMoney(cash, invTotal);
  const totalLiab = addMoney(creditDebt, loanDebt);

  const netWorthConverted = getNetWorth();
  const hasDisplayCurrency =
    bankAccounts.some(a => (a.currency || 'INR') === displayCurrency) ||
    investments.some(i => (i.currency || 'INR') === displayCurrency) ||
    loans.some(l => (l.currency || 'INR') === displayCurrency);
  const displayAccounts = sumMoney(
    bankAccounts
      .filter(a => (a.currency || 'INR') === displayCurrency)
      .map(a => a.type === 'Credit'
        ? money(absMoney(a.balance || MONEY_ZERO)).neg().toFixed(4)
        : (a.balance || MONEY_ZERO))
  );
  const displayInvestments = sumMoney(
    investments
      .filter(i => (i.currency || 'INR') === displayCurrency)
      .map(i => mulMoney(i.quantity || MONEY_ZERO, i.currentPrice || MONEY_ZERO))
  );
  const displayLoans = sumMoney(
    loans
      .filter(l => (l.currency || 'INR') === displayCurrency)
      .map(l => l.remainingAmount || MONEY_ZERO)
  );
  const chartAnchor = hasDisplayCurrency
    ? subMoney(addMoney(displayAccounts, displayInvestments), displayLoans)
    : netWorthConverted;

  const history = useMemo(
    () =>
      estimateNetWorthHistory({
        transactions,
        currentNetWorth: chartAnchor,
        currency: displayCurrency,
        months: 6,
      }),
    [transactions, chartAnchor, displayCurrency]
  );

  const projections = useMemo(
    () =>
      [5, 10, 20].map((years) => ({
        years,
        value: compoundNetWorth(netWorthConverted, assumedGrowth, years),
      })),
    [netWorthConverted, assumedGrowth]
  );

  const hasTxHistory = transactions.some((t) => (t.currency || 'INR') === displayCurrency);

  return (
    <div data-testid="page-networth" className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-2xl md:text-3xl font-black text-slate-900">Net Worth</h1>
        <p className="text-slate-400 font-medium">Your complete financial picture</p>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
        className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 p-8 text-white shadow-2xl relative overflow-hidden">
        <div className="absolute -right-20 -top-20 h-60 w-60 rounded-full bg-emerald-500/10 blur-2xl" />
        <div className="absolute -left-10 -bottom-10 h-40 w-40 rounded-full bg-cyan-500/10 blur-2xl" />
        <div className="relative flex items-center gap-5 mb-8">
          <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white/10 backdrop-blur-sm border border-white/10">
            <Calculator className="h-8 w-8 text-emerald-400" />
          </div>
          <div><p className="text-lg text-slate-400 font-medium">Total Net Worth</p><p className="text-4xl md:text-5xl font-black mt-1">{formatCurrency(netWorthConverted, displayCurrency)}</p><p className="text-xs text-slate-500 mt-2 max-w-xl">Totals combine EUR and INR holdings using live cached FX rates (approximate).</p></div>
        </div>
        <div className="relative grid grid-cols-2 gap-4">
          <div className="rounded-2xl bg-white/5 border border-white/10 p-5">
            <p className="text-sm text-slate-400 font-medium">Total Assets</p>
            <p className="text-2xl font-black mt-1 text-emerald-400">{formatCurrency(totalAssets, displayCurrency)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-5">
            <p className="text-sm text-slate-400 font-medium">Total Liabilities</p>
            <p className="text-2xl font-black mt-1 text-rose-400">{formatCurrency(totalLiab, displayCurrency)}</p>
          </div>
        </div>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
        className="rounded-3xl bg-white p-6 shadow-sm border border-slate-100">
        <h3 className="font-bold text-slate-900 mb-1">Net Worth Trend</h3>
        <p className="text-sm text-slate-400 mb-4">
          {hasTxHistory
            ? `Estimated from your ${displayCurrency} cash flows (not stored historical snapshots).`
            : `Add ${displayCurrency} transactions to estimate how net worth moved month to month.`}
        </p>
        <ResponsiveContainer width="100%" height={280}>
          <AreaChart data={history.map((point) => ({ month: point.month, value: chartCoordinate(point.value) }))}>
            <defs><linearGradient id="nwg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10B981" stopOpacity={0.25} /><stop offset="100%" stopColor="#10B981" stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="month" stroke="#94A3B8" fontSize={12} tickLine={false} axisLine={false} />
            <YAxis stroke="#94A3B8" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => formatAxisMoney(moneyText(v), displayCurrency)} />
            <Tooltip formatter={(v) => formatCurrency(moneyText(v), displayCurrency)} contentStyle={{ background: 'rgba(15,23,42,0.9)', border: 'none', borderRadius: 12 }} itemStyle={{ color: '#fff' }} />
            <Area type="monotone" dataKey="value" stroke="#10B981" strokeWidth={2.5} fill="url(#nwg)" dot={{ r: 5, fill: '#10B981', strokeWidth: 2, stroke: '#fff' }} />
          </AreaChart>
        </ResponsiveContainer>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
          className="rounded-3xl bg-white p-6 shadow-sm border border-slate-100">
          <h3 className="font-bold text-slate-900 mb-4">Assets</h3>
          <div className="flex items-center gap-6">
            <ResponsiveContainer width="45%" height={180}>
              <PieChart><Pie data={[{ name: 'Cash', value: chartCoordinate(cash) }, { name: 'Investments', value: chartCoordinate(invTotal) }]} cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={3} dataKey="value" strokeWidth={0}>
                {ASSET_COLORS.map((c, i) => <Cell key={i} fill={c} />)}
              </Pie><Tooltip formatter={(v) => formatCurrency(moneyText(v), displayCurrency)} contentStyle={{ background: 'rgba(15,23,42,0.9)', border: 'none', borderRadius: 12 }} itemStyle={{ color: '#fff' }} /></PieChart>
            </ResponsiveContainer>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100"><Wallet className="h-5 w-5 text-emerald-600" /></div><span className="text-sm font-medium text-slate-600">Cash & Bank</span></div>
                <span className="font-bold text-slate-900">{formatCurrency(cash, displayCurrency)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100"><TrendingUp className="h-5 w-5 text-blue-600" /></div><span className="text-sm font-medium text-slate-600">Investments</span></div>
                <span className="font-bold text-slate-900">{formatCurrency(invTotal, displayCurrency)}</span>
              </div>
            </div>
          </div>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}
          className="rounded-3xl bg-white p-6 shadow-sm border border-slate-100">
          <h3 className="font-bold text-slate-900 mb-4">Liabilities</h3>
          <div className="flex items-center gap-6">
            <ResponsiveContainer width="45%" height={180}>
              <PieChart><Pie data={[{ name: 'Credit', value: chartCoordinate(creditDebt) }, { name: 'Loans', value: chartCoordinate(loanDebt) }]} cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={3} dataKey="value" strokeWidth={0}>
                {LIAB_COLORS.map((c, i) => <Cell key={i} fill={c} />)}
              </Pie><Tooltip formatter={(v) => formatCurrency(moneyText(v), displayCurrency)} contentStyle={{ background: 'rgba(15,23,42,0.9)', border: 'none', borderRadius: 12 }} itemStyle={{ color: '#fff' }} /></PieChart>
            </ResponsiveContainer>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100"><CreditCard className="h-5 w-5 text-amber-600" /></div><span className="text-sm font-medium text-slate-600">Credit Cards</span></div>
                <span className="font-bold text-rose-500">{formatCurrency(creditDebt, displayCurrency)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100"><Building2 className="h-5 w-5 text-rose-600" /></div><span className="text-sm font-medium text-slate-600">Loans</span></div>
                <span className="font-bold text-rose-500">{formatCurrency(loanDebt, displayCurrency)}</span>
              </div>
            </div>
          </div>
        </motion.div>
      </div>

      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}
        className="rounded-3xl bg-white p-6 shadow-sm border border-slate-100">
        <h3 className="font-bold text-slate-900 mb-2">Future Projections</h3>
        <p className="text-sm text-slate-400 mb-6">Illustrative compound growth at {money(assumedGrowth).mul(100).toDecimalPlaces(0).toFixed(0)}% per year — not advice or a guarantee.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {projections.map((p, i) => (
            <motion.div key={p.years} whileHover={{ y: -4 }}
              className="rounded-2xl bg-gradient-to-br from-violet-50 to-purple-50 p-6 text-center border border-violet-100 hover:shadow-lg transition-all">
              <Briefcase className="mx-auto h-5 w-5 text-violet-500 mb-2" />
              <p className="text-sm font-semibold text-violet-600">In {p.years} Years</p>
              <p className="text-2xl font-black text-slate-900 mt-2">{formatCurrency(p.value, displayCurrency)}</p>
              <p className="text-xs text-slate-400 mt-1">
                {cmpMoney(netWorthConverted, MONEY_ZERO) !== 0 ? `+${(ratio(subMoney(p.value, netWorthConverted), absMoney(netWorthConverted)) * 100).toFixed(0)}% vs today` : '—'}
              </p>
            </motion.div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
