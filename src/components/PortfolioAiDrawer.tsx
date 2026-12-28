import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useToast } from '../context/ToastContext';
import { getPrivacyPreferences, savePrivacyPreferences } from '../utils/analytics';
import { convertCentsValue } from '../utils/currencyConversion';
import { formatCentsExact } from '../utils/finance';
import { AURELIS_EASE } from './MotionPrimitives';

export type PortfolioRiskProfile = 'conservative' | 'balanced' | 'growth';
export type PortfolioHorizon = '3y' | '5y' | '10y+';

interface PortfolioRiskSnapshot {
  holdings_count: number;
  total_value_cents: number;
  total_cost_cents: number;
  unrealised_pnl_cents: number;
  total_return_pct: number;
  weighted_day_change_pct: number;
  liquid_cash_cents: number;
  cash_to_portfolio_pct: number;
  hhi_score: number;
  effective_positions: number;
  diversification_label: string;
  top_holding: { symbol: string; name: string; weight_pct: number; category: string } | null;
  top_category: { category: string; label: string; weight_pct: number } | null;
}

interface PortfolioAiInsights {
  executive_summary: string;
  risk_score: number;
  risk_band: 'low' | 'moderate' | 'elevated' | 'high';
  diversification_verdict: string;
  key_risks: Array<{
    title: string;
    severity: 'high' | 'medium' | 'watch';
    exposure: string;
    detail: string;
    mitigation: string;
  }>;
  recommendations: Array<{
    title: string;
    priority: 'high' | 'medium' | 'low';
    category: string;
    rationale: string;
    action_step: string;
  }>;
  rebalancing_targets: Array<{
    asset_class: string;
    current_pct: number;
    target_pct: number;
    delta_pct: number;
    note: string;
  }>;
  model: string;
  generated_at: string;
  risk_profile: PortfolioRiskProfile;
  horizon: PortfolioHorizon;
  display_currency: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  model?: string;
}

interface PortfolioAiDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Optional version counter to prompt refreshing when holdings change */
  portfolioVersion?: number;
}

const RISK_PROFILES: Array<{ id: PortfolioRiskProfile; label: string; hint: string }> = [
  { id: 'conservative', label: 'Conservative', hint: 'Capital preservation & income' },
  { id: 'balanced', label: 'Balanced', hint: 'Steady growth & ballast' },
  { id: 'growth', label: 'Growth', hint: 'Long-term appreciation' },
];

const HORIZONS: Array<{ id: PortfolioHorizon; label: string }> = [
  { id: '3y', label: '3Y' },
  { id: '5y', label: '5Y' },
  { id: '10y+', label: '10Y+' },
];

const QUICK_PROMPTS = [
  'Where is my biggest concentration risk right now?',
  'How should I rebalance for my selected profile?',
  'What happens if equities drop 20%?',
  'Is my liquid cash cushion sufficient?',
];

const RISK_BAND_META: Record<
  PortfolioAiInsights['risk_band'],
  { label: string; textClass: string; barColor: string }
> = {
  low: {
    label: 'Low Risk',
    textClass: 'text-[#186F50] dark:text-[#54C99A]',
    barColor: '#186F50',
  },
  moderate: {
    label: 'Moderate Risk',
    textClass: 'text-[#8F610C] dark:text-[#E6BD72]',
    barColor: '#A58A60',
  },
  elevated: {
    label: 'Elevated Risk',
    textClass: 'text-[#9A4E10] dark:text-[#F29D52]',
    barColor: '#C97028',
  },
  high: {
    label: 'High Risk',
    textClass: 'text-[#B83232] dark:text-[#F07878]',
    barColor: '#B83232',
  },
};

