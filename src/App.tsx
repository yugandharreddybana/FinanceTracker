import React, { useState, useEffect, useLayoutEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { SmartAddModal } from './components/SmartAddModal';
import { LandingPage } from './components/LandingPage';
import { LoginPage } from './components/LoginPage';
import { SignupPage } from './components/SignupPage';
import { ForgotPasswordPage } from './components/ForgotPasswordPage';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { InfoPage } from './components/InfoPage';
// Lazy-loaded page components — reduces initial bundle size
const Dashboard = lazy(() => import('./components/Dashboard').then(m => ({ default: m.Dashboard })));
const TransactionsPage = lazy(() => import('./components/TransactionsPage').then(m => ({ default: m.TransactionsPage })));
const BankAccountsPage = lazy(() => import('./components/BankAccountsPage').then(m => ({ default: m.BankAccountsPage })));
const BudgetsPage = lazy(() => import('./components/BudgetsPage').then(m => ({ default: m.BudgetsPage })));
const SavingsPage = lazy(() => import('./components/SavingsPage').then(m => ({ default: m.SavingsPage })));
const RecurringPage = lazy(() => import('./components/RecurringPage').then(m => ({ default: m.RecurringPage })));
const NetWorthPage = lazy(() => import('./components/NetWorthPage').then(m => ({ default: m.NetWorthPage })));
const HealthScorePage = lazy(() => import('./components/HealthScorePage').then(m => ({ default: m.HealthScorePage })));
const CarbonFootprintPage = lazy(() => import('./components/CarbonFootprintPage').then(m => ({ default: m.CarbonFootprintPage })));
const CategoriesPage = lazy(() => import('./components/CategoriesPage').then(m => ({ default: m.CategoriesPage })));
const AIInsightsPage = lazy(() => import('./components/AIInsightsPage').then(m => ({ default: m.AIInsightsPage })));
const IncomeAnalyticsPage = lazy(() => import('./components/IncomeAnalyticsPage').then(m => ({ default: m.IncomeAnalyticsPage })));
const MonthlyReview = lazy(() => import('./components/MonthlyReview').then(m => ({ default: m.MonthlyReview })));
const LoansPage = lazy(() => import('./components/LoansPage').then(m => ({ default: m.LoansPage })));
const SettingsPage = lazy(() => import('./components/SettingsPage').then(m => ({ default: m.SettingsPage })));
const InvestmentPage = lazy(() => import('./components/InvestmentPage').then(m => ({ default: m.InvestmentPage })));
const ForecastingPage = lazy(() => import('./components/ForecastingPage').then(m => ({ default: m.ForecastingPage })));
const TaxEnginePage = lazy(() => import('./components/TaxEnginePage').then(m => ({ default: m.TaxEnginePage })));
const ReportBuilderPage = lazy(() => import('./components/ReportBuilderPage').then(m => ({ default: m.ReportBuilderPage })));
const AuditLogPage = lazy(() => import('./components/AuditLogPage').then(m => ({ default: m.AuditLogPage })));
const FamilyPage = lazy(() => import('./components/FamilyPage').then(m => ({ default: m.FamilyPage })));
const ApprovalsPage = lazy(() => import('./components/ApprovalsPage').then(m => ({ default: m.ApprovalsPage })));
const ModuleAPanel = lazy(() => import('./components/ModuleAPanel').then(m => ({ default: m.ModuleAPanel })));
const SubscriptionsModulePanel = lazy(() => import('./components/SubscriptionsModulePanel').then(m => ({ default: m.SubscriptionsModulePanel })));
const TradingModulePanel = lazy(() => import('./components/TradingModulePanel').then(m => ({ default: m.TradingModulePanel })));
const EnterpriseModulesPanel = lazy(() => import('./components/EnterpriseModulesPanel').then(m => ({ default: m.EnterpriseModulesPanel })));
import { FinanceProvider, useFinance } from './context/FinanceContext';
import { DemoModeBanner } from './components/DemoModeBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AnimatePresence, motion } from 'motion/react';
import { cn, formatCurrency, safeStorage } from './lib/utils';
import { Decimal, money } from '../shared/money';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { CommandPalette } from './components/CommandPalette';
import { FinancePageLoadingShell, FinanceDataErrorBanner } from './components/PageStates';
import { NotificationCenter, Notification as AppNotification } from './components/NotificationCenter';
import { LayoutDashboard, Wallet, Receipt, CreditCard, PieChart, TrendingUp, Settings, LogOut, Bell, Sparkles, X, Command, Search, WifiOff, Activity, Leaf, Shield, History, Globe2, FileText, BarChart3, Calculator, UserCircle, Briefcase, HeartPulse, HelpCircle, AlertCircle, Calendar, CheckCircle2, AlertTriangle, TrendingDown, Plus } from 'lucide-react';
import { aiService, AIInsight } from './services/aiService';
import { ToastProvider } from './components/Toast';

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <Router>
          <FinanceProvider>
            <MainApp />
          </FinanceProvider>
        </Router>
      </ToastProvider>
    </ErrorBoundary>
  );
}

