import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  Columns2,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Lock,
  Mail,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import type { AnalyticsOverview, ForecastGeminiInsights } from '../types';
import {
  build12MonthCashflowForecast,
  DEFAULT_WHAT_IF,
  FORECAST_SCENARIOS,
  hasActiveWhatIf,
  type ForecastScenario,
  type ForecastSyncedAdjustment,
  type ForecastWhatIfAssumptions,
} from '../utils/cashflowForecast';
import { buildReserveThresholdAlertEmail } from '../utils/gmpHelpers';
import { getPrivacyPreferences, savePrivacyPreferences } from '../utils/analytics';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useGmailSyncOptional } from '../context/GmailSyncContext';
import { MotionCard } from './MotionPrimitives';
import { GoogleSignInButton } from './GoogleSignInButton';
import { AppSelect } from './AppSelect';
import { BudgetForecastPanel } from './BudgetForecastPanel';
import {
  computeHonestChartDomains,
  formatAxisCurrencyTick,
  getMarkersForMonth,
  mapAiInsightsToChartMarkers,
  type AiChartMarker,
} from '../utils/aiChartMarkers';

interface CashflowForecastChartProps {
  overview: AnalyticsOverview | null;
  currency: string;
  locale: string;
}

const SCENARIO_ORDER: ForecastScenario[] = ['conservative', 'base', 'growth', 'stress'];

interface ForecastTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    name?: string;
    value?: number;
    dataKey?: string;
    payload?: { monthIndex?: number };
  }>;
  formatMoney: (val: number, compact?: boolean) => string;
  aiMarkers?: AiChartMarker[];
  showAiOverlays?: boolean;
}

