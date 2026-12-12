import { Link } from 'react-router-dom';
import { Brain, ArrowRight } from 'lucide-react';

export function LandingPage() {
  return (
    <div data-testid="page-landing" className="min-h-screen bg-slate-50 flex flex-col items-center justify-center text-slate-900">
      {/* Logo — financial brain */}
      <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm border border-slate-200 mb-12">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600 shadow-lg shadow-emerald-200/50">
          <Brain className="h-6 w-6 text-white" />
        </div>
        <div>
          <span className="text-xl font-extrabold tracking-tight">Yugi<span className="text-emerald-600">Finance</span></span>
          <p className="text-xs text-slate-500 font-medium uppercase tracking-wider">Your Financial Brain</p>
        </div>
      </div>

      {/* Sign in button — the only action */}
      <Link to="/login" className="inline-flex items-center gap-2.5 rounded-full animated-gradient px-8 py-4 text-lg font-bold text-white shadow-xl shadow-emerald-200/50 transition-all hover:shadow-2xl hover:scale-[1.02]">
        Sign In
        <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
      </Link>
    </div>
  );
}