function MainApp() {
  const {
    isLoggedIn,
    authReady,
    userProfile,
    transactions,
    budgets,
    isOffline,
    updateUserProfile,
    clearDataForNewUser,
    refreshData,
    logout,
    financeHydrated,
    dataRefreshError,
    clearDataRefreshError,
  } = useFinance();
  const location = useLocation();
  const navigate = useNavigate();

  // A2: Derive activeTab directly from URL — no useState, no localStorage
  const activeTab = location.pathname.split('/')[2] || 'dashboard';

  // Prevent redirect-to-login flash while FinanceProvider session bootstrap is in flight
  const authChecking = !authReady;
  const [showDemo, setShowDemo] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const saved = localStorage.getItem('yugi_finance_notifications');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  const [isAIProcessing, setIsAIProcessing] = useState(false);
  const [isSmartAddOpen, setIsSmartAddOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useLayoutEffect(() => {
    const stored = safeStorage.getItem('ft_dark');
    if (stored === '1') document.documentElement.classList.add('dark');
    else if (stored === '0') document.documentElement.classList.remove('dark');
  }, []);

  useLayoutEffect(() => {
    if (!isLoggedIn) return;
    const stored = safeStorage.getItem('ft_dark');
    if (stored !== null) return;
    document.documentElement.classList.toggle('dark', userProfile.preferences?.theme === 'dark');
  }, [isLoggedIn, userProfile.preferences?.theme]);

  // Handle refresh and initial load
  useEffect(() => {
    if (isLoggedIn) {
      refreshData();
    }
  }, [isLoggedIn, refreshData]);

  // Track latest transactions in a ref to avoid stale closure in AI insights polling
  const txRef = useRef(transactions);
  useEffect(() => { txRef.current = transactions; }, [transactions]);

  // Sync AI Insights as real-time notifications — deps on isLoggedIn only; reads txRef.current inside
  useEffect(() => {
    if (!isLoggedIn) return;

    const fetchRealTimeInsights = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (txRef.current.length < 5) return;
      setIsAIProcessing(true);
      try {
        const insights = await aiService.getInsights(txRef.current.slice(0, 50));

        const newNotifications: AppNotification[] = insights.map((insight: AIInsight) => ({
          id: crypto.randomUUID(),
          title: insight.title,
          message: insight.description,
          type: insight.type === 'ALERT' ? 'warning' :
            insight.type === 'WIN' ? 'success' :
              insight.type === 'TIP' ? 'info' : 'alert',
          time: insight.date || 'Just now',
          createdAt: Date.now(),
          navigateTo: '/app/insights',
          read: false,
          icon: insight.type === 'ALERT' ? AlertTriangle :
            insight.type === 'WIN' ? TrendingUp :
              insight.type === 'TIP' ? Sparkles : BarChart3
        }));

        setNotifications(prev => {
          // L9: Check ALL existing notifications for dedup, not just first 10
          const existingTitles = new Set(prev.map(n => n.title));
          const uniqueNew = newNotifications.filter(n => !existingTitles.has(n.title));
          return [...uniqueNew, ...prev].slice(0, 50);
        });
      } catch (err) {
        console.error("Failed to fetch real-time insights:", err);
      } finally {
        setIsAIProcessing(false);
      }
    };

    // L8: 30-second initial delay before first fetch to avoid burning quota on every login
    const initialDelay = setTimeout(fetchRealTimeInsights, 30000);
    const interval = setInterval(fetchRealTimeInsights, 300000);
    return () => {
      clearTimeout(initialDelay);
      clearInterval(interval);
    };
  }, [isLoggedIn]);

  // Persist notifications across sessions
  useEffect(() => {
    localStorage.setItem('yugi_finance_notifications', JSON.stringify(notifications.slice(0, 50)));
  }, [notifications]);

  useEffect(() => {
    if (!isLoggedIn) return;

    const budgetNotifications = budgets
      .map((budget) => {
        const effectiveLimit = new Decimal(budget.limit || '0').add(budget.rolloverAmount || '0');
        if (!effectiveLimit.gt(0)) return null;

        const progress = new Decimal(budget.spent || '0').div(effectiveLimit);
        if (progress.lt('0.85')) return null;

        const overBy = Decimal.max(new Decimal(0), new Decimal(budget.spent || '0').sub(effectiveLimit));
        const title = `Budget alert: ${budget.category}`;
        const message = progress.gte(1)
          ? `${budget.category} is over budget by ${formatCurrency(money(overBy, 4), budget.currency || 'INR')}.`
          : `${budget.category} has reached ${progress.mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toFixed(0)}% of its budget.`;

        return {
          id: `budget-${budget.id}-${progress.gte(1) ? 'over' : 'warning'}`,
          title,
          message,
          type: 'warning' as const,
          time: 'Just now',
          createdAt: Date.now(),
          navigateTo: '/app/budgets',
          read: false,
          icon: AlertTriangle,
        };
      })
      .filter(Boolean) as AppNotification[];

    if (budgetNotifications.length === 0) return;

    setNotifications((prev) => {
      const existing = new Set(prev.map((notification) => notification.id));
      // Deduplicate against itself FIRST to prevent adding two copies of the same notification key simultaneously
      const uniqueNew = Array.from(new Map(budgetNotifications.map(n => [n.id, n])).values());
      const incoming = uniqueNew.filter((notification) => !existing.has(notification.id));
      return incoming.length > 0 ? [...incoming, ...prev].slice(0, 50) : prev;
    });
  }, [budgets, isLoggedIn]);

  const unreadBellCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!location.pathname.startsWith('/app')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !typing) {
        e.preventDefault();
        setIsCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [location.pathname]);

  // Keep a stable ref to logout so the inactivity timer doesn't recreate on every render
  const logoutRef = useRef(logout);
  useEffect(() => { logoutRef.current = logout; }, [logout]);

  // Inactivity auto-logout (1 hour) — B8: show notification 2 sec before logout
  useEffect(() => {
    if (!isLoggedIn) return;

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const resetTimer = () => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        // B8: Show the notification first, then log out after a short delay
        setNotifications(prev => [...prev, {
          id: crypto.randomUUID(),
          title: 'Session Expired',
          message: 'You have been logged out due to 1 hour of inactivity.',
          type: 'warning' as const,
          time: 'Just now',
          createdAt: Date.now(),
          read: false,
          icon: AlertTriangle
        }]);
        setTimeout(() => logoutRef.current(), 2000);
      }, 3600000);
    };

    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
    events.forEach(event => document.addEventListener(event, resetTimer));

    resetTimer();

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      events.forEach(event => document.removeEventListener(event, resetTimer));
    };
    // A5: Only depend on isLoggedIn; use logoutRef.current() inside
  }, [isLoggedIn]);

  // Toast error listener — surfaces FinanceContext CRUD errors in the notification bell
  useEffect(() => {
    const handleToastError = (e: Event) => {
      const { message } = (e as CustomEvent).detail;
      setNotifications(prev => [...prev, {
        id: crypto.randomUUID(),
        title: 'Error',
        message,
        type: 'warning' as const,
        time: 'Just now',
        createdAt: Date.now(),
        read: false,
        icon: AlertCircle
      }]);
    };
    window.addEventListener('finance-toast-error', handleToastError);
    return () => window.removeEventListener('finance-toast-error', handleToastError);
  }, []);

  useEffect(() => {
    const handleAuthExpired = (event: Event) => {
      if (!isLoggedIn) return;

      const message = (event as CustomEvent<{ message?: string }>).detail?.message || 'Your session expired. Please sign in again.';
      const email = userProfile.email;

      clearDataForNewUser(email);
      safeStorage.remove('yugi_finance_notifications');
      safeStorage.remove('ft_oracle_messages');
      setNotifications([]);
      navigate('/login', { replace: true, state: { authMessage: message } });
    };

    window.addEventListener('auth:expired', handleAuthExpired);
    return () => window.removeEventListener('auth:expired', handleAuthExpired);
  }, [clearDataForNewUser, isLoggedIn, navigate, userProfile.email]);

  // Navigate to a tab — URL is the source of truth; activeTab derives automatically
  const handleNavigate = useCallback((tab: string) => {
    navigate(`/app/${tab}`);
  }, [navigate]);

  const renderPage = () => {
    switch (activeTab) {
      case 'dashboard': return <Dashboard key="dashboard" />;
      case 'transactions': return <TransactionsPage key="transactions" />;
      case 'accounts': return <BankAccountsPage key="accounts" />;
      case 'budgets': return <BudgetsPage key="budgets" />;
      case 'savings': return <SavingsPage key="savings" />;
      case 'recurring': return <RecurringPage key="recurring" />;
      case 'loans': return <LoansPage key="loans" />;
      case 'networth': return <NetWorthPage key="networth" />;
      case 'health': return <HealthScorePage key="health" />;
      case 'carbon': return <CarbonFootprintPage key="carbon" />;
      case 'categories': return <CategoriesPage key="categories" />;
      case 'insights': return <AIInsightsPage key="insights" />;
      case 'income': return <IncomeAnalyticsPage key="income" />;
      case 'review': return <MonthlyReview key="review" />;
      case 'investments': return <InvestmentPage key="investments" />;
      case 'forecasting': return <ForecastingPage key="forecasting" />;
      case 'tax': return <TaxEnginePage key="tax" />;
      case 'reports': return <ReportBuilderPage key="reports" />;
      case 'audit': return <AuditLogPage key="audit" />;
      case 'family': return <FamilyPage key="family" />;
      case 'settings': return <SettingsPage key="settings" />;
      case 'approvals': return <ApprovalsPage key="approvals" />;
      case 'modules': return (
        <div key="modules" className="space-y-6 p-4">
          <ModuleAPanel />
          <SubscriptionsModulePanel />
          <TradingModulePanel />
          <EnterpriseModulesPanel />
        </div>
      );
      default:
        // U12: Known empty/undefined tabs default to dashboard; truly unknown tabs show 404
        if (!activeTab || activeTab === 'dashboard') return <Dashboard key="dashboard" />;
        return (
          <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 px-4" data-testid="page-not-found">
            <div className="text-6xl" aria-hidden>🔍</div>
            <h2 className="text-2xl font-bold text-slate-900">Page Not Found</h2>
            <p className="text-slate-500 text-center max-w-md">The page you&apos;re looking for doesn&apos;t exist.</p>
            <button type="button" onClick={() => handleNavigate('dashboard')} className="px-6 py-3 rounded-2xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 transition-all">Go to Dashboard</button>
          </div>
        );
    }
  };

  const renderContent = () => renderPage();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#020617] dark:text-slate-100 selection:bg-emerald-500/25">
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={
          authChecking ? null :
          !isLoggedIn ? (
            <LandingPage key="landing" />
          ) : <Navigate to="/app/dashboard" replace />
        } />
        <Route path="/login" element={
          authChecking ? null :
          !isLoggedIn ? (
            <LoginPage key="login" />
          ) : <Navigate to="/app/dashboard" replace />
        } />
        <Route path="/signup" element={
          authChecking ? null :
          !isLoggedIn ? (
            <SignupPage key="signup" />
          ) : <Navigate to="/app/dashboard" replace />
        } />
        <Route path="/forgot-password" element={
          authChecking ? null :
          !isLoggedIn ? (
            <ForgotPasswordPage
              key="forgot-password"
              onBackToLogin={() => navigate('/login')}
              onBackToHome={() => navigate('/')}
            />
          ) : <Navigate to="/app/dashboard" replace />
        } />
        <Route path="/reset-password" element={
          authChecking ? null :
          !isLoggedIn ? (
            <ResetPasswordPage key="reset-password" />
          ) : <Navigate to="/app/dashboard" replace />
        } />
        <Route path="/privacy" element={<InfoPage variant="privacy" />} />
        <Route path="/terms" element={<InfoPage variant="terms" />} />
        <Route path="/security" element={<InfoPage variant="security" />} />
        <Route path="/contact" element={<InfoPage variant="contact" />} />

        <Route path="/app/*" element={
          authChecking ? null :
          isLoggedIn ? (
            <div key="app-main" className="flex h-screen overflow-hidden bg-slate-50/80 text-slate-800">
              <Sidebar mobileOpen={mobileMenuOpen} onMobileClose={() => setMobileMenuOpen(false)} />

              <div className="flex-1 flex flex-col overflow-hidden min-w-0">
                <TopBar
                  onSmartAdd={() => setIsSmartAddOpen(true)}
                  onMenuToggle={() => setMobileMenuOpen(true)}
                  onNotifications={() => setIsNotificationsOpen(true)}
                  onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
                  unreadNotificationCount={unreadBellCount}
                />
                <DemoModeBanner email={userProfile.email} />

                <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 bg-slate-50/50 dark:bg-slate-950/40">
                  {isOffline && (
                    <div
                      data-testid="offline-banner"
                      className="mb-4 rounded-2xl border border-slate-200 bg-slate-900 px-4 py-3 text-sm font-semibold text-white dark:border-slate-700"
                      role="status"
                    >
                      You appear to be offline. Showing cached data; reconnect to refresh balances.
                    </div>
                  )}
                  <div className="mx-auto max-w-[1600px] space-y-4">
                    {dataRefreshError && (
                      <FinanceDataErrorBanner
                        message={dataRefreshError}
                        onRetry={() => refreshData()}
                        onDismiss={clearDataRefreshError}
                      />
                    )}
                    {!financeHydrated ? (
                      <FinancePageLoadingShell />
                    ) : (
                      <Suspense fallback={
                        <div data-testid="route-lazy-loading" className="flex items-center justify-center min-h-[50vh]">
                          <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" aria-hidden />
                        </div>
                      }>
                        <AnimatePresence mode="wait">
                          {renderContent()}
                        </AnimatePresence>
                      </Suspense>
                    )}
                  </div>
                </main>
              </div>

              {/* Mobile FAB */}
              <motion.button data-testid="mobile-smart-add-fab" onClick={() => setIsSmartAddOpen(true)}
                whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}
                className="lg:hidden fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full animated-gradient text-white shadow-2xl shadow-emerald-300/40">
                <Plus className="h-6 w-6" />
              </motion.button>

              <SmartAddModal open={isSmartAddOpen} onClose={() => setIsSmartAddOpen(false)} />

              <NotificationCenter
                isOpen={isNotificationsOpen}
                onClose={() => setIsNotificationsOpen(false)}
                notifications={notifications}
                onMarkAsRead={(id) => setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n))}
                onMarkAllRead={() => setNotifications(prev => prev.map(n => ({ ...n, read: true })))}
                onNavigate={(path) => { navigate(path); setIsNotificationsOpen(false); }}
                onClearAll={() => setNotifications([])}
              />

              <CommandPalette
                isOpen={isCommandPaletteOpen}
                onClose={() => setIsCommandPaletteOpen(false)}
                onNavigate={handleNavigate}
                onSmartAdd={() => setIsSmartAddOpen(true)}
              />

              {/* Floating AI Insights Button */}
              <motion.button
                data-testid="floating-ai-oracle-button"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => setIsChatOpen(true)}
                className="fixed bottom-20 right-8 w-14 h-14 rounded-2xl bg-white border border-slate-200 hover:border-emerald-300 flex items-center justify-center transition-all z-[80] shadow-2xl"
              >
                <Sparkles className="w-5 h-5 text-emerald-500 animate-pulse" />
              </motion.button>

              {/* Floating Chatbot Window */}
              <AnimatePresence>
                {isChatOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9, y: 20, x: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: 20, x: 20 }}
                    className="fixed bottom-20 right-4 sm:right-8 z-[150] w-[min(100vw-2rem,28rem)] max-h-[min(100vh-6rem,600px)] h-[min(100vh-6rem,600px)] shadow-[0_0_50px_rgba(0,0,0,0.15)] bg-white rounded-3xl overflow-hidden border border-slate-100 flex flex-col"
                  >
                    <AIInsightsPage compact onClose={() => setIsChatOpen(false)} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : <Navigate to="/login" replace state={{ authMessage: 'Your session has expired. Please sign in again.' }} />
        } />
      </Routes>

      <AnimatePresence>
        {showDemo && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowDemo(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-5xl aspect-video bg-card rounded-3xl overflow-hidden border border-white/10 shadow-2xl"
            >
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/90">
                <div className="w-24 h-24 rounded-full bg-white/10 flex items-center justify-center mb-6 border border-white/20">
                  <svg viewBox="0 0 24 24" className="w-12 h-12 text-white/60 ml-1" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
                <p className="text-white/60 text-lg font-semibold tracking-wide">Demo coming soon</p>
                <p className="text-white/30 text-sm mt-2">We're putting the finishing touches on our walkthrough video.</p>
              </div>
              <button
                onClick={() => setShowDemo(false)}
                title="Close demo"
                className="absolute top-6 right-6 w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center hover:bg-white/10 transition-all"
              >
                <X className="w-6 h-6" />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