function ForecastTooltip({
  active,
  label,
  payload,
  formatMoney,
  aiMarkers = [],
  showAiOverlays = true,
}: ForecastTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const monthIdx = payload[0]?.payload?.monthIndex;
  const monthInsights =
    showAiOverlays && label
      ? getMarkersForMonth(aiMarkers, label, typeof monthIdx === 'number' ? monthIdx - 1 : undefined)
      : [];

  return (
    <div className="rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)] space-y-1.5 min-w-[225px] max-w-[320px] whitespace-normal break-words">
      <p className="font-semibold text-white border-b border-white/10 pb-1.5">{label}</p>
      {payload.map((entry) => {
        const key = String(entry.dataKey ?? entry.name ?? '');
        const isInflowOrGrowth =
          key === 'projectedInflow' ||
          key === 'growthBalance' ||
          key === 'optimisticInflow';
        const isOutflowOrStress =
          key === 'projectedOutflow' ||
          key === 'stressBalance' ||
          key === 'conservativeOutflow' ||
          key === 'optimisticOutflow';
        const isConservative =
          key === 'conservativeBalance' ||
          key === 'conservativeInflow';
        const textColor = isInflowOrGrowth
          ? 'text-[#54C99A]'
          : isOutflowOrStress
            ? 'text-[#F07878]'
            : isConservative
              ? 'text-[#D5BE97]'
              : 'text-[#F5F5F5]';
        return (
          <div key={key} className="flex items-center justify-between gap-4">
            <span className="text-[#A3A3A3]">{entry.name}</span>
            <span className={`font-mono-num tabular-nums font-semibold shrink-0 ${textColor}`}>
              {formatMoney(Number(entry.value ?? 0))}
            </span>
          </div>
        );
      })}
      {monthInsights.length > 0 && (
        <div className="pt-2 border-t border-white/10 space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#54C99A]">
            AI Graph Insights
          </p>
          {monthInsights.slice(0, 3).map((m) => (
            <div key={m.id} className="space-y-0.5 text-[11px] leading-snug">
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`font-mono-num font-bold shrink-0 ${
                    m.kind === 'risk'
                      ? m.severity === 'high'
                        ? 'text-[#F07878]'
                        : 'text-[#E6BD72]'
                      : 'text-[#54C99A]'
                  }`}
                >
                  {m.code}
                </span>
                <span className="font-medium text-white">{m.title}</span>
              </div>
              <p className="text-[#A3A3A3] line-clamp-2">{m.detail}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CashflowForecastChart({ overview, currency, locale }: CashflowForecastChartProps) {
  const [scenario, setScenario] = useState<ForecastScenario>('base');
  const [viewMode, setViewMode] = useState<'budget' | 'comparison' | 'single'>('budget');
  const [compareScenarios, setCompareScenarios] = useState<boolean>(true);
  const [thresholdInput, setThresholdInput] = useState<string>('0');
  const [recipientInput, setRecipientInput] = useState<string>('');
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [alertDraftSubject, setAlertDraftSubject] = useState('');
  const [alertDraftBody, setAlertDraftBody] = useState('');

  const [insights, setInsights] = useState<ForecastGeminiInsights | null>(null);
  const [showAiOverlays, setShowAiOverlays] = useState<boolean>(true);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [enablingConsent, setEnablingConsent] = useState(false);
  const [insightsError, setInsightsError] = useState('');
  const [showSyncedDocsDrawer, setShowSyncedDocsDrawer] = useState(false);
  const [showAllComparisonMonths, setShowAllComparisonMonths] = useState(false);
  const [showWhatIf, setShowWhatIf] = useState(true);
  const [whatIf, setWhatIf] = useState<ForecastWhatIfAssumptions>(DEFAULT_WHAT_IF);
  const whatIfActive = hasActiveWhatIf(whatIf);

  const { resolvedTheme } = useTheme();
  const { user, refreshUser } = useAuth();
  const { pushToast } = useToast();
  const gmailSync = useGmailSyncOptional();

  const alertSettings = gmailSync?.alertSettings;
  const syncedItems = gmailSync?.syncedItems ?? [];

  useEffect(() => {
    if (!alertSettings) return;
    const savedThresholdMajor = Math.round((alertSettings.safety_threshold_cents || 0) / 100);
    setThresholdInput(String(savedThresholdMajor));
    const fallbackEmail = gmailSync?.googleUser?.email || user?.email || '';
    setRecipientInput(alertSettings.alert_recipient_email || fallbackEmail);
  }, [alertSettings, gmailSync?.googleUser?.email, user?.email]);

  useEffect(() => {
    const onThresholdsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ cashReserveFloorMajor?: number }>).detail;
      if (typeof detail?.cashReserveFloorMajor === 'number') {
        setThresholdInput(String(Math.max(0, Math.round(detail.cashReserveFloorMajor))));
      }
    };
    window.addEventListener('aurelis:risk-thresholds-updated', onThresholdsUpdated);
    return () => window.removeEventListener('aurelis:risk-thresholds-updated', onThresholdsUpdated);
  }, []);

  const safetyThreshold = useMemo(() => {
    const num = Number(thresholdInput);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.round(num * 100) / 100;
  }, [thresholdInput]);

  const activeSyncedAdjustments = useMemo<ForecastSyncedAdjustment[]>(() => {
    return syncedItems
      .filter((doc) => doc.include_in_forecast === 1 && doc.imported_tx_id === null && doc.amount_cents > 0)
      .map((doc) => ({
        id: doc.id,
        title: doc.title,
        vendor: doc.vendor,
        category: doc.category,
        flowType: doc.flow_type,
        amount: doc.amount_cents / 100,
        occurredAt: doc.occurred_at,
        sourceType: doc.source_type,
      }));
  }, [syncedItems]);

  const startingBalance = (overview?.kpis.total_assets_cents ?? 0) / 100;
  const forecast = useMemo(
    () =>
      build12MonthCashflowForecast({
        monthlySeries: overview?.monthly_series ?? [],
        startingBalance,
        scenario,
        safetyThreshold,
        syncedAdjustments: activeSyncedAdjustments,
        whatIf,
      }),
    [overview?.monthly_series, startingBalance, scenario, safetyThreshold, activeSyncedAdjustments, whatIf]
  );

  const comparisonDomains = useMemo(
    () => computeHonestChartDomains(forecast.points, safetyThreshold, 'comparison', true),
    [forecast.points, safetyThreshold]
  );

  const singleDomains = useMemo(
    () => computeHonestChartDomains(forecast.points, safetyThreshold, 'single', compareScenarios),
    [forecast.points, safetyThreshold, compareScenarios]
  );

  const aiMarkers = useMemo<AiChartMarker[]>(
    () => mapAiInsightsToChartMarkers(insights, forecast.points),
    [insights, forecast.points]
  );

  const activeAiMarker = useMemo(
    () => (selectedMarkerId ? aiMarkers.find((m) => m.id === selectedMarkerId) ?? null : null),
    [aiMarkers, selectedMarkerId]
  );

  const comparisonBalanceDomain = comparisonDomains.balanceDomain;
  const comparisonFlowDomain = comparisonDomains.flowDomain;
  const singleBalanceDomain = singleDomains.balanceDomain;
  const singleFlowDomain = singleDomains.flowDomain;

  const formatMoney = (val: number, compact = false) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 0,
    }).format(val);

  const isDark = resolvedTheme === 'dark';
  const activeCfg = FORECAST_SCENARIOS[scenario];
  const optStroke = isDark ? '#54C99A' : '#186F50';
  const optBarFill = isDark ? 'rgba(84,201,154,0.72)' : 'rgba(24,111,80,0.72)';
  const consStroke = isDark ? '#B69B70' : '#8E744B';
  const consBarFill = isDark ? 'rgba(182,155,112,0.68)' : 'rgba(142,116,75,0.68)';
  const stressStroke = isDark ? '#F07878' : '#B83232';
  const stressBarFill = isDark ? 'rgba(240,120,120,0.68)' : 'rgba(184,50,50,0.66)';
  const warningStroke = isDark ? '#E6BD72' : '#8F610C';
  const axisTickFill = isDark ? '#A3A3A3' : '#636363';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const activeStroke =
    scenario === 'base'
      ? isDark
        ? '#F5F5F5'
        : '#171717'
      : scenario === 'conservative'
        ? consStroke
        : scenario === 'growth'
          ? optStroke
          : stressStroke;
  const isNetNegative = forecast.totalProjectedNet < 0;

  const monitoredDip = forecast.firstActiveDip || forecast.firstConservativeDip;
  const dipScenarioLabel = forecast.firstActiveDip ? activeCfg.label : 'Conservative';
  const alertFingerprint = monitoredDip
    ? `${dipScenarioLabel}:${Math.round(safetyThreshold)}:${monitoredDip.monthKey}:${Math.round(monitoredDip.projectedBalance)}`
    : '';
  const alertAlreadySentForFingerprint = Boolean(
    alertFingerprint && alertSettings?.last_alert_fingerprint === alertFingerprint
  );

  const handleSaveThresholdPrefs = async (armOverride?: boolean) => {
    if (!gmailSync) return;
    setSavingPrefs(true);
    try {
      const nextThresholdCents = Math.max(0, Math.round((Number(thresholdInput) || 0) * 100));
      const trimmedEmail = recipientInput.trim();
      await gmailSync.updateAlertSettings({
        safety_threshold_cents: nextThresholdCents,
        alert_recipient_email: trimmedEmail,
        ...(armOverride !== undefined ? { auto_alert_armed: armOverride } : {}),
      });
      pushToast({
        title: 'Reserve guardrail updated',
        description:
          nextThresholdCents > 0
            ? `Monitoring 12M forecast against ${formatMoney(nextThresholdCents / 100)} floor.`
            : 'Reserve threshold monitor cleared.',
        variant: 'success',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const openConfirmAlertDialog = () => {
    if (!monitoredDip) return;
    const to = (recipientInput || gmailSync?.googleUser?.email || user?.email || '').trim();
    const draft = buildReserveThresholdAlertEmail({
      recipientEmail: to,
      workspaceName: user?.full_name || 'Auvrenta Workspace',
      currency,
      safetyThreshold,
      dipMonthLabel: monitoredDip.label,
      projectedBalance: monitoredDip.projectedBalance,
      conservativeEndingBalance: forecast.comparison.conservativeEndingBalance,
      optimisticEndingBalance: forecast.comparison.optimisticEndingBalance,
      scenarioLabel: dipScenarioLabel,
    });
    setAlertDraftSubject(draft.subject);
    setAlertDraftBody(draft.body);
    setAlertModalOpen(true);
  };

  const handleConfirmSendAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gmailSync || !alertFingerprint) return;
    const to = (recipientInput || gmailSync.googleUser?.email || user?.email || '').trim();
    if (!to) {
      pushToast({
        title: 'Recipient email required',
        description: 'Enter an alert recipient email address before dispatching via Gmail.',
        variant: 'error',
      });
      return;
    }
    const ok = await gmailSync.sendThresholdAlertEmail({
      to,
      subject: alertDraftSubject.trim(),
      body: alertDraftBody.trim(),
      fingerprint: alertFingerprint,
    });
    if (ok) {
      setAlertModalOpen(false);
    }
  };

  const handleGenerateInsights = async () => {
    if (loadingInsights || !forecast.hasHistoricalActivity) return;
    setLoadingInsights(true);
    setInsightsError('');
    try {
      const res = await apiClient.post<{ insights: ForecastGeminiInsights }>(
        '/analytics/cashflow-forecast/insights',
        {
          scenario,
          currency,
          safety_threshold: safetyThreshold,
          starting_balance: forecast.startingBalance,
          baseline_avg_inflow: forecast.baselineAvgInflow,
          baseline_avg_outflow: forecast.baselineAvgOutflow,
          synced_items_applied: forecast.syncedItemsApplied,
          synced_net_adjustment: forecast.syncedNetAdjustment,
          comparison: {
            optimisticTotalInflow: forecast.comparison.optimisticTotalInflow,
            optimisticTotalOutflow: forecast.comparison.optimisticTotalOutflow,
            optimisticTotalNet: forecast.comparison.optimisticTotalNet,
            optimisticEndingBalance: forecast.comparison.optimisticEndingBalance,
            conservativeTotalInflow: forecast.comparison.conservativeTotalInflow,
            conservativeTotalOutflow: forecast.comparison.conservativeTotalOutflow,
            conservativeTotalNet: forecast.comparison.conservativeTotalNet,
            conservativeEndingBalance: forecast.comparison.conservativeEndingBalance,
            endingBalanceSpread: forecast.comparison.endingBalanceSpread,
          },
          points: forecast.points.map((p) => ({
            label: p.label,
            projectedInflow: p.projectedInflow,
            projectedOutflow: p.projectedOutflow,
            projectedNet: p.projectedNet,
            projectedBalance: p.projectedBalance,
            growthBalance: p.growthBalance,
            conservativeBalance: p.conservativeBalance,
          })),
        },
        { timeoutMs: 55_000 }
      );
      setInsights(res.insights);
    } catch (err) {
      const detail =
        err instanceof ApiError ? err.detail : 'Unable to generate Gemini forecast risk & optimization analysis.';
      setInsightsError(detail);
      pushToast({ title: 'AI Forecast Analysis Unavailable', description: detail, variant: 'error' });
    } finally {
      setLoadingInsights(false);
    }
  };

  const handleEnableAiAndAnalyze = async () => {
    setEnablingConsent(true);
    setInsightsError('');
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
      await handleGenerateInsights();
    } catch {
      pushToast({ title: 'Could not enable AI consent', variant: 'error' });
    } finally {
      setEnablingConsent(false);
    }
  };

  const aiConsented = user?.ai_consent_enabled === 1;
  const unpostedSyncedDocs = syncedItems.filter((doc) => doc.imported_tx_id === null);

  return (
    <MotionCard
      index={3}
      data-testid="cashflow-forecast-card"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      {/* Header & View Mode Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <TrendingUp className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
            <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">12-Month Treasury Projection</span>
            <span aria-hidden="true">·</span>
            <span>
              {viewMode === 'budget'
                ? 'Budget Variance & Confidence Band'
                : viewMode === 'comparison'
                  ? 'Side-by-Side Optimistic vs. Conservative Budgets'
                  : activeCfg.label}
            </span>
          </div>
          <h2 className="text-base font-semibold tracking-[-0.015em]">Predictive Cash Flow &amp; Budget Forecast</h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            {viewMode === 'budget'
              ? '12-month projected cash inflows and outflows compared against monthly budget caps, variance thresholds, and forecast uncertainty bands.'
              : viewMode === 'comparison'
                ? 'Synchronized side-by-side comparison evaluating +18% accelerated growth against capital preservation budgets.'
                : activeCfg.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Segmented Switch */}
          <div
            role="group"
            aria-label="Forecast display mode"
            className="inline-flex max-w-full overflow-x-auto flex-nowrap items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            <button
              type="button"
              data-testid="forecast-view-budget"
              aria-pressed={viewMode === 'budget'}
              onClick={() => setViewMode('budget')}
              className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-[8px] text-[10.5px] sm:text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                viewMode === 'budget'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Budget</span>
              <span className="hidden sm:inline">Budget &amp; Forecast</span>
            </button>
            <button
              type="button"
              data-testid="forecast-view-comparison"
              aria-pressed={viewMode === 'comparison'}
              onClick={() => setViewMode('comparison')}
              className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-[8px] text-[10.5px] sm:text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                viewMode === 'comparison'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Side-by-Side</span>
            </button>
            <button
              type="button"
              data-testid="forecast-view-single"
              aria-pressed={viewMode === 'single'}
              onClick={() => setViewMode('single')}
              className={`px-2 sm:px-2.5 py-1.5 rounded-[8px] text-[10.5px] sm:text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                viewMode === 'single'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <span className="sm:hidden">Curves</span>
              <span className="hidden sm:inline">Scenario Curve</span>
            </button>
          </div>

          {/* Scenario Segmented Toggles (shown in Single mode) */}
          {viewMode === 'single' && (
            <>
              <div
                role="group"
                aria-label="Forecast scenario toggles"
                className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
              >
                {SCENARIO_ORDER.map((id) => {
                  const cfg = FORECAST_SCENARIOS[id];
                  const active = scenario === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`forecast-scenario-${id}`}
                      aria-pressed={active}
                      onClick={() => setScenario(id)}
                      className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                          : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      {cfg.shortLabel}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="forecast-compare-toggle"
                aria-pressed={compareScenarios}
                onClick={() => setCompareScenarios((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  compareScenarios
                    ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                    : 'bg-white dark:bg-[#191919] text-[#636363] dark:text-[#A3A3A3] border-[#E6E6E3] dark:border-[#303030]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Compare Bands</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Gmail Synced Invoices & Reserve Threshold Guardrail Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
              Safety Reserve Threshold ({currency})
            </span>
            <input
              type="number"
              min={0}
              step={500}
              data-testid="forecast-safety-threshold-input"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              className="w-36 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-mono-num tabular-nums focus:outline-none focus:border-[#171717] dark:focus:border-[#F5F5F5]"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
              Alert Recipient Email
            </span>
            <input
              type="email"
              data-testid="forecast-alert-email-input"
              placeholder="treasury@company.com"
              value={recipientInput}
              onChange={(e) => setRecipientInput(e.target.value)}
              className="w-64 sm:w-72 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs focus:outline-none focus:border-[#171717] dark:focus:border-[#F5F5F5]"
            />
          </label>

          <button
            type="button"
            disabled={savingPrefs || !gmailSync}
            data-testid="forecast-save-guardrail-btn"
            onClick={() => void handleSaveThresholdPrefs()}
            className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[#F5F5F3] dark:hover:bg-[#2A2A2A] disabled:opacity-50 transition-colors"
          >
            {savingPrefs ? 'Saving...' : 'Save Guardrail'}
          </button>

          {gmailSync && (
            <button
              type="button"
              role="switch"
              data-testid="forecast-arm-alerts-switch"
              aria-checked={alertSettings?.auto_alert_armed === 1}
              onClick={() => void handleSaveThresholdPrefs(alertSettings?.auto_alert_armed !== 1)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
            >
              <Bell
                className={`w-3.5 h-3.5 ${
                  alertSettings?.auto_alert_armed === 1
                    ? 'text-[#186F50] dark:text-[#54C99A]'
                    : 'text-[#636363] dark:text-[#A3A3A3]'
                }`}
              />
              <span>{alertSettings?.auto_alert_armed === 1 ? 'Alerts Armed' : 'Arm Alert'}</span>
            </button>
          )}
        </div>

        {/* Gmail Sync Forecaster Linkage */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="toggle-forecast-gmail-items"
            onClick={() => setShowSyncedDocsDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
          >
            <Mail className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
            <span>
              Gmail Sync: <strong className="font-mono-num tabular-nums">{forecast.syncedItemsApplied}</strong> active
              {forecast.syncedNetAdjustment !== 0
                ? ` (${forecast.syncedNetAdjustment >= 0 ? '+' : ''}${formatMoney(forecast.syncedNetAdjustment, true)})`
                : ''}
            </span>
          </button>

          {gmailSync &&
            (gmailSync.accessToken ? (
              <button
                type="button"
                disabled={gmailSync.syncingEmails}
                data-testid="forecast-sync-gmail-btn"
                onClick={() => void gmailSync.syncFinancialEmails()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${gmailSync.syncingEmails ? 'animate-spin' : ''}`} />
                <span>{gmailSync.syncingEmails ? 'Parsing PDFs...' : 'Sync Gmail PDFs'}</span>
              </button>
            ) : (
              <GoogleSignInButton
                disabled={gmailSync.isConnectingGoogle}
                onClick={() => void gmailSync.connectGoogle(true)}
                label={gmailSync.isConnectingGoogle ? 'Connecting...' : 'Sign in with Google'}
                testId="forecast-google-connect-btn"
              />
            ))}
        </div>
      </div>

      {/* Expandable Checklist of Gmail Synced Invoices & PDFs included in forecast */}
      {showSyncedDocsDrawer && (
        <div
          data-testid="forecast-synced-docs-drawer"
          className="rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/70 border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold">
              Unposted Gmail Invoices, Receipts &amp; PDF Statements Applied to Forecast
            </p>
            <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              Toggle items to include or exclude from forward cash curves
            </span>
          </div>
          {unpostedSyncedDocs.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              No pending Gmail financial documents awaiting reconciliation. Connect Google Workspace and sync invoices or PDF statements to adjust projections automatically.
            </p>
          ) : (
            <ul className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {unpostedSyncedDocs.slice(0, 8).map((doc) => (
                <li key={doc.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={doc.include_in_forecast === 1}
                      onChange={(e) =>
                        void gmailSync?.updateSyncedDoc(doc.id, { include_in_forecast: e.target.checked })
                      }
                      className="rounded border-[#C9C9C5]"
                    />
                    <span className="truncate">
                      <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">{doc.vendor}</span>
                      <span className="text-[#636363] dark:text-[#A3A3A3]">
                        {' '}
                        · {doc.title} · {doc.source_type === 'pdf' ? 'PDF Statement' : doc.document_kind}
                      </span>
                    </span>
                  </label>
                  <span
                    className={`font-mono-num tabular-nums font-medium shrink-0 ${
                      doc.flow_type === 'inflow'
                        ? 'text-[#186F50] dark:text-[#54C99A]'
                        : 'text-[#B83232] dark:text-[#F07878]'
                    }`}
                  >
                    {doc.flow_type === 'inflow' ? '+' : '-'}
                    {formatMoney(doc.amount_cents / 100)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Reserve Threshold Breach Alert Strip (requires explicit confirmation modal to send) */}
      {safetyThreshold > 0 && monitoredDip && forecast.hasHistoricalActivity && (
        <div
          data-testid="forecast-threshold-breach-banner"
          className="rounded-xl border border-[#B83232]/35 dark:border-[#F07878]/35 bg-[#B83232]/10 dark:bg-[#F07878]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-[#B83232] dark:text-[#F07878] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#B83232] dark:text-[#F07878]">
                Reserve threshold breach projected in {monitoredDip.label} ({dipScenarioLabel})
              </p>
              <p className="text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                Projected liquidity drops to{' '}
                <span className="font-mono-num tabular-nums font-semibold text-[#171717] dark:text-[#F5F5F5]">
                  {formatMoney(monitoredDip.projectedBalance)}
                </span>{' '}
                ({formatMoney(monitoredDip.shortfall)} below your {formatMoney(safetyThreshold)} floor).
                {alertAlreadySentForFingerprint && alertSettings?.last_alert_sent_at
                  ? ` · Alert sent ${new Date(alertSettings.last_alert_sent_at).toLocaleDateString()}`
                  : alertSettings?.auto_alert_armed === 1
                    ? ' · Threshold armed — ready for confirmation.'
                    : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {gmailSync?.accessToken ? (
              <button
                type="button"
                data-testid="open-threshold-alert-modal"
                onClick={openConfirmAlertDialog}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 hover:opacity-90"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{alertAlreadySentForFingerprint ? 'Resend Gmail Alert' : 'Review & Send Alert'}</span>
              </button>
            ) : (
              gmailSync && (
                <GoogleSignInButton
                  disabled={gmailSync.isConnectingGoogle}
                  onClick={() => void gmailSync.connectGoogle(false)}
                  label="Connect Gmail to Alert"
                />
              )
            )}
          </div>
        </div>
      )}

      {/* Interactive What-If Sliders Panel (Hiring, Revenue, OpEx, CapEx) */}
      <div
        data-testid="forecast-whatif-panel"
        className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/55 dark:bg-[#222222]/55 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid="toggle-whatif-panel"
            aria-expanded={showWhatIf}
            onClick={() => setShowWhatIf((v) => !v)}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
            <span>Interactive What-If Modeling</span>
            {whatIfActive && (
              <span className="font-mono-num tabular-nums text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
                · Active
              </span>
            )}
          </button>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            {forecast.whatIfDelta && whatIfActive && (
              <span
                data-testid="whatif-ending-delta"
                className={`font-mono-num tabular-nums font-semibold ${
                  forecast.whatIfDelta.endingBalanceDelta >= 0
                    ? 'text-[#186F50] dark:text-[#54C99A]'
                    : 'text-[#B83232] dark:text-[#F07878]'
                }`}
              >
                Year-End Impact: {forecast.whatIfDelta.endingBalanceDelta >= 0 ? '+' : ''}
                {formatMoney(forecast.whatIfDelta.endingBalanceDelta)}
                {' · '}
                Burn: {forecast.whatIfDelta.monthlyBurnDelta >= 0 ? '+' : ''}
                {formatMoney(forecast.whatIfDelta.monthlyBurnDelta)}/mo
              </span>
            )}
            {whatIfActive && (
              <button
                type="button"
                data-testid="whatif-reset-btn"
                onClick={() => setWhatIf(DEFAULT_WHAT_IF)}
                className="inline-flex items-center gap-1 text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Assumptions</span>
              </button>
            )}
          </div>
        </div>

        {showWhatIf && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#636363] dark:text-[#A3A3A3]">New Hires</span>
                <span className="font-mono-num tabular-nums font-semibold">{whatIf.newHiresCount} FTE</span>
              </div>
              <input
                type="range"
                min={0}
                max={25}
                step={1}
                data-testid="whatif-hires-slider"
                value={whatIf.newHiresCount}
                onChange={(e) => setWhatIf((w) => ({ ...w, newHiresCount: Number(e.target.value) }))}
                className="w-full accent-[#171717] dark:accent-[#F5F5F5]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Avg Salary / Hire ({currency}/mo)</span>
                <span className="font-mono-num tabular-nums font-semibold">
                  {formatMoney(whatIf.avgMonthlySalaryPerHire)}
                </span>
              </div>
              <input
                type="range"
                min={2000}
                max={25000}
                step={500}
                data-testid="whatif-salary-slider"
                value={whatIf.avgMonthlySalaryPerHire}
                onChange={(e) => setWhatIf((w) => ({ ...w, avgMonthlySalaryPerHire: Number(e.target.value) }))}
                className="w-full accent-[#171717] dark:accent-[#F5F5F5]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Hiring Start Month</span>
                <span className="font-mono-num tabular-nums font-semibold">Month {whatIf.hiringStartMonth}</span>
              </div>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                data-testid="whatif-hire-month-slider"
                value={whatIf.hiringStartMonth}
                onChange={(e) => setWhatIf((w) => ({ ...w, hiringStartMonth: Number(e.target.value) }))}
                className="w-full accent-[#171717] dark:accent-[#F5F5F5]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Revenue Adjustment</span>
                <span
                  className={`font-mono-num tabular-nums font-semibold ${
                    whatIf.revenueDeltaPct > 0
                      ? 'text-[#186F50] dark:text-[#54C99A]'
                      : whatIf.revenueDeltaPct < 0
                        ? 'text-[#B83232] dark:text-[#F07878]'
                        : ''
                  }`}
                >
                  {whatIf.revenueDeltaPct >= 0 ? '+' : ''}
                  {whatIf.revenueDeltaPct}%
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={50}
                step={2}
                data-testid="whatif-revenue-slider"
                value={whatIf.revenueDeltaPct}
                onChange={(e) => setWhatIf((w) => ({ ...w, revenueDeltaPct: Number(e.target.value) }))}
                className="w-full accent-[#186F50] dark:accent-[#54C99A]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#636363] dark:text-[#A3A3A3]">OpEx Spend Adjustment</span>
                <span
                  className={`font-mono-num tabular-nums font-semibold ${
                    whatIf.opexDeltaPct < 0
                      ? 'text-[#186F50] dark:text-[#54C99A]'
                      : whatIf.opexDeltaPct > 0
                        ? 'text-[#B83232] dark:text-[#F07878]'
                        : ''
                  }`}
                >
                  {whatIf.opexDeltaPct >= 0 ? '+' : ''}
                  {whatIf.opexDeltaPct}%
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={50}
                step={2}
                data-testid="whatif-opex-slider"
                value={whatIf.opexDeltaPct}
                onChange={(e) => setWhatIf((w) => ({ ...w, opexDeltaPct: Number(e.target.value) }))}
                className="w-full accent-[#171717] dark:accent-[#F5F5F5]"
              />
            </label>

            <div className="grid grid-cols-3 gap-2 items-end">
              <label className="col-span-2 space-y-1">
                <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  One-Time CapEx ({currency})
                </span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  data-testid="whatif-capex-input"
                  value={whatIf.oneTimeCapex}
                  onChange={(e) =>
                    setWhatIf((w) => ({ ...w, oneTimeCapex: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-xs font-mono-num tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Month</span>
                <AppSelect
                  data-testid="whatif-capex-month-select"
                  value={whatIf.capexMonth}
                  onChange={(e) => setWhatIf((w) => ({ ...w, capexMonth: Number(e.target.value) }))}
                  className="w-full rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2 py-1 text-xs font-mono-num"
                >
                  {Array.from({ length: 12 }, (_, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      M{idx + 1}
                    </option>
                  ))}
                </AppSelect>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Summary Strip */}
      {viewMode === 'budget' ? null : viewMode === 'comparison' ? (
        <div
          data-testid="forecast-comparison-summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]"
        >
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Optimistic (+18%) Year-End</p>
            <p
              data-testid="comparison-optimistic-ending"
              className="text-base font-semibold font-mono-num tabular-nums mt-0.5 text-[#186F50] dark:text-[#54C99A]"
            >
              {formatMoney(forecast.comparison.optimisticEndingBalance)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Conservative Year-End</p>
            <p
              data-testid="comparison-conservative-ending"
              className="text-base font-semibold font-mono-num tabular-nums mt-0.5 text-[#8E744B] dark:text-[#B69B70]"
            >
              {formatMoney(forecast.comparison.conservativeEndingBalance)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">12M Reserve Variance Spread</p>
            <p
              data-testid="comparison-ending-spread"
              className="text-base font-semibold font-mono-num tabular-nums mt-0.5 text-[#171717] dark:text-[#F5F5F5]"
            >
              {forecast.comparison.endingBalanceSpread >= 0 ? '+' : ''}
              {formatMoney(forecast.comparison.endingBalanceSpread)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Avg Monthly Budget Delta</p>
            <p className="text-base font-semibold font-mono-num tabular-nums mt-0.5 text-[#171717] dark:text-[#F5F5F5]">
              {forecast.comparison.avgMonthlyNetSpread >= 0 ? '+' : ''}
              {formatMoney(forecast.comparison.avgMonthlyNetSpread)}/mo
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">12M Projected Inflow</p>
            <p
              data-testid="forecast-total-inflow"
              className="text-base font-semibold font-mono-num tabular-nums mt-0.5 text-[#186F50] dark:text-[#54C99A]"
            >
              {formatMoney(forecast.totalProjectedInflow)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">12M Projected Outflow</p>
            <p
              data-testid="forecast-total-outflow"
              className="text-base font-semibold font-mono-num tabular-nums mt-0.5 text-[#171717] dark:text-[#F5F5F5]"
            >
              {formatMoney(forecast.totalProjectedOutflow)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">12M Net Cash Flow</p>
            <p
              data-testid="forecast-total-net"
              className={`text-base font-semibold font-mono-num tabular-nums mt-0.5 ${
                isNetNegative ? 'text-[#B83232] dark:text-[#F07878]' : 'text-[#186F50] dark:text-[#54C99A]'
              }`}
            >
              {forecast.totalProjectedNet >= 0 ? '+' : ''}
              {formatMoney(forecast.totalProjectedNet)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Year-End Liquidity</p>
            <div className="flex items-center gap-2 mt-0.5">
              <p
                data-testid="forecast-ending-balance"
                className={`text-base font-semibold font-mono-num tabular-nums ${
                  forecast.endingBalance < 0 ? 'text-[#B83232] dark:text-[#F07878]' : 'text-[#171717] dark:text-[#F5F5F5]'
                }`}
              >
                {formatMoney(forecast.endingBalance)}
              </p>
              {forecast.runwayMonths !== null && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B83232] dark:text-[#F07878]">
                  <AlertTriangle className="w-3 h-3" />
                  {forecast.runwayMonths}m runway
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Chart Area */}
      {!forecast.hasHistoricalActivity ? (
        <div className="h-[260px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
          <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
            No baseline cash flow history yet
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-md">
            Create an account, post transactions, or sync incoming Gmail invoices &amp; PDFs to unlock a 12-month predictive cash flow comparison.
          </p>
        </div>
      ) : viewMode === 'budget' ? (
        <BudgetForecastPanel
          forecast={forecast}
          currency={currency}
          safetyThreshold={safetyThreshold}
          isDark={isDark}
          formatMoney={formatMoney}
          aiMarkers={aiMarkers}
          showAiOverlays={showAiOverlays}
          selectedMarkerId={selectedMarkerId}
          onSelectMarker={setSelectedMarkerId}
        />
      ) : viewMode === 'comparison' ? (
        <div data-testid="forecast-side-by-side-view" className="space-y-5">
          {/* Two Synchronized Side-by-Side Budget Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Optimistic (+18% Growth) Budget Pane */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-[#E6E6E3] dark:border-[#303030]">
                <div>
                  <h3 className="text-sm font-semibold text-[#186F50] dark:text-[#54C99A]">
                    Optimistic Budget · Growth (+18%)
                  </h3>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    {FORECAST_SCENARIOS.growth.description}
                  </p>
                </div>
                <div className="text-right font-mono-num tabular-nums text-xs">
                  <span className="text-[#636363] dark:text-[#A3A3A3]">12M Net: </span>
                  <span className="font-semibold text-[#186F50] dark:text-[#54C99A]">
                    {forecast.comparison.optimisticTotalNet >= 0 ? '+' : ''}
                    {formatMoney(forecast.comparison.optimisticTotalNet)}
                  </span>
                </div>
              </div>

              <div className="h-[270px] w-full" data-testid="forecast-optimistic-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={forecast.points} margin={{ top: 18, right: 6, left: -2, bottom: 0 }}>
                    <defs>
                      <linearGradient id="aurelisOptimisticGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={optStroke} stopOpacity={0.2} />
                        <stop offset="95%" stopColor={optStroke} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: axisTickFill }} />
                    <YAxis
                      yAxisId="balance"
                      width={62}
                      domain={comparisonBalanceDomain}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: axisTickFill }}
                      tickFormatter={(v) =>
                        formatAxisCurrencyTick(Number(v || 0), comparisonBalanceDomain, currency, locale)
                      }
                    />
                    <YAxis
                      yAxisId="flow"
                      orientation="right"
                      width={48}
                      domain={comparisonFlowDomain}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: axisTickFill }}
                      tickFormatter={(v) =>
                        formatAxisCurrencyTick(Number(v || 0), comparisonFlowDomain, currency, locale)
                      }
                    />
                    {safetyThreshold > 0 && (
                      <ReferenceLine
                        yAxisId="balance"
                        y={safetyThreshold}
                        stroke={warningStroke}
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                      />
                    )}
                    <Tooltip
                      content={
                        <ForecastTooltip
                          formatMoney={formatMoney}
                          aiMarkers={aiMarkers}
                          showAiOverlays={showAiOverlays}
                        />
                      }
                    />
                    {showAiOverlays &&
                      aiMarkers.map((m) =>
                        m.startLabel !== m.endLabel ? (
                          <ReferenceArea
                            key={`opt-area-${m.id}`}
                            yAxisId="balance"
                            x1={m.startLabel}
                            x2={m.endLabel}
                            fill={
                              m.kind === 'risk'
                                ? isDark
                                  ? 'rgba(240,120,120,0.08)'
                                  : 'rgba(184,50,50,0.06)'
                                : isDark
                                  ? 'rgba(84,201,154,0.06)'
                                  : 'rgba(24,111,80,0.04)'
                            }
                            stroke={
                              selectedMarkerId === m.id
                                ? m.kind === 'risk'
                                  ? '#F07878'
                                  : '#54C99A'
                                : 'transparent'
                            }
                            strokeDasharray="3 3"
                          />
                        ) : null
                      )}
                    <Bar
                      yAxisId="flow"
                      dataKey="optimisticInflow"
                      name="Optimistic Inflow"
                      fill={optBarFill}
                      radius={[3, 3, 0, 0]}
                      barSize={9}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="flow"
                      dataKey="optimisticOutflow"
                      name="Optimistic Outflow"
                      fill={stressBarFill}
                      radius={[3, 3, 0, 0]}
                      barSize={9}
                      isAnimationActive={false}
                    />
                    <Area
                      yAxisId="balance"
                      type="monotone"
                      dataKey="growthBalance"
                      name="Optimistic Reserve"
                      stroke={optStroke}
                      strokeWidth={2.25}
                      fill="url(#aurelisOptimisticGrad)"
                      isAnimationActive={false}
                    />
                    {showAiOverlays &&
                      aiMarkers.map((m) => {
                        const pt = forecast.points[m.anchorIndex];
                        if (!pt) return null;
                        const dotColor =
                          m.kind === 'risk'
                            ? m.severity === 'high'
                              ? stressStroke
                              : warningStroke
                            : optStroke;
                        return (
                          <ReferenceDot
                            key={`opt-dot-${m.id}`}
                            yAxisId="balance"
                            x={m.anchorLabel}
                            y={pt.growthBalance}
                            r={selectedMarkerId === m.id ? 6 : 4.5}
                            fill={dotColor}
                            stroke={isDark ? '#191919' : '#FFFFFF'}
                            strokeWidth={1.5}
                            ifOverflow="extendDomain"
                            onClick={() => setSelectedMarkerId((prev) => (prev === m.id ? null : m.id))}
                            label={{ value: m.code, position: 'top', fill: dotColor, fontSize: 9, fontWeight: 700 }}
                          />
                        );
                      })}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Conservative Budget Pane */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-[#E6E6E3] dark:border-[#303030]">
                <div>
                  <h3 className="text-sm font-semibold text-[#8E744B] dark:text-[#B69B70]">
                    Conservative Budget · Preserved Spend
                  </h3>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    {FORECAST_SCENARIOS.conservative.description}
                  </p>
                </div>
                <div className="text-right font-mono-num tabular-nums text-xs">
                  <span className="text-[#636363] dark:text-[#A3A3A3]">12M Net: </span>
                  <span className="font-semibold text-[#8E744B] dark:text-[#B69B70]">
                    {forecast.comparison.conservativeTotalNet >= 0 ? '+' : ''}
                    {formatMoney(forecast.comparison.conservativeTotalNet)}
                  </span>
                </div>
              </div>

              <div className="h-[270px] w-full" data-testid="forecast-conservative-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={forecast.points} margin={{ top: 18, right: 6, left: -2, bottom: 0 }}>
                    <defs>
                      <linearGradient id="aurelisConservativeGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={consStroke} stopOpacity={0.2} />
                        <stop offset="95%" stopColor={consStroke} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: axisTickFill }} />
                    <YAxis
                      yAxisId="balance"
                      width={62}
                      domain={comparisonBalanceDomain}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: axisTickFill }}
                      tickFormatter={(v) =>
                        formatAxisCurrencyTick(Number(v || 0), comparisonBalanceDomain, currency, locale)
                      }
                    />
                    <YAxis
                      yAxisId="flow"
                      orientation="right"
                      width={48}
                      domain={comparisonFlowDomain}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: axisTickFill }}
                      tickFormatter={(v) =>
                        formatAxisCurrencyTick(Number(v || 0), comparisonFlowDomain, currency, locale)
                      }
                    />
                    {safetyThreshold > 0 && (
                      <ReferenceLine
                        yAxisId="balance"
                        y={safetyThreshold}
                        stroke={warningStroke}
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                      />
                    )}
                    <Tooltip
                      content={
                        <ForecastTooltip
                          formatMoney={formatMoney}
                          aiMarkers={aiMarkers}
                          showAiOverlays={showAiOverlays}
                        />
                      }
                    />
                    <Bar
                      yAxisId="flow"
                      dataKey="conservativeInflow"
                      name="Conservative Inflow"
                      fill={consBarFill}
                      radius={[3, 3, 0, 0]}
                      barSize={9}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="flow"
                      dataKey="conservativeOutflow"
                      name="Conservative Outflow"
                      fill={stressBarFill}
                      radius={[3, 3, 0, 0]}
                      barSize={9}
                      isAnimationActive={false}
                    />
                    <Area
                      yAxisId="balance"
                      type="monotone"
                      dataKey="conservativeBalance"
                      name="Conservative Reserve"
                      stroke={consStroke}
                      strokeWidth={2.25}
                      fill="url(#aurelisConservativeGrad)"
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            Left axis displays cumulative cash reserve; right axis displays actual monthly inflow &amp; outflow bars at true scale.
          </p>

          {/* Monthly Side-by-Side Comparison Ledger Table */}
          <div className="overflow-x-auto pt-2 border-t border-[#E6E6E3] dark:border-[#303030] space-y-2">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  <th className="py-2 pr-3 font-medium">Month</th>
                  <th className="py-2 pr-3 font-medium text-right">Optimistic Net</th>
                  <th className="py-2 pr-3 font-medium text-right">Conservative Net</th>
                  <th className="py-2 pr-3 font-medium text-right">Optimistic Reserve</th>
                  <th className="py-2 pr-3 font-medium text-right">Conservative Reserve</th>
                  <th className="py-2 font-medium text-right">Reserve Spread</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                {(showAllComparisonMonths ? forecast.points : forecast.points.slice(0, 6)).map((pt) => {
                  const optBreach = safetyThreshold > 0 && pt.growthBalance < safetyThreshold;
                  const consBreach = safetyThreshold > 0 && pt.conservativeBalance < safetyThreshold;
                  return (
                    <tr key={pt.monthKey} className="hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/60 transition-colors">
                      <td className="py-2 pr-3 font-mono-num whitespace-nowrap">
                        {pt.label}
                        {(pt.syncedInflowDelta > 0 || pt.syncedOutflowDelta > 0) && (
                          <span className="ml-1.5 text-[10px] text-[#186F50] dark:text-[#54C99A]">· Gmail sync</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] whitespace-nowrap">
                        {pt.optimisticNet >= 0 ? '+' : ''}
                        {formatMoney(pt.optimisticNet)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono-num tabular-nums text-[#8E744B] dark:text-[#B69B70] whitespace-nowrap">
                        {pt.conservativeNet >= 0 ? '+' : ''}
                        {formatMoney(pt.conservativeNet)}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right font-mono-num tabular-nums whitespace-nowrap ${
                          optBreach ? 'text-[#B83232] dark:text-[#F07878] font-semibold' : ''
                        }`}
                      >
                        {formatMoney(pt.growthBalance)}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right font-mono-num tabular-nums whitespace-nowrap ${
                          consBreach ? 'text-[#B83232] dark:text-[#F07878] font-semibold' : ''
                        }`}
                      >
                        {formatMoney(pt.conservativeBalance)}
                      </td>
                      <td className="py-2 text-right font-mono-num tabular-nums font-medium whitespace-nowrap">
                        {pt.scenarioSpread >= 0 ? '+' : ''}
                        {formatMoney(pt.scenarioSpread)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowAllComparisonMonths((v) => !v)}
                className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
              >
                {showAllComparisonMonths ? 'Show first 6 months' : 'Show all 12 months'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#186F50] dark:bg-[#54C99A] inline-block" />
                Projected Inflow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#B83232] dark:bg-[#F07878] inline-block" />
                Projected Outflow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 inline-block" style={{ backgroundColor: activeStroke }} />
                Active Cash Balance ({activeCfg.shortLabel})
              </span>
              {compareScenarios && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 border-t border-dashed border-[#186F50] dark:border-[#54C99A] inline-block" />
                    Growth Balance
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 border-t border-dashed border-[#B83232] dark:border-[#F07878] inline-block" />
                    Stress Balance
                  </span>
                </>
              )}
              {safetyThreshold > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 border-t border-dashed border-[#8F610C] dark:border-[#E6BD72] inline-block" />
                  Safety Floor ({formatMoney(safetyThreshold, true)})
                </span>
              )}
            </div>
            <span className="font-mono-num tabular-nums">Starting Base: {formatMoney(forecast.startingBalance)}</span>
          </div>

          <div className="relative h-[320px] w-full" data-testid="cashflow-forecast-chart-container">
            {showAiOverlays && activeAiMarker && (
              <div
                data-testid="chart-ai-callout"
                className="hidden sm:block absolute top-2 right-16 z-10 w-[290px] max-w-[85%] rounded-xl border border-[#303030] bg-[#171717]/95 backdrop-blur-sm text-[#F5F5F5] p-3 shadow-xl text-xs space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-[#54C99A] shrink-0" aria-hidden="true" />
                      <span
                        className={`font-mono-num font-bold ${
                          activeAiMarker.kind === 'risk'
                            ? activeAiMarker.severity === 'high'
                              ? 'text-[#F07878]'
                              : 'text-[#E6BD72]'
                            : 'text-[#54C99A]'
                        }`}
                      >
                        {activeAiMarker.code}
                      </span>
                      <span className="text-[10px] text-[#A3A3A3] truncate">{activeAiMarker.timeTag}</span>
                    </div>
                    <p className="font-semibold text-white leading-snug mt-0.5 break-words">
                      {activeAiMarker.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss AI marker callout"
                    onClick={() => setSelectedMarkerId(null)}
                    className="p-0.5 rounded hover:bg-white/10 text-[#A3A3A3] hover:text-white shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-[#D4D4D4] leading-snug break-words">{activeAiMarker.detail}</p>
                <p className="text-[11px] text-[#54C99A] leading-snug break-words">
                  Action: {activeAiMarker.action}
                </p>
              </div>
            )}
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={forecast.points} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="aurelisForecastArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={activeStroke} stopOpacity={0.18} />
                    <stop offset="95%" stopColor={activeStroke} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: axisTickFill }} />
                <YAxis
                  yAxisId="balance"
                  width={68}
                  domain={singleBalanceDomain}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: axisTickFill }}
                  tickFormatter={(v) =>
                    formatAxisCurrencyTick(Number(v || 0), singleBalanceDomain, currency, locale)
                  }
                />
                <YAxis
                  yAxisId="flow"
                  orientation="right"
                  width={54}
                  domain={singleFlowDomain}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: axisTickFill }}
                  tickFormatter={(v) =>
                    formatAxisCurrencyTick(Number(v || 0), singleFlowDomain, currency, locale)
                  }
                />
                <ReferenceLine yAxisId="balance" y={0} stroke="rgba(215,93,93,0.4)" strokeDasharray="3 3" />
                {safetyThreshold > 0 && (
                  <ReferenceLine
                    yAxisId="balance"
                    y={safetyThreshold}
                    stroke={warningStroke}
                    strokeDasharray="4 4"
                    strokeWidth={1.75}
                  />
                )}
                <Tooltip
                  content={
                    <ForecastTooltip
                      formatMoney={formatMoney}
                      aiMarkers={aiMarkers}
                      showAiOverlays={showAiOverlays}
                    />
                  }
                />
                {showAiOverlays &&
                  aiMarkers.map((m) =>
                    m.startLabel !== m.endLabel ? (
                      <ReferenceArea
                        key={`sc-area-${m.id}`}
                        yAxisId="balance"
                        x1={m.startLabel}
                        x2={m.endLabel}
                        fill={
                          m.kind === 'risk'
                            ? isDark
                              ? 'rgba(240,120,120,0.09)'
                              : 'rgba(184,50,50,0.06)'
                            : isDark
                              ? 'rgba(84,201,154,0.07)'
                              : 'rgba(24,111,80,0.045)'
                        }
                        stroke={
                          selectedMarkerId === m.id
                            ? m.kind === 'risk'
                              ? '#F07878'
                              : '#54C99A'
                            : 'transparent'
                        }
                        strokeDasharray="3 3"
                      />
                    ) : null
                  )}
                <Bar
                  yAxisId="flow"
                  dataKey="projectedInflow"
                  name="Projected Inflow"
                  fill={optBarFill}
                  radius={[4, 4, 0, 0]}
                  barSize={14}
                  isAnimationActive={false}
                />
                <Bar
                  yAxisId="flow"
                  dataKey="projectedOutflow"
                  name="Projected Outflow"
                  fill={stressBarFill}
                  radius={[4, 4, 0, 0]}
                  barSize={14}
                  isAnimationActive={false}
                />
                <Area
                  yAxisId="balance"
                  type="monotone"
                  dataKey="projectedBalance"
                  name={`${activeCfg.label} Balance`}
                  stroke={activeStroke}
                  strokeWidth={2.5}
                  fill="url(#aurelisForecastArea)"
                  isAnimationActive={false}
                />
                {compareScenarios && (
                  <>
                    <Line
                      yAxisId="balance"
                      type="monotone"
                      dataKey="growthBalance"
                      name="Growth Balance"
                      stroke={optStroke}
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="balance"
                      type="monotone"
                      dataKey="stressBalance"
                      name="Stress Balance"
                      stroke={stressStroke}
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                  </>
                )}
                {showAiOverlays &&
                  aiMarkers.map((m) => {
                    const pt = forecast.points[m.anchorIndex];
                    if (!pt) return null;
                    const dotColor =
                      m.kind === 'risk'
                        ? m.severity === 'high'
                          ? stressStroke
                          : warningStroke
                        : optStroke;
                    return (
                      <ReferenceDot
                        key={`sc-dot-${m.id}`}
                        yAxisId="balance"
                        x={m.anchorLabel}
                        y={pt.projectedBalance}
                        r={selectedMarkerId === m.id ? 7 : 5}
                        fill={dotColor}
                        stroke={isDark ? '#191919' : '#FFFFFF'}
                        strokeWidth={2}
                        ifOverflow="extendDomain"
                        onClick={() => setSelectedMarkerId((prev) => (prev === m.id ? null : m.id))}
                        label={{ value: m.code, position: 'top', fill: dotColor, fontSize: 10, fontWeight: 700 }}
                      />
                    );
                  })}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            Left axis shows cash reserve balance; right axis shows actual monthly inflow &amp; outflow bars at true scale.
          </p>
        </div>
      )}

      {/* Compact In-Graph AI Overlay Controls (Details rendered directly on the graph & tooltips) */}
      <div
        data-testid="forecast-gemini-insights-panel"
        className="pt-4 border-t border-[#E6E6E3] dark:border-[#303030] space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Sparkles className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A] shrink-0" />
              <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Gemini AI Graph Overlays
              </span>
              {insights && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-medium capitalize ${
                      insights.risk_level === 'critical'
                        ? 'text-[#B83232] dark:text-[#F07878]'
                        : insights.risk_level === 'moderate'
                          ? 'text-[#8F610C] dark:text-[#E6BD72]'
                          : 'text-[#186F50] dark:text-[#54C99A]'
                    }`}
                  >
                    {insights.risk_level} risk · {aiMarkers.length} plotted markers
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              {insights
                ? 'Risk windows and optimization targets are plotted directly on the chart above. Hover any month or click a marker chip to inspect details.'
                : 'Plots projected runway risks and capital optimization opportunities directly onto the forecast chart.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {insights && aiMarkers.length > 0 && (
              <button
                type="button"
                data-testid="toggle-ai-overlays-btn"
                aria-pressed={showAiOverlays}
                onClick={() => setShowAiOverlays((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] whitespace-nowrap"
              >
                {showAiOverlays ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showAiOverlays ? 'Hide Markers' : 'Show Markers'}</span>
              </button>
            )}

            {forecast.hasHistoricalActivity &&
              (aiConsented ? (
                <button
                  type="button"
                  disabled={loadingInsights}
                  data-testid="analyze-forecast-gemini-btn"
                  onClick={() => void handleGenerateInsights()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-50"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${loadingInsights ? 'animate-spin' : ''}`} />
                  <span>
                    {loadingInsights
                      ? 'Plotting AI Markers...'
                      : insights
                        ? 'Refresh AI Graph Analysis'
                        : 'Plot AI Risks & Opportunities'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={enablingConsent}
                  data-testid="enable-forecast-ai-btn"
                  onClick={() => void handleEnableAiAndAnalyze()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{enablingConsent ? 'Enabling...' : 'Enable AI & Plot Markers'}</span>
                </button>
              ))}
          </div>
        </div>

        {!aiConsented && forecast.hasHistoricalActivity && (
          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 flex items-start gap-2.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Privacy opt-in required before sending aggregated 12-month forecast trajectories to Gemini AI to plot runway risk markers on your chart.
            </span>
          </div>
        )}

        {insightsError && (
          <div
            role="alert"
            className="rounded-xl border border-[#B83232]/35 dark:border-[#F07878]/35 bg-[#B83232]/10 dark:bg-[#F07878]/10 px-4 py-3 text-xs text-[#B83232] dark:text-[#F07878]"
          >
            {insightsError}
          </div>
        )}

        {insights && aiMarkers.length > 0 && showAiOverlays && (
          <div
            data-testid="forecast-gemini-insights-content"
            className="flex flex-wrap items-center gap-2 overflow-hidden"
          >
            {aiMarkers.map((marker) => {
              const active = selectedMarkerId === marker.id;
              const isRisk = marker.kind === 'risk';
              const tone = isRisk
                ? marker.severity === 'high'
                  ? 'border-[#B83232]/40 text-[#B83232] dark:border-[#F07878]/40 dark:text-[#F07878]'
                  : 'border-[#8F610C]/40 text-[#8F610C] dark:border-[#E6BD72]/40 dark:text-[#E6BD72]'
                : 'border-[#186F50]/40 text-[#186F50] dark:border-[#54C99A]/40 dark:text-[#54C99A]';
              return (
                <button
                  key={marker.id}
                  type="button"
                  data-testid={`ai-marker-chip-${marker.code}`}
                  aria-pressed={active}
                  onClick={() => setSelectedMarkerId((prev) => (prev === marker.id ? null : marker.id))}
                  className={`inline-flex items-center gap-1.5 max-w-[230px] rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${tone} ${
                    active ? 'bg-[#171717]/6 dark:bg-white/10' : 'hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                  }`}
                >
                  <span className="font-mono-num font-bold shrink-0">{marker.code}</span>
                  <span className="truncate text-[#171717] dark:text-[#F5F5F5]">{marker.title}</span>
                  <span className="font-mono-num text-[10px] text-[#636363] dark:text-[#A3A3A3] shrink-0">
                    {marker.anchorLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal Before Sending Gmail Reserve Alert */}
      {alertModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="threshold-alert-confirm-modal"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmSendAlert}
            className="w-full max-w-lg rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold tracking-tight">Confirm Reserve Alert Dispatch</h3>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Review this automated guardrail email before sending via your connected Gmail account.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => setAlertModalOpen(false)}
                className="w-8 h-8 rounded-xl inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">To</span>
                <input
                  type="email"
                  required
                  value={recipientInput}
                  onChange={(e) => setRecipientInput(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Subject</span>
                <input
                  type="text"
                  required
                  value={alertDraftSubject}
                  onChange={(e) => setAlertDraftSubject(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Message Body</span>
                <textarea
                  rows={8}
                  required
                  value={alertDraftBody}
                  onChange={(e) => setAlertDraftBody(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono leading-relaxed"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
              <button
                type="button"
                onClick={() => setAlertModalOpen(false)}
                className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={gmailSync?.sendingAlert}
                data-testid="confirm-send-threshold-alert-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{gmailSync?.sendingAlert ? 'Sending...' : 'Confirm & Send via Gmail'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </MotionCard>
  );
}
