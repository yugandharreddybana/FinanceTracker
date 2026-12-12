import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import { useFinance } from '../context/FinanceContext';
import { Brain, Mail, Lock, ArrowRight, Loader2, Eye, EyeOff } from 'lucide-react';

export function LoginPage() {
  const { login, demoLogin } = useFinance();
  const navigate = useNavigate();
  const location = useLocation();
  const DEMO_EMAIL = 'demo@yugifinance.com';
  const DEMO_PASSWORD = 'demo123456';

  const [email, setEmail] = useState(DEMO_EMAIL);
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isDemoLoading, setIsDemoLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const state = location.state as { authMessage?: string } | null;
    if (state?.authMessage) {
      setError(state.authMessage);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const ok = await login(email, password);
      if (ok) navigate('/app/dashboard');
      else setError('Invalid credentials');
    } catch {
      setError('Something went wrong');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div data-testid="page-login" className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-white px-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        {/* Logo */}
        <div className="flex items-center gap-3 mb-12">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-900 shadow-2xl">
            <Brain className="h-7 w-7" />
          </div>
          <div>
            <span className="text-lg font-black tracking-tight">Yugi<span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-cyan-400">Finance</span></span>
            <p className="text-xs text-slate-500 font-medium uppercase tracking-widest">Your Financial Brain</p>
          </div>
        </div>

        <h1 className="text-3xl font-black mb-2">Welcome back</h1>
        <p className="text-slate-400 mb-10">Sign in to your account</p>

        <p className="text-xs text-slate-500 mb-8">Demo account pre-filled: <span className="text-emerald-400 font-mono text-xs">demo@yugifinance.com</span> / <span className="text-emerald-400 font-mono text-xs">demo123456</span></p>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-4 text-sm text-red-400 mb-8">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-3">Email</label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                className="w-full rounded-xl border border-white/10 bg-white/5 py-4 pl-12 pr-4 text-sm font-medium text-white placeholder-slate-500 focus:border-emerald-400 focus:bg-white/10 focus:outline-none transition-all"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="block text-xs font-bold text-slate-400 uppercase">Password</label>
            </div>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                className="w-full rounded-xl border border-white/10 bg-white/5 py-4 pl-12 pr-12 text-sm font-medium text-white placeholder-slate-500 focus:border-emerald-400 focus:bg-white/10 focus:outline-none transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors"
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading || isDemoLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-4 text-sm font-black text-slate-900 shadow-2xl shadow-white/10 transition-all hover:shadow-white/20 hover:scale-[1.02] active:scale-95 disabled:opacity-60 disabled:shadow-none"
          >
            {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <>Sign In <ArrowRight className="h-5 w-5" /></>}
          </button>
        </form>

        <button
          type="button"
          data-testid="login-demo-button"
          disabled={isLoading || isDemoLoading}
          onClick={async () => {
            setError('');
            setIsDemoLoading(true);
            try {
              const ok = await demoLogin();
              if (ok) navigate('/app/dashboard');
              else setError('Demo login failed');
            } catch {
              setError('Demo login is unavailable');
            } finally {
              setIsDemoLoading(false);
            }
          }}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 py-3 text-sm font-bold text-slate-200 transition-all hover:bg-white/10 disabled:opacity-60"
        >
          {isDemoLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Try demo account'}
        </button>

        <p className="mt-8 text-center text-sm text-slate-500">
          New here?{' '}
          <Link to="/signup" className="font-bold text-emerald-400 hover:text-emerald-300">Create one free</Link>
        </p>
      </motion.div>
    </div>
  );
}
