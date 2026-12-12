import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useFinance } from '../context/FinanceContext';
import { Brain, Mail, Lock, User, ArrowRight, Loader2, Eye, EyeOff } from 'lucide-react';

export function SignupPage() {
  const { signup } = useFinance();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setIsLoading(true);
    try {
      const ok = await signup(name, email, password);
      if (ok) navigate('/app/dashboard');
      else setError('Failed to create account');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div data-testid="page-signup" className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-white px-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="flex items-center gap-3 mb-12">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-900 shadow-2xl">
            <Brain className="h-7 w-7" />
          </div>
          <div>
            <span className="text-lg font-black tracking-tight">Yugi<span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-cyan-400">Finance</span></span>
            <p className="text-xs text-slate-500 font-medium uppercase tracking-widest">Your Financial Brain</p>
          </div>
        </div>

        <h1 className="text-3xl font-black mb-2">Create your account</h1>
        <p className="text-slate-400 mb-10">Start tracking money with decimal-safe ledgers</p>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-4 text-sm text-red-400 mb-8">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-3">Full Name</label>
            <div className="relative">
              <User className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Yugandhar Reddy"
                required
                className="w-full rounded-xl border border-white/10 bg-white/5 py-4 pl-12 pr-4 text-sm font-medium text-white placeholder-slate-500 focus:border-emerald-400 focus:bg-white/10 focus:outline-none transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-3">Email</label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                className="w-full rounded-xl border border-white/10 bg-white/5 py-4 pl-12 pr-4 text-sm font-medium text-white placeholder-slate-500 focus:border-emerald-400 focus:bg-white/10 focus:outline-none transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-3">Password</label>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 characters"
                required
                minLength={8}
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

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-3">Confirm Password</label>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm your password"
                required
                minLength={8}
                className="w-full rounded-xl border border-white/10 bg-white/5 py-4 pl-12 pr-4 text-sm font-medium text-white placeholder-slate-500 focus:border-emerald-400 focus:bg-white/10 focus:outline-none transition-all"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-4 text-sm font-black text-slate-900 shadow-2xl shadow-white/10 transition-all hover:shadow-white/20 hover:scale-[1.02] active:scale-95 disabled:opacity-60"
          >
            {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <>Create Account <ArrowRight className="h-5 w-5" /></>}
          </button>
        </form>

        <p className="mt-8 text-center text-sm text-slate-500">
          Already have an account?{' '}
          <Link to="/login" className="font-bold text-emerald-400 hover:text-emerald-300">Sign in</Link>
        </p>
      </motion.div>
    </div>
  );
}
