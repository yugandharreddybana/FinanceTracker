import { Link } from 'react-router-dom';
import { Brain, ArrowRight } from 'lucide-react';

export function LandingPage() {
  return (
    <div data-testid="page-landing" className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white px-6">
      {/* Logo — financial brain */}
      <div className="flex items-center gap-3 rounded-2xl bg-white/5 p-5 shadow-xl border border-white/10 mb-16 backdrop-blur-md">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-slate-900 shadow-2xl">
          <Brain className="h-7 w-7" />
        </div>
        <div>
          <span className="text-xl font-black tracking-tight">Yugi<span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-cyan-400">Finance</span></span>
          <p className="text-xs text-slate-400 font-medium uppercase tracking-widest">Your Financial Brain</p>
        </div>
      </div>

      {/* Sign in button — the only action */}
      <Link to="/login" className="inline-flex items-center gap-2.5 rounded-full bg-white px-10 py-4 text-lg font-black text-slate-900 shadow-2xl shadow-white/10 transition-all hover:shadow-white/20 hover:scale-[1.02] active:scale-95">
        Sign In
        <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
      </Link>
    </div>
  );
}
