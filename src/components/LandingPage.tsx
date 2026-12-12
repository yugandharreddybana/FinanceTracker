import { Link } from 'react-router-dom';
import { Brain, ArrowRight } from 'lucide-react';

export function LandingPage() {
  return (
    <div data-testid="page-landing" className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white px-6">
      <div className="flex items-center gap-3 rounded-2xl bg-white/5 p-5 shadow-xl border border-white/10 mb-10 backdrop-blur-md">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-slate-900 shadow-2xl">
          <Brain className="h-7 w-7" />
        </div>
        <div>
          <span className="text-xl font-black tracking-tight">Yugi<span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-cyan-400">Finance</span></span>
          <p className="text-xs text-slate-400 font-medium uppercase tracking-widest">Your Financial Brain</p>
        </div>
      </div>

      <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-center mb-4">
        Your Money, <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-cyan-400">Clarified</span>
      </h1>
      <p className="text-slate-400 text-center max-w-lg mb-12">
        Track accounts, budgets, and goals with decimal-safe precision.
      </p>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        <Link to="/signup" className="inline-flex items-center gap-2.5 rounded-full bg-white px-10 py-4 text-lg font-black text-slate-900 shadow-2xl shadow-white/10 transition-all hover:shadow-white/20 hover:scale-[1.02] active:scale-95">
          Get Started
          <ArrowRight className="h-5 w-5" />
        </Link>
        <Link to="/login" className="inline-flex items-center gap-2.5 rounded-full border border-white/20 px-10 py-4 text-lg font-bold text-white transition-all hover:bg-white/10">
          Sign In
        </Link>
      </div>
    </div>
  );
}