export function PortfolioAiDrawer({ open, onClose, portfolioVersion = 0 }: PortfolioAiDrawerProps) {
  const { user, refreshUser } = useAuth();
  const { currency, rateFromBase } = useCurrency();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'analysis' | 'chat'>('analysis');
  const [riskProfile, setRiskProfile] = useState<PortfolioRiskProfile>('balanced');
  const [horizon, setHorizon] = useState<PortfolioHorizon>('5y');

  const [statusLoading, setStatusLoading] = useState(false);
  const [aiConsented, setAiConsented] = useState(user?.ai_consent_enabled === 1);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [snapshot, setSnapshot] = useState<PortfolioRiskSnapshot | null>(null);

  const [enablingConsent, setEnablingConsent] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [insights, setInsights] = useState<PortfolioAiInsights | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const lastAutoKeyRef = useRef<string>('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // Sync Escape key and body scroll lock when drawer is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const focusTimer = setTimeout(() => closeButtonRef.current?.focus(), 80);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, chatSending]);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await apiClient.get<{
        ai_consent_enabled: boolean;
        gemini_configured: boolean;
        risk_snapshot: PortfolioRiskSnapshot;
      }>('/investments/ai-status');
      setAiConsented(Boolean(res.ai_consent_enabled));
      setGeminiConfigured(Boolean(res.gemini_configured));
      setSnapshot(res.risk_snapshot);
      return res;
    } catch {
      return null;
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const runAnalysis = useCallback(
    async (opts?: {
      profile?: PortfolioRiskProfile;
      horizon?: PortfolioHorizon;
      forceToast?: boolean;
    }) => {
      const activeProfile = opts?.profile ?? riskProfile;
      const activeHorizon = opts?.horizon ?? horizon;
      setAnalyzing(true);
      setAnalysisError(null);
      try {
        const res = await apiClient.post<{
          insights: PortfolioAiInsights;
          risk_snapshot: PortfolioRiskSnapshot;
        }>(
          '/investments/ai-insights',
          {
            currency,
            fx_rate: rateFromBase,
            risk_profile: activeProfile,
            horizon: activeHorizon,
            force_refresh: Boolean(opts?.forceToast),
          },
          { timeoutMs: 35_000 }
        );
        setInsights(res.insights);
        setSnapshot(res.risk_snapshot);
        lastAutoKeyRef.current = `${portfolioVersion}:${activeProfile}:${activeHorizon}:${currency}`;
        if (opts?.forceToast) {
          pushToast({
            title: 'Portfolio risk review updated',
            description: `Calibrated for ${activeProfile} profile (${activeHorizon} horizon).`,
          });
        }
      } catch (err) {
        if (err instanceof ApiError && err.code === 'AI_CONSENT_REQUIRED') {
          setAiConsented(false);
        } else {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          const msg =
            err instanceof ApiError
              ? err.detail
              : isAbort
                ? 'Gemini portfolio analysis timed out. Click Retry Analysis to run again.'
                : 'Unable to run Gemini portfolio analysis right now.';
          setAnalysisError(msg);
        }
      } finally {
        setAnalyzing(false);
      }
    },
    [riskProfile, horizon, currency, rateFromBase, portfolioVersion, pushToast]
  );

  // Load status and trigger initial analysis once when opened (if consented & holdings exist)
  useEffect(() => {
    if (!open) return;
    let active = true;
    void loadStatus().then((res) => {
      if (!active || !res) return;
      const attemptKey = `${portfolioVersion}:${riskProfile}:${horizon}:${currency}`;
      if (
        res.ai_consent_enabled &&
        res.gemini_configured &&
        res.risk_snapshot.holdings_count > 0 &&
        !insights &&
        lastAutoKeyRef.current !== attemptKey
      ) {
        lastAutoKeyRef.current = attemptKey;
        void runAnalysis();
      }
    });
    return () => {
      active = false;
    };
  }, [open, loadStatus, portfolioVersion, riskProfile, horizon, currency, insights, runAnalysis]);

  const handleEnableConsentAndAnalyze = async () => {
    setEnablingConsent(true);
    setAnalysisError(null);
    try {
      await apiClient.post('/privacy/consent', {
        method: 'assistant_opt_in',
        categories: { ai_assistant: true },
      });
      const currentPrefs = getPrivacyPreferences();
      savePrivacyPreferences(
        {
          analytics: currentPrefs.analytics,
          personalization: currentPrefs.personalization,
          ai_assistant: true,
        },
        'assistant_opt_in',
        false
      );
      await refreshUser();
      setAiConsented(true);
      apiClient.invalidatePrefix('/investments/ai-status');
      const status = await loadStatus();
      if (status?.gemini_configured && (status.risk_snapshot?.holdings_count ?? 0) > 0) {
        await runAnalysis({ forceToast: true });
      }
    } catch {
      pushToast({ title: 'Could not enable AI Assistant consent', variant: 'error' });
    } finally {
      setEnablingConsent(false);
    }
  };

  const handleSendChat = async (promptText?: string) => {
    const trimmed = (promptText ?? chatInput).trim();
    if (!trimmed || chatSending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setChatInput('');
    setChatSending(true);
    setChatError(null);

    try {
      const res = await apiClient.post<{
        reply: string;
        model: string;
        risk_snapshot: PortfolioRiskSnapshot;
      }>(
        '/investments/ai-chat',
        {
          message: trimmed,
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          currency,
          fx_rate: rateFromBase,
          risk_profile: riskProfile,
          horizon,
        },
        { timeoutMs: 45_000 }
      );
      setSnapshot(res.risk_snapshot);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          model: res.model,
        },
      ]);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AI_CONSENT_REQUIRED') {
        setAiConsented(false);
      } else {
        setChatError(
          err instanceof ApiError
            ? err.detail
            : 'Unable to reach the Gemini portfolio assistant. Please retry.'
        );
      }
    } finally {
      setChatSending(false);
    }
  };

  const displayTotalValue = useMemo(
    () => convertCentsValue(snapshot?.total_value_cents ?? 0, rateFromBase),
    [snapshot?.total_value_cents, rateFromBase]
  );

  const displayLiquidCash = useMemo(
    () => convertCentsValue(snapshot?.liquid_cash_cents ?? 0, rateFromBase),
    [snapshot?.liquid_cash_cents, rateFromBase]
  );

  const bandMeta = insights ? RISK_BAND_META[insights.risk_band] : null;
  const hasHoldings = (snapshot?.holdings_count ?? 0) > 0;
  const staleCurrency = Boolean(insights && insights.display_currency !== currency);
  const staleProfile = Boolean(
    insights && (insights.risk_profile !== riskProfile || insights.horizon !== horizon)
  );

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Gemini AI Portfolio Financial Assistant"
          data-testid="portfolio-ai-drawer"
        >
          {/* Backdrop */}
          <motion.button
            type="button"
            aria-label="Close AI assistant drawer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px] cursor-default"
          />

          {/* Slide-over Panel */}
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: AURELIS_EASE }}
            className="relative z-10 flex h-full w-full sm:w-[490px] max-w-full flex-col bg-[#F8F8F6] dark:bg-[#141414] border-l border-[#E6E6E3] dark:border-[#303030] shadow-[-18px_0_48px_rgba(0,0,0,0.22)]"
          >
            {/* Header */}
            <header className="shrink-0 px-5 py-4 bg-white dark:bg-[#191919] border-b border-[#E6E6E3] dark:border-[#303030] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-[#D5BE97] dark:text-[#171717] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5] truncate">
                      AI Portfolio Advisor
                    </h2>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                      Live allocation risk insights &amp; recommendations · {currency}
                    </p>
                  </div>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  data-testid="portfolio-ai-close"
                  aria-label="Close AI Portfolio Advisor"
                  onClick={onClose}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#242424] hover:text-[#171717] dark:hover:text-white transition-colors shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Drawer Tabs + Refresh */}
              <div className="flex items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="AI advisor views"
                  className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="portfolio-ai-tab-analysis"
                    aria-selected={tab === 'analysis'}
                    onClick={() => setTab('analysis')}
                    className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      tab === 'analysis'
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Risk Review</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="portfolio-ai-tab-chat"
                    aria-selected={tab === 'chat'}
                    onClick={() => setTab('chat')}
                    className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      tab === 'chat'
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ask Assistant</span>
                  </button>
                </div>

                {aiConsented && hasHoldings && geminiConfigured && (
                  <button
                    type="button"
                    data-testid="portfolio-ai-refresh"
                    disabled={analyzing}
                    onClick={() => void runAnalysis({ forceToast: true })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3 h-3 ${analyzing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{analyzing ? 'Analyzing…' : insights ? 'Re-analyze' : 'Analyze'}</span>
                  </button>
                )}
              </div>
            </header>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Compact Deterministic Portfolio Snapshot */}
              {snapshot && (
                <section
                  aria-label="Current portfolio snapshot"
                  className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 grid grid-cols-2 gap-3"
                >
                  <div>
                    <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Portfolio Value</p>
                    <p className="text-base font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                      {formatCentsExact(displayTotalValue, currency)}
                    </p>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num tabular-nums">
                      {snapshot.holdings_count} positions · {snapshot.effective_positions} eff.
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Liquid Cash Cushion</p>
                    <p className="text-base font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                      {formatCentsExact(displayLiquidCash, currency)}
                    </p>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num tabular-nums">
                      HHI {snapshot.hhi_score.toLocaleString()} · {snapshot.top_holding ? `${snapshot.top_holding.symbol} ${snapshot.top_holding.weight_pct}%` : '—'}
                    </p>
                  </div>
                </section>
              )}

              {/* Personalization Controls: Risk Profile & Horizon */}
              <section
                aria-label="Personalization preferences"
                className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    Investor Profile
                  </p>
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-0.5">
                    {HORIZONS.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        aria-pressed={horizon === h.id}
                        onClick={() => setHorizon(h.id)}
                        className={`px-2 py-0.5 rounded-[6px] text-[10px] font-semibold font-mono-num transition-colors ${
                          horizon === h.id
                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                            : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                        }`}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {RISK_PROFILES.map((p) => {
                    const active = riskProfile === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`ai-profile-${p.id}`}
                        aria-pressed={active}
                        onClick={() => setRiskProfile(p.id)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'border-[#8E744B] bg-[#8E744B]/10 dark:border-[#B69B70] dark:bg-[#B69B70]/15'
                            : 'border-[#E6E6E3] dark:border-[#303030] hover:border-[#A58A60]/60'
                        }`}
                      >
                        <p className="text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          {p.label}
                        </p>
                        <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3] leading-tight mt-0.5">
                          {p.hint}
                        </p>
                      </button>
                    );
                  })}
                </div>
                {(staleProfile || staleCurrency) && aiConsented && hasHoldings && geminiConfigured && (
                  <button
                    type="button"
                    onClick={() => void runAnalysis({ forceToast: true })}
                    disabled={analyzing}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      Update Review for {RISK_PROFILES.find((r) => r.id === riskProfile)?.label} · {horizon} · {currency}
                    </span>
                  </button>
                )}
              </section>

              {/* Privacy Consent Gate */}
              {!aiConsented ? (
                <section
                  data-testid="portfolio-ai-consent-gate"
                  className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-xl bg-[#8E744B]/12 dark:bg-[#B69B70]/15 text-[#8E744B] dark:text-[#B69B70] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        Enable Gemini Portfolio Analysis
                      </h3>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                        Allow Auvrenta to securely share your portfolio allocation percentages, concentration metrics, and holdings summary with Gemini for personalized risk insights and rebalancing ideas. No raw bank credentials or account numbers are ever sent.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="portfolio-ai-enable-btn"
                    disabled={enablingConsent}
                    onClick={() => void handleEnableConsentAndAnalyze()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{enablingConsent ? 'Enabling…' : 'Enable AI & Analyze Portfolio'}</span>
                  </button>
                </section>
              ) : !geminiConfigured ? (
                <section className="rounded-2xl bg-white dark:bg-[#191919] border border-[#B83232]/35 dark:border-[#F07878]/35 p-5 space-y-1.5">
                  <h3 className="text-sm font-semibold text-[#B83232] dark:text-[#F07878]">
                    Gemini service not configured
                  </h3>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                    Add your <span className="font-mono-num">GEMINI_API_KEY</span> in Settings &gt; Secrets to unlock live portfolio risk analysis and assistant Q&amp;A.
                  </p>
                </section>
              ) : !statusLoading && !hasHoldings ? (
                <section className="rounded-2xl border border-dashed border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    No portfolio positions to analyze yet
                  </p>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                    Add at least one holding on the Investments page to generate tailored concentration, risk, and rebalancing insights.
                  </p>
                </section>
              ) : tab === 'analysis' ? (
                <div className="space-y-4" data-testid="portfolio-ai-analysis-view">
                  {analyzing && !insights && (
                    <div className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3 animate-pulse">
                      <div className="h-4 w-40 rounded bg-[#E6E6E3] dark:bg-[#2A2A2A]" />
                      <div className="h-3 w-full rounded bg-[#E6E6E3] dark:bg-[#2A2A2A]" />
                      <div className="h-3 w-5/6 rounded bg-[#E6E6E3] dark:bg-[#2A2A2A]" />
                      <div className="h-16 w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222]" />
                    </div>
                  )}

                  {analysisError && (
                    <div className="rounded-2xl bg-white dark:bg-[#191919] border border-[#B83232]/40 dark:border-[#F07878]/40 p-4 space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-[#B83232] dark:text-[#F07878] shrink-0 mt-0.5" aria-hidden="true" />
                        <p className="text-xs text-[#171717] dark:text-[#F5F5F5] leading-relaxed">
                          {analysisError}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void runAnalysis({ forceToast: false })}
                        className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-semibold hover:opacity-90"
                      >
                        Retry Analysis
                      </button>
                    </div>
                  )}

                  {!analyzing && !insights && !analysisError && (
                    <div className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 text-center space-y-3">
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                        Generate a personalized risk review calibrated to your current holdings and cash reserve.
                      </p>
                      <button
                        type="button"
                        onClick={() => void runAnalysis({ forceToast: true })}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Run AI Risk Review</span>
                      </button>
                    </div>
                  )}

                  {insights && bandMeta && (
                    <>
                      {/* Composite Risk Score & Executive Summary */}
                      <section className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                              Composite Risk Score
                            </p>
                            <p className={`text-lg font-semibold ${bandMeta.textClass}`}>
                              {bandMeta.label}
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="text-2xl font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                              {insights.risk_score}
                            </span>
                            <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]"> / 100</span>
                          </div>
                        </div>

                        <div className="h-2 w-full rounded-full bg-[#E9E9E5] dark:bg-[#262626] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{ width: `${insights.risk_score}%`, backgroundColor: bandMeta.barColor }}
                          />
                        </div>

                        <p className="text-xs text-[#171717] dark:text-[#E5E5E5] leading-relaxed">
                          {insights.executive_summary}
                        </p>
                        {insights.diversification_verdict && (
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] pt-2 border-t border-[#E6E6E3] dark:border-[#2A2A2A]">
                            {insights.diversification_verdict}
                          </p>
                        )}
                      </section>

                      {/* Rebalancing Targets */}
                      {insights.rebalancing_targets.length > 0 && (
                        <section className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
                          <div className="flex items-center gap-2">
                            <Target className="w-3.5 h-3.5 text-[#8E744B] dark:text-[#B69B70]" aria-hidden="true" />
                            <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                              Rebalancing Targets ({insights.risk_profile})
                            </h3>
                          </div>
                          <div className="space-y-3">
                            {insights.rebalancing_targets.map((row) => {
                              const deltaPos = row.delta_pct > 0;
                              const deltaNeg = row.delta_pct < 0;
                              return (
                                <div key={row.asset_class} className="space-y-1">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">
                                      {row.asset_class}
                                    </span>
                                    <span className="font-mono-num tabular-nums text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                                      {row.current_pct.toFixed(1)}% → {row.target_pct.toFixed(1)}%{' '}
                                      <span
                                        className={`font-semibold ${
                                          deltaPos
                                            ? 'text-[#186F50] dark:text-[#54C99A]'
                                            : deltaNeg
                                              ? 'text-[#B83232] dark:text-[#F07878]'
                                              : 'text-[#636363] dark:text-[#A3A3A3]'
                                        }`}
                                      >
                                        ({deltaPos ? '+' : ''}
                                        {row.delta_pct.toFixed(1)}%)
                                      </span>
                                    </span>
                                  </div>
                                  <div className="relative h-2 rounded-full bg-[#E9E9E5] dark:bg-[#262626] overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-[#171717] dark:bg-[#E5E5E5]"
                                      style={{ width: `${Math.min(100, row.current_pct)}%` }}
                                    />
                                    <span
                                      title={`Target: ${row.target_pct}%`}
                                      className="absolute top-0 bottom-0 w-0.5 bg-[#A58A60] dark:bg-[#D5BE97]"
                                      style={{ left: `${Math.min(100, row.target_pct)}%` }}
                                    />
                                  </div>
                                  {row.note && (
                                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                                      {row.note}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      )}

                      {/* Key Risks */}
                      {insights.key_risks.length > 0 && (
                        <section className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
                          <div className="flex items-center gap-2">
                            <ShieldAlert className="w-3.5 h-3.5 text-[#B83232] dark:text-[#F07878]" aria-hidden="true" />
                            <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                              Key Portfolio Risks
                            </h3>
                          </div>
                          <div className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
                            {insights.key_risks.map((risk, idx) => (
                              <div key={`${risk.title}-${idx}`} className="py-3 first:pt-0 last:pb-0 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                                    {risk.title}
                                  </p>
                                  <span
                                    className={`text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                                      risk.severity === 'high'
                                        ? 'text-[#B83232] dark:text-[#F07878]'
                                        : risk.severity === 'medium'
                                          ? 'text-[#8F610C] dark:text-[#E6BD72]'
                                          : 'text-[#636363] dark:text-[#A3A3A3]'
                                    }`}
                                  >
                                    {risk.severity}
                                  </span>
                                </div>
                                <p className="text-[11px] font-mono-num text-[#8E744B] dark:text-[#B69B70]">
                                  Exposure: {risk.exposure}
                                </p>
                                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                                  {risk.detail}
                                </p>
                                <p className="text-[11px] text-[#171717] dark:text-[#E5E5E5]">
                                  <span className="font-semibold">Mitigation:</span> {risk.mitigation}
                                </p>
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Personalized Recommendations */}
                      {insights.recommendations.length > 0 && (
                        <section className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
                            <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                              Personalized Recommendations
                            </h3>
                          </div>
                          <div className="space-y-3">
                            {insights.recommendations.map((rec, idx) => (
                              <div
                                key={`${rec.title}-${idx}`}
                                className="rounded-xl bg-[#F5F5F3]/80 dark:bg-[#222222]/80 border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                                    {rec.title}
                                  </p>
                                  <span className="text-[10px] font-medium capitalize text-[#636363] dark:text-[#A3A3A3] shrink-0">
                                    {rec.priority} · {rec.category}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                                  {rec.rationale}
                                </p>
                                <p className="text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] flex items-start gap-1.5">
                                  <ArrowRight className="w-3 h-3 mt-0.5 shrink-0 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
                                  <span>{rec.action_step}</span>
                                </p>
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                        <span className="font-mono-num">
                          Model: {insights.model}
                        </span>
                        <button
                          type="button"
                          onClick={() => setTab('chat')}
                          className="font-semibold text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4"
                        >
                          Ask follow-up question →
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                /* Interactive Grounded Q&A Tab */
                <div className="flex flex-col gap-3" data-testid="portfolio-ai-chat-view">
                  {messages.length === 0 && (
                    <div className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3">
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                        Ask anything about your current holdings, risk exposure, drawdown sensitivity, or rebalancing plan in {currency}.
                      </p>
                      <div className="flex flex-col gap-1.5">
                        {QUICK_PROMPTS.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void handleSendChat(q)}
                            className="text-left rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F8F8F6] dark:bg-[#222222] px-3 py-2 text-xs text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] transition-colors"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                          msg.role === 'user'
                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                            : 'bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5]'
                        }`}
                      >
                        {msg.text}
                        {msg.model && (
                          <p className="mt-1.5 text-[10px] text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                            {msg.model}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}

                  {chatSending && (
                    <div className="flex justify-start">
                      <div className="rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
                        Reviewing your allocation…
                      </div>
                    </div>
                  )}

                  {chatError && (
                    <div className="rounded-xl border border-[#B83232]/40 bg-white dark:bg-[#191919] px-3.5 py-2.5 text-xs text-[#B83232] dark:text-[#F07878]">
                      {chatError}
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>
              )}
            </div>

            {/* Footer: Chat Composer (on Ask Assistant tab) + Educational Disclaimer */}
            <footer className="shrink-0 bg-white dark:bg-[#191919] border-t border-[#E6E6E3] dark:border-[#303030] px-5 py-3 space-y-2">
              {tab === 'chat' && aiConsented && geminiConfigured && hasHoldings && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendChat();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    data-testid="portfolio-ai-chat-input"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={`Ask about your portfolio in ${currency}…`}
                    className="flex-1 min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs text-[#171717] dark:text-[#F5F5F5] placeholder:text-[#858585] focus:outline-none focus:ring-2 focus:ring-[#171717]/20 dark:focus:ring-white/20"
                  />
                  <button
                    type="submit"
                    data-testid="portfolio-ai-chat-send"
                    disabled={!chatInput.trim() || chatSending}
                    aria-label="Send question"
                    className="w-9 h-9 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] flex items-center justify-center shrink-0 hover:opacity-90 disabled:opacity-40 transition-opacity"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </form>
              )}
              <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3] text-center">
                Educational insights grounded in your workspace ledger — not licensed financial advice.
              </p>
            </footer>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
