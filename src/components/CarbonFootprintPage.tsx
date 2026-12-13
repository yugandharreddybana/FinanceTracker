import React from 'react';

export const CarbonFootprintPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
          </svg>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Carbon Footprint</h1>
          <p className="text-slate-600 dark:text-slate-400">
            Track and analyze your carbon footprint from spending and transactions.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Total Emissions</h3>
          <div className="mt-2">
            <p className="text-3xl font-bold text-slate-900 dark:text-white">0.0 tCO₂e</p>
            <p className="text-xs text-slate-500">This month</p>
          </div>
        </div>
        <div className="bg-white dark:bg-bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Category Breakdown</h3>
          <div className="mt-4 space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Transport</span>
              <span className="text-slate-900 dark:text-white">0.0 tCO₂e</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Energy</span>
              <span className="text-slate-900 dark:text-white">0.0 tCO₂e</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Food</span>
              <span className="text-slate-900 dark:text-white">0.0 tCO₂e</span>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Goal</h3>
          <div className="mt-4">
            <p className="text-sm text-slate-900 dark:text-white">Reduce by 10% this quarter</p>
            <div className="mt-2 h-2 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 w-0" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CarbonFootprintPage;
