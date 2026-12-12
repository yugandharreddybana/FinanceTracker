import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Wallet, Sparkles, ArrowRight, Users, Globe, Shield } from 'lucide-react';

export function LandingPage() {

  return (
    <div data-testid="page-landing" className="min-h-screen bg-white overflow-x-hidden">
      {/* Nav */}
      <motion.header initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="sticky top-0 z-50 glass border-b border-slate-200/50">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl animated-gradient shadow-lg shadow-emerald-200">
              <Wallet className="h-5 w-5 text-white" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-slate-900">Yugi<span className="text-emerald-600">Finance</span></span>
          </div>
          <div className="hidden md:flex items-center gap-8">
          </div>
          <div className="flex items-center gap-3">
            <Link to="/login" className="hidden sm:inline text-sm font-semibold text-slate-600 hover:text-slate-900 transition-colors px-4 py-2">Sign In</Link>
          </div>
        </div>
      </motion.header>

      {/* Hero */}
      <section className="relative pt-16 pb-24 md:pt-24 md:pb-32 overflow-hidden">
        {/* Decorative blobs */}
        <div className="absolute -top-40 -right-40 h-96 w-96 rounded-full bg-emerald-200/40 blur-3xl" />
        <div className="absolute -bottom-20 -left-40 h-80 w-80 rounded-full bg-violet-200/40 blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[600px] w-[600px] rounded-full bg-cyan-100/30 blur-3xl" />

        <div className="relative mx-auto max-w-7xl px-6 text-center">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-4 py-1.5 mb-8">
              <Sparkles className="h-4 w-4 text-emerald-600" />
              <span className="text-sm font-semibold text-emerald-700">AI-Powered Finance Tracking</span>
            </div>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.1 }}
            className="text-3xl sm:text-5xl lg:text-7xl font-black tracking-tight text-slate-900 leading-[1.1]"
          >
            Your Money,{' '}
            <span className="relative">
              <span className="bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 bg-clip-text text-transparent">Simplified</span>
              <svg className="absolute -bottom-2 left-0 w-full" viewBox="0 0 300 12" fill="none"><path d="M2 10C50 4 150 -2 298 6" stroke="url(#grad)" strokeWidth="3" strokeLinecap="round"/><defs><linearGradient id="grad" x1="0" y1="0" x2="300" y2="0"><stop stopColor="#10b981"/><stop offset="1" stopColor="#06b6d4"/></linearGradient></defs></svg>
            </span>
          </motion.h1>

          <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.3 }}
            className="mx-auto mt-8 max-w-2xl text-lg md:text-xl text-slate-500 leading-relaxed">
            Track expenses, grow investments, and get AI-powered insights — all in one beautiful dashboard.
          </motion.p>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.5 }}
            className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link to="/login"
              className="group inline-flex items-center gap-2.5 rounded-full animated-gradient px-6 py-3 sm:px-8 sm:py-4 text-base sm:text-lg font-bold text-white shadow-xl shadow-emerald-200/50 transition-all hover:shadow-2xl hover:scale-[1.02] w-full sm:w-auto justify-center">
              Start Free
              <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
            </Link>
          </motion.div>

          {/* Stats */}
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.7 }}
            className="mt-20 mx-auto max-w-3xl grid grid-cols-2 md:grid-cols-4 gap-6">
            {[
              { icon: Users, val: '50K+', label: 'Active Users' },
              { icon: Globe, val: '₹500Cr+', label: 'Tracked' },
              { icon: Sparkles, val: '4.9★', label: 'App Rating' },
              { icon: Shield, val: '99.9%', label: 'Uptime' },
            ].map((s, i) => (
              <div key={i} className="glass rounded-2xl p-5 text-center hover:shadow-lg transition-shadow">
                <s.icon className="mx-auto h-5 w-5 text-emerald-500 mb-2" />
                <p className="text-2xl font-extrabold text-slate-900">{s.val}</p>
                <p className="text-xs font-medium text-slate-400 mt-1">{s.label}</p>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24">
        <div className="mx-auto max-w-5xl px-6">
          <motion.div initial={{ opacity: 0, scale: 0.95 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}
            className="rounded-[2rem] animated-gradient p-12 lg:p-16 text-center text-white relative overflow-hidden">
            <div className="absolute top-10 right-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
            <div className="absolute bottom-10 left-10 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
            <h2 className="relative text-3xl sm:text-4xl font-black">Ready to take control?</h2>
            <p className="relative mt-4 text-lg text-white/80 max-w-xl mx-auto">Join 50,000+ users saving smarter every month.</p>
            <Link to="/login" className="relative mt-8 inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 text-lg font-bold text-slate-900 shadow-xl transition-all hover:scale-105 hover:shadow-2xl">
              Get Started Free <ArrowRight className="h-5 w-5" />
            </Link>
          </motion.div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-100 bg-white py-12">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg animated-gradient flex items-center justify-center shadow-md shadow-emerald-200">
                <Wallet className="h-4 w-4 text-white" />
              </div>
              <span className="font-extrabold text-slate-900 tracking-tight">Yugi<span className="text-emerald-600">Finance</span></span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
              <Link to="/privacy" className="text-sm font-medium text-slate-500 hover:text-emerald-600 transition-colors">Privacy</Link>
              <Link to="/terms" className="text-sm font-medium text-slate-500 hover:text-emerald-600 transition-colors">Terms</Link>
              <Link to="/security" className="text-sm font-medium text-slate-500 hover:text-emerald-600 transition-colors">Security</Link>
              <Link to="/contact" className="text-sm font-medium text-slate-500 hover:text-emerald-600 transition-colors">Contact</Link>
            </div>

            <p className="text-sm text-slate-400 font-medium">
              © {new Date().getFullYear()} YugiFinance.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
