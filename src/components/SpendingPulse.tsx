import React, { useState, useEffect } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { motion } from 'motion/react';
import { useFinance } from '../context/FinanceContext';
import { formatCurrency } from '../lib/utils';
import { Decimal, chartNumber, money, moneyFrom } from '../../shared/money';
import { ChevronDown } from 'lucide-react';

const CustomTooltip = ({ active, payload, currency }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="glass-card p-3 border-accent/20 bg-card/90 backdrop-blur-xl">
        <p className="text-[10px] font-bold uppercase tracking-widest text-white/40 mb-1">{payload[0].name}</p>
        <p className="text-sm font-bold font-mono text-white">{formatCurrency(moneyFrom(typeof payload[0].value === 'number' || typeof payload[0].value === 'string' ? payload[0].value : '0'), currency || 'INR')}</p>
      </div>
    );
  }
  return null;
};

export const SpendingPulse: React.FC = () => {
  const { spendingDataByCurrency, userProfile } = useFinance();
  const currencies = Object.keys(spendingDataByCurrency);
  const [selectedCurrency, setSelectedCurrency] = useState(userProfile.preferences.currency || 'INR');

  useEffect(() => {
    if (currencies.length > 0 && !currencies.includes(selectedCurrency)) {
      setSelectedCurrency(currencies[0]);
    }
  }, [currencies, selectedCurrency]);
  
  const spendingData = spendingDataByCurrency[selectedCurrency] || [];
  const chartData = spendingData.map((entry) => ({ ...entry, value: chartNumber(entry.value || '0') }));

  return (
    <div className="glass-card p-8 flex flex-col h-full group">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h3 className="text-lg font-bold tracking-tight">Spending Pulse</h3>
          <p className="text-[10px] text-white/30 uppercase tracking-widest font-bold">Real-time Analysis</p>
        </div>
        <div className="flex items-center gap-4">
          {currencies.length > 1 && (
            <div className="relative">
              <select
                title="Currency"
                value={selectedCurrency}
                onChange={(e) => setSelectedCurrency(e.target.value)}
                className="appearance-none bg-white/5 border border-white/10 rounded-full px-3 py-1 text-xs font-bold text-white pr-8 focus:outline-none focus:ring-1 focus:ring-accent"
              >
                {currencies.map(c => (
                  <option key={c} value={c} className="bg-[#050508] text-white">{c}</option>
                ))}
              </select>
              <ChevronDown className="w-3 h-3 absolute right-3 top-1/2 -translate-y-1/2 text-white/50 pointer-events-none" />
            </div>
          )}
          <div className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center border border-white/5">
            <div className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
          </div>
        </div>
      </div>

      <div className="flex-1 relative min-h-[240px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              innerRadius={85}
              outerRadius={105}
              paddingAngle={10}
              dataKey="value"
              stroke="none"
              animationBegin={0}
              animationDuration={1500}
            >
              {chartData.map((entry, index) => (
                <Cell 
                  key={`cell-${index}`} 
                  fill={entry.color} 
                  className="hover:opacity-80 transition-opacity cursor-pointer outline-none" 
                />
              ))}
            </Pie>
            <Tooltip content={<CustomTooltip currency={selectedCurrency} />} />
          </PieChart>
        </ResponsiveContainer>
        
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <motion.span 
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="text-5xl font-bold font-display tracking-tighter"
          >
            {spendingData.length}
          </motion.span>
          <span className="text-[10px] text-white/30 font-bold uppercase tracking-[0.2em]">Categories</span>
        </div>
      </div>

      <div className="mt-8 space-y-3">
        {spendingData.slice(0, 5).map((item) => (
          <div key={item.name} className="flex items-center justify-between group/item cursor-pointer">
            <div className="flex items-center gap-3">
              <div className="w-2 h-2 rounded-full shadow-[0_0_8px_currentColor] [background-color:var(--ic)] [color:var(--ic)]" style={{ '--ic': item.color } as React.CSSProperties} />
              <span className="text-xs font-medium text-white/60 group-hover/item:text-white transition-colors">{item.name}</span>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-xs font-mono font-bold">{formatCurrency(money(item.value || '0', 4), selectedCurrency)}</span>
              <div className="w-12 h-1 bg-white/5 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-white/20 [width:var(--bw)]" 
                  style={{ '--bw': `${Decimal.min(new Decimal(item.value || '0').div(2000).mul(100), 100).toFixed(2)}%` } as React.CSSProperties} 
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
