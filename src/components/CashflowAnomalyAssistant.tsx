import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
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
import { apiClient, ApiError } from '../api/client';
import type { CashflowAnomalyBrief, CashflowAnomalyResponse } from '../types';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { formatCents, formatCentsExact } from '../utils/finance';
import {
  buildAnomalyChartModel,
  condenseBriefSummary,
  matchBriefInsightToAnomaly,
  sanitizeBriefCurrencyText,
  type AnomalyChartPoint,
  type VarianceDivergenceBar,
} from '../utils/anomalyChartData';
import {
  parseMonthKeyFromAnomalyId,
  type VarianceBreakdownTarget,
} from '../utils/varianceBreakdown';
import { VarianceBreakdownModal } from './VarianceBreakdownModal';
import { AnimatedNumber } from './AnimatedNumber';
import { getPrivacyPreferences, savePrivacyPreferences } from '../utils/analytics';
import { AiObservationNotice } from './DesignPrimitives';

interface CashflowAnomalyAssistantProps {
  scope?: string;
  compact?: boolean;
  dashboardMode?: boolean;
  span?: number;
}

type AnomalyChartView = 'cashflow' | 'variance' | 'drivers';

const MONTH_WINDOWS = [3, 6, 12] as const;

export function CashflowAnomalyAssistant({
  scope = 'all',
  compact = false,
  dashboardMode = false,
  span = 12,
}: CashflowAnomalyAssistantProps) {
  const [months, setMonths] = useState<number>(6);
  const [chartView, setChartView] = useState<AnomalyChartView>('cashflow');
  const [selectedAnomalyId, setSelectedAnomalyId] = useState<string | null>(null);
  const [showFullDetails, setShowFullDetails] = useState(false);
  const [data, setData] = useState<CashflowAnomalyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [enablingConsent, setEnablingConsent] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [drillTarget, setDrillTarget] = useState<VarianceBreakdownTarget | null>(null);
  const autoTriggeredRef = useRef<Set<string>>(new Set());

  const { refreshUser } = useAuth();
  const { currency, convertCents } = useCurrency();
  const { resolvedTheme } = useTheme();
  const { pushToast } = useToast();
  const isDark = resolvedTheme === 'dark';

  const loadAnomalies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<CashflowAnomalyResponse>(
        `/analytics/cashflow-anomalies?months=${months}&scope=${encodeURIComponent(scope)}`
      );
      setData(res);
    } catch (err) {
      const detail = err instanceof ApiError ? err.detail : 'Unable to load monthly cash flow anomalies.';
      setErrorMsg(detail);
    } finally {
      setLoading(false);
    }
  }, [months, scope]);

  useEffect(() => {
    void loadAnomalies();
  }, [loadAnomalies]);

  useEffect(() => {
    const onLedgerUpdate = () => {
      void loadAnomalies();
    };
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
  }, [loadAnomalies]);

  const generateSummary = useCallback(
    async (force = false) => {
      if (generating) return;
      setGenerating(true);
      setErrorMsg('');
      try {
        const res = await apiClient.post<{
          report: CashflowAnomalyResponse['report'];
          gemini_configured: boolean;
          ai_consent_enabled: boolean;
          brief: CashflowAnomalyBrief;
        }>(
          '/analytics/cashflow-anomalies/summary',
          {
            months,
            scope,
          },
          { timeoutMs: 45_000 }
        );
        setData({
          report: res.report,
          gemini_configured: res.gemini_configured,
          ai_consent_enabled: res.ai_consent_enabled,
          gemini_brief: res.brief,
        });
        if (force) {
          pushToast({
            title: 'Executive anomaly brief updated',
            description: 'Gemini synthesized your latest monthly cash flow variances.',
          });
        }
      } catch (err) {
        const detail = err instanceof ApiError ? err.detail : 'Could not generate Gemini anomaly summary.';
        setErrorMsg(detail);
        if (force) {
          pushToast({ title: 'AI brief unavailable', description: detail, variant: 'error' });
        }
      } finally {
        setGenerating(false);
      }
    },
    [generating, months, scope, pushToast]
  );

  useEffect(() => {
    if (!data) return;
    const { report, ai_consent_enabled, gemini_configured, gemini_brief } = data;
    if (!report.hasRecords || !ai_consent_enabled || !gemini_configured) return;
    const needsBrief = !gemini_brief || gemini_brief.is_stale;
    if (!needsBrief) return;
    const attemptKey = `${months}:${scope}:${report.fingerprint}`;
    if (autoTriggeredRef.current.has(attemptKey)) return;
    autoTriggeredRef.current.add(attemptKey);
    void generateSummary(false);
  }, [data, months, scope, generateSummary]);

  const handleEnableAiAndGenerate = async () => {
    setEnablingConsent(true);
    setErrorMsg('');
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
      await loadAnomalies();
      if (data?.report.hasRecords) {
        await generateSummary(true);
      } else {
        pushToast({
          title: 'AI Briefs enabled',
          description: 'External AI synthesis is ready once cash flow transactions are recorded.',
        });
      }
    } catch {
      pushToast({ title: 'Could not enable AI Assistant consent', variant: 'error' });
    } finally {
      setEnablingConsent(false);
    }
  };

  const report = data?.report;
  const brief = data?.gemini_brief;
  const hasRecords = Boolean(report?.hasRecords);
  const aiConsented = Boolean(data?.ai_consent_enabled);
  const geminiConfigured = Boolean(data?.gemini_configured);
  const anomalies = report?.anomalies ?? [];

  const chartModel = useMemo(() => {
    if (!report) return null;
    return buildAnomalyChartModel({
      monthlySeries: report.monthlySeries,
      baseline: report.baseline,
      anomalies: report.anomalies,
      convertCents,
    });
  }, [report, convertCents]);

  const selectedAnomaly = useMemo(() => {
    if (!chartModel || !selectedAnomalyId) return null;
    return chartModel.indexedAnomalies.find((a) => a.id === selectedAnomalyId) ?? null;
  }, [chartModel, selectedAnomalyId]);

  const linkedInsightByCode = useMemo(() => {
    const map = new Map<string, CashflowAnomalyBrief['bullet_insights'][number]>();
    if (!brief?.bullet_insights || !chartModel) return map;
    for (const item of brief.bullet_insights) {
      const matched = matchBriefInsightToAnomaly(item, chartModel.indexedAnomalies);
      if (matched && !map.has(matched.code)) {
        map.set(matched.code, item);
      }
    }
    return map;
  }, [brief, chartModel]);

  const severityLabel =
    brief?.severity === 'elevated'
      ? 'Elevated Variance'
      : brief?.severity === 'watch'
        ? 'Watch Closely'
        : 'Nominal Trajectory';

  const severityTextClass =
    brief?.severity === 'elevated'
      ? 'text-[#B83232] dark:text-[#F07878]'
      : brief?.severity === 'watch'
        ? 'text-[#8F610C] dark:text-[#E6BD72]'
        : 'text-[#186F50] dark:text-[#54C99A]';

  const briefSummaryText = useMemo(
    () =>
      sanitizeBriefCurrencyText(
        condenseBriefSummary(brief?.executive_summary, dashboardMode ? 1 : 2),
        currency
      ),
    [brief?.executive_summary, currency, dashboardMode]
  );

  const briefTakeaways = useMemo(() => {
    const all = brief?.bullet_insights ?? [];
    const cap = dashboardMode ? 2 : 3;
    return all.slice(0, cap).map((item) => {
      const matched = chartModel
        ? matchBriefInsightToAnomaly(item, chartModel.indexedAnomalies)
        : null;
      return {
        ...item,
        code: matched?.code ?? null,
        anomalyId: matched?.id ?? null,
        metric_impact: sanitizeBriefCurrencyText(item.metric_impact, currency),
        recommended_action: sanitizeBriefCurrencyText(item.recommended_action, currency),
        insight: sanitizeBriefCurrencyText(item.insight, currency),
      };
    });
  }, [brief?.bullet_insights, chartModel, currency, dashboardMode]);

  const isNarrowPanel = dashboardMode && span <= 6;

  // Theme-tuned chart palette
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.08)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const inflowColor = isDark ? '#54C99A' : '#186F50';
  const outflowNeutral = isDark ? '#6E6E6E' : '#8A8A86';
  const outflowSpike = isDark ? '#F07878' : '#B83232';
  const watchColor = isDark ? '#E6BD72' : '#8F610C';
  const netLineColor = isDark ? '#D5BE97' : '#8E744B';
  const bandFill = isDark ? 'rgba(255,255,255,0.045)' : 'rgba(23,23,23,0.045)';
  const inactiveFill = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(23,23,23,0.035)';

  const formatAxisTick = (majorVal: number) => {
    const abs = Math.abs(majorVal);
    const sign = majorVal < 0 ? '-' : '';
    const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : currency === 'INR' ? '₹' : `${currency} `;
    if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 2)}M`;
    if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
    return `${sign}${sym}${Math.round(abs)}`;
  };

  const formatMajorExact = (majorVal: number) =>
    formatCentsExact(Math.round(majorVal * 100), currency);

  const renderCashflowTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: Array<{ payload?: AnomalyChartPoint }>;
  }) => {
    if (!active || !payload?.length || !payload[0]?.payload) return null;
    const pt = payload[0].payload;
    const matchedInsight = pt.primaryAnomaly ? linkedInsightByCode.get(pt.primaryAnomaly.code) : undefined;
    return (
      <div className="max-w-[300px] whitespace-normal break-words rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs shadow-lg space-y-2">
        <div className="flex items-center justify-between gap-3 border-b border-[#E6E6E3] dark:border-[#303030] pb-1.5">
          <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">{pt.label}</span>
          <span className="text-[10.5px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
            {pt.txCount} tx
          </span>
        </div>

        {pt.isInactive ? (
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            Zero ledger activity recorded this month.
          </p>
        ) : (
          <div className="space-y-1 font-mono-num tabular-nums text-[11px]">
            <div className="flex justify-between gap-4">
              <span className="text-[#636363] dark:text-[#A3A3A3]">Inflow</span>
              <span className="text-[#186F50] dark:text-[#54C99A] font-medium">
                {formatMajorExact(pt.inflow)}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#636363] dark:text-[#A3A3A3]">Outflow</span>
              <span
                className={`font-medium ${
                  pt.isOutflowSpike
                    ? 'text-[#B83232] dark:text-[#F07878]'
                    : 'text-[#171717] dark:text-[#F5F5F5]'
                }`}
              >
                {formatMajorExact(pt.outflow)}
              </span>
            </div>
            <div className="flex justify-between gap-4 pt-1 border-t border-[#E6E6E3] dark:border-[#303030]">
              <span className="text-[#636363] dark:text-[#A3A3A3]">Net Flow</span>
              <span
                className={`font-semibold ${
                  pt.net >= 0
                    ? 'text-[#186F50] dark:text-[#54C99A]'
                    : 'text-[#B83232] dark:text-[#F07878]'
                }`}
              >
                {formatMajorExact(pt.net)}
              </span>
            </div>
            {pt.topExpenseCategory !== 'None' && pt.topExpense > 0 && (
              <div className="flex justify-between gap-4 pt-1">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Top Driver</span>
                <span className="text-[#171717] dark:text-[#F5F5F5]">
                  {pt.topExpenseCategory} ({formatMajorExact(pt.topExpense)})
                </span>
              </div>
            )}
          </div>
        )}

        {pt.anomalies.length > 0 && (
          <div className="pt-1.5 border-t border-[#E6E6E3] dark:border-[#303030] space-y-1">
            {pt.anomalies.map((a) => (
              <div key={a.id} className="text-[11px] leading-snug">
                <span className="font-semibold text-[#B83232] dark:text-[#F07878]">
                  {a.code} · {a.variancePct > 0 ? '+' : ''}
                  {a.variancePct}% (z {a.zScore})
                </span>
                <p className="text-[#636363] dark:text-[#A3A3A3]">{a.title}</p>
              </div>
            ))}
            {matchedInsight?.recommended_action && (
              <p className="text-[11px] text-[#186F50] dark:text-[#54C99A] pt-0.5 leading-snug">
                {sanitizeBriefCurrencyText(matchedInsight.recommended_action, currency)}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderVarianceTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: Array<{ payload?: VarianceDivergenceBar }>;
  }) => {
    if (!active || !payload?.length || !payload[0]?.payload) return null;
    const bar = payload[0].payload;
    return (
      <div className="max-w-[290px] whitespace-normal break-words rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs shadow-lg space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
            {bar.code} · {bar.title}
          </span>
        </div>
        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-snug">{bar.detail}</p>
        <div className="pt-1 border-t border-[#E6E6E3] dark:border-[#303030] flex justify-between gap-4 font-mono-num tabular-nums text-[11px]">
          <span>
            {bar.variancePct > 0 ? '+' : ''}
            {bar.variancePct}% · z {bar.zScore}
          </span>
          <span className="font-semibold text-[#B83232] dark:text-[#F07878]">
            {formatMajorExact(bar.impactMajor)}
          </span>
        </div>
      </div>
    );
  };

  const renderDriversTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: Array<{
      payload?: {
        label: string;
        category: string;
        amount: number;
        totalOutflow: number;
        shareOfOutflowPct: number;
      };
    }>;
  }) => {
    if (!active || !payload?.length || !payload[0]?.payload) return null;
    const d = payload[0].payload;
    return (
      <div className="max-w-[260px] whitespace-normal rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs shadow-lg space-y-1">
        <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
          {d.label} · {d.category}
        </p>
        <div className="space-y-0.5 font-mono-num tabular-nums text-[11px]">
          <div className="flex justify-between gap-4">
            <span className="text-[#636363] dark:text-[#A3A3A3]">Top Category</span>
            <span className="font-medium">{formatMajorExact(d.amount)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[#636363] dark:text-[#A3A3A3]">Total Outflow</span>
            <span>{formatMajorExact(d.totalOutflow)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[#636363] dark:text-[#A3A3A3]">Share of Spend</span>
            <span className="text-[#186F50] dark:text-[#54C99A] font-medium">
              {d.shareOfOutflowPct}%
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      data-testid="cashflow-anomaly-assistant"
      data-widget={dashboardMode ? 'dashboard-spending-insights' : undefined}
      aria-label={
        dashboardMode
          ? 'AI-Powered Spending Insights and Monthly Cash Flow Anomalies'
          : 'Gemini Monthly Cash Flow Anomaly Executive Brief'
      }
      className={`rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 ${
        dashboardMode ? 'h-full flex flex-col justify-between gap-5' : 'space-y-5'
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <Sparkles className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
            <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">
              {dashboardMode ? 'Gemini Spending Insights' : 'Gemini Treasury Intelligence'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Monthly Cash Flow Anomalies</span>
            {brief && (
              <>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${severityTextClass}`}>{severityLabel}</span>
              </>
            )}
          </div>
          <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
            {dashboardMode
              ? 'AI Spending Insights & Anomaly Watch'
              : 'Visual Cash Flow Anomaly Analysis & Brief'}
          </h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Spikes, volatility bands, and primary spend drivers mapped directly onto your ledger graph, paired with a brief summary.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
            role="group"
            aria-label="Monthly analysis window"
          >
            {MONTH_WINDOWS.map((m) => {
              const active = months === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMonths(m);
                    setSelectedAnomalyId(null);
                  }}
                  aria-pressed={active}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {m}M
                </button>
              );
            })}
          </div>

          {hasRecords && aiConsented && (
            <button
              type="button"
              disabled={generating || loading}
              onClick={() => void generateSummary(true)}
              data-testid="generate-anomaly-summary-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{generating ? 'Synthesizing...' : brief ? 'Regenerate Brief' : 'Generate AI Brief'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Loading skeleton */}
      {loading && !data ? (
        <div className="space-y-4 py-2" aria-busy="true">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-12 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
            ))}
          </div>
          <div className="h-[280px] rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
        </div>
      ) : !hasRecords ? (
        <div className="py-6 px-4 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-start gap-3">
          <div className="space-y-1">
            <p className="text-sm font-medium">No monthly cash flow history yet</p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              Record income, expenses, or account transfers to visualize monthly anomalies and generate a concise brief.
            </p>
          </div>
          <Link
            to="/transactions"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:opacity-90"
          >
            <span>Open Ledger</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Compact Baseline Metrics Strip */}
          <div
            className={`grid ${
              isNarrowPanel ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'
            } gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]`}
          >
            <div>
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Avg Monthly Inflow</p>
              <p className="text-base font-semibold font-mono-num tabular-nums mt-0.5 text-[#186F50] dark:text-[#54C99A]">
                <AnimatedNumber
                  value={convertCents(report?.baseline.avgInflowCents ?? 0)}
                  formatter={(v) => formatCentsExact(Math.round(v), currency)}
                />
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Avg Monthly Outflow</p>
              <p className="text-base font-semibold font-mono-num tabular-nums mt-0.5">
                <AnimatedNumber
                  value={convertCents(report?.baseline.avgOutflowCents ?? 0)}
                  formatter={(v) => formatCentsExact(Math.round(v), currency)}
                />
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Avg Monthly Net</p>
              <p
                className={`text-base font-semibold font-mono-num tabular-nums mt-0.5 ${
                  (report?.baseline.avgNetCents ?? 0) >= 0
                    ? 'text-[#186F50] dark:text-[#54C99A]'
                    : 'text-[#B83232] dark:text-[#F07878]'
                }`}
              >
                <AnimatedNumber
                  value={convertCents(report?.baseline.avgNetCents ?? 0)}
                  formatter={(v) => formatCentsExact(Math.round(v), currency)}
                />
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Anomaly Signals</p>
              <p className="text-base font-semibold font-mono-num tabular-nums mt-0.5">
                <AnimatedNumber
                  value={anomalies.length}
                  durationMs={420}
                  formatter={(v) => `${Math.round(v)} ${Math.round(v) === 1 ? 'signal' : 'signals'}`}
                />
                {chartModel && (
                  <span className="text-[11px] font-normal text-[#636363] dark:text-[#A3A3A3]">
                    {' '}
                    · {chartModel.activeMonths}/{months} active mo
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* PRIMARY VISUAL SECTION: Graph-First Anomaly Explorer */}
          {chartModel && (
            <div className="space-y-3" data-testid="anomaly-graph-section">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {!dashboardMode ? (
                  <div
                    role="tablist"
                    aria-label="Anomaly graph view"
                    className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
                  >
                    {(
                      [
                        { key: 'cashflow', label: 'Cash Flow & Spikes' },
                        { key: 'variance', label: 'Variance & Z-Score' },
                        { key: 'drivers', label: 'Expense Drivers' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={chartView === tab.key}
                        data-testid={`anomaly-chart-tab-${tab.key}`}
                        onClick={() => setChartView(tab.key)}
                        className={`px-3 py-1 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          chartView === tab.key
                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                            : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">
                    Trailing {months}M Cash Flow &amp; Anomaly Signals
                  </span>
                )}

                {/* Legend */}
                {(chartView === 'cashflow' || dashboardMode) ? (
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-[#186F50] dark:bg-[#54C99A]" />
                      Inflow
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-[#8A8A86] dark:bg-[#6E6E6E]" />
                      Outflow
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-[#B83232] dark:bg-[#F07878]" />
                      Spike
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-[2px] bg-[#8E744B] dark:bg-[#D5BE97]" />
                      Net Flow
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-2 rounded-[2px] bg-[#171717]/10 dark:bg-white/10 border border-[#E6E6E3] dark:border-[#303030]" />
                      ±1σ Band
                    </span>
                  </div>
                ) : chartView === 'drivers' ? (
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-[#8E744B] dark:bg-[#D5BE97]" />
                      Top Category Driver
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-[#171717]/15 dark:bg-white/20" />
                      Total Outflow
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Active Chart Surface */}
              <div
                className={`relative w-full ${
                  dashboardMode ? 'h-[205px]' : 'h-[310px]'
                } rounded-xl bg-[#FAFAF8] dark:bg-[#151515] border border-[#E6E6E3] dark:border-[#303030] pt-3 pr-3 pb-1 pl-1`}
              >
                {chartView === 'cashflow' || dashboardMode ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={chartModel.points}
                      margin={{ top: 20, right: 78, left: 6, bottom: 4 }}
                      onClick={(state) => {
                        const label = state?.activeLabel;
                        if (!label) return;
                        const pt = chartModel.points.find((p) => p.label === label);
                        if (pt?.primaryAnomaly) {
                          setSelectedAnomalyId((cur) =>
                            cur === pt.primaryAnomaly!.id ? null : pt.primaryAnomaly!.id
                          );
                        }
                      }}
                    >
                      <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />

                      {/* Inactive zero-activity spans highlighted visually */}
                      {chartModel.inactiveWindows.map((win) => (
                        <ReferenceArea
                          key={`${win.startLabel}-${win.endLabel}`}
                          x1={win.startLabel}
                          x2={win.endLabel}
                          fill={inactiveFill}
                          fillOpacity={1}
                          label={{
                            value: `${win.count}M inactive`,
                            position: 'insideTop',
                            fill: axisTickColor,
                            fontSize: 10,
                          }}
                        />
                      ))}

                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        tickLine={false}
                        axisLine={{ stroke: gridColor }}
                      />
                      <YAxis
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        width={62}
                        domain={[0, chartModel.maxFlowDomain]}
                        tickFormatter={formatAxisTick}
                      />
                      <Tooltip content={renderCashflowTooltip as never} />

                      {/* Outflow ±1σ volatility range */}
                      <Area
                        type="monotone"
                        dataKey="outflowBandRange"
                        name="Outflow ±1σ Band"
                        stroke="none"
                        fill={bandFill}
                        isAnimationActive={false}
                      />

                      {/* Baseline dashed lines */}
                      {chartModel.points[0] && chartModel.points[0].avgInflow > 0 && (
                        <ReferenceLine
                          y={chartModel.points[0].avgInflow}
                          stroke={inflowColor}
                          strokeDasharray="4 4"
                          strokeOpacity={0.55}
                          label={{
                            value: `In ${formatAxisTick(chartModel.points[0].avgInflow)}`,
                            position: 'right',
                            fill: inflowColor,
                            fontSize: 10,
                          }}
                        />
                      )}
                      {chartModel.points[0] && chartModel.points[0].avgOutflow > 0 && (
                        <ReferenceLine
                          y={chartModel.points[0].avgOutflow}
                          stroke={outflowNeutral}
                          strokeDasharray="4 4"
                          strokeOpacity={0.6}
                          label={{
                            value: `Out ${formatAxisTick(chartModel.points[0].avgOutflow)}`,
                            position: 'right',
                            fill: axisTickColor,
                            fontSize: 10,
                          }}
                        />
                      )}

                      <Bar dataKey="inflow" name="Inflow" barSize={dashboardMode ? 12 : 20} radius={[4, 4, 0, 0]}>
                        {chartModel.points.map((pt) => (
                          <Cell
                            key={`in-${pt.monthKey}`}
                            fill={pt.isInflowDrop ? watchColor : inflowColor}
                            fillOpacity={pt.isInactive ? 0.15 : 0.88}
                          />
                        ))}
                      </Bar>
                      <Bar dataKey="outflow" name="Outflow" barSize={dashboardMode ? 12 : 20} radius={[4, 4, 0, 0]}>
                        {chartModel.points.map((pt) => (
                          <Cell
                            key={`out-${pt.monthKey}`}
                            fill={pt.isOutflowSpike ? outflowSpike : outflowNeutral}
                            fillOpacity={pt.isInactive ? 0.15 : pt.isOutflowSpike ? 0.92 : 0.72}
                          />
                        ))}
                      </Bar>

                      <Line
                        type="monotone"
                        dataKey="net"
                        name="Net Flow"
                        stroke={netLineColor}
                        strokeWidth={2}
                        dot={{ r: 3, fill: netLineColor, strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                      />

                      {/* Anomaly Markers directly on the plot */}
                      {chartModel.points
                        .filter((pt) => pt.primaryAnomaly)
                        .map((pt) => {
                          const anom = pt.primaryAnomaly!;
                          const yVal =
                            anom.kind === 'inflow_drop'
                              ? pt.inflow
                              : anom.kind === 'negative_net'
                                ? Math.max(0, pt.outflow)
                                : pt.outflow;
                          const isSelected = selectedAnomalyId === anom.id;
                          const dotColor =
                            anom.severity === 'elevated' ? outflowSpike : watchColor;
                          return (
                            <ReferenceDot
                              key={`dot-${anom.id}`}
                              x={pt.label}
                              y={yVal}
                              r={isSelected ? 7 : 5}
                              fill={dotColor}
                              stroke={isDark ? '#191919' : '#FFFFFF'}
                              strokeWidth={2}
                              label={{
                                value: anom.code,
                                position: 'top',
                                fill: dotColor,
                                fontSize: 10,
                                fontWeight: 700,
                              }}
                              onClick={() =>
                                setSelectedAnomalyId((cur) => (cur === anom.id ? null : anom.id))
                              }
                            />
                          );
                        })}
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : chartView === 'variance' ? (
                  chartModel.varianceBars.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                      No statistical variance spikes detected in this {months}-month window.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={chartModel.varianceBars}
                        layout="vertical"
                        margin={{ top: 12, right: 32, left: 16, bottom: 8 }}
                      >
                        <CartesianGrid stroke={gridColor} strokeDasharray="3 3" horizontal={false} />
                        <XAxis
                          type="number"
                          tick={{ fill: axisTickColor, fontSize: 11 }}
                          tickLine={false}
                          axisLine={{ stroke: gridColor }}
                          tickFormatter={(v) => `${v > 0 ? '+' : ''}${v}%`}
                        />
                        <YAxis
                          type="category"
                          dataKey="shortTitle"
                          width={165}
                          tick={{ fill: axisTickColor, fontSize: 11 }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <ReferenceLine x={0} stroke={axisTickColor} strokeOpacity={0.6} />
                        <Tooltip content={renderVarianceTooltip as never} />
                        <Bar
                          dataKey="variancePct"
                          name="Variance vs Baseline"
                          barSize={22}
                          radius={[0, 4, 4, 0]}
                        >
                          {chartModel.varianceBars.map((bar) => (
                            <Cell
                              key={bar.id}
                              fill={
                                bar.severity === 'elevated'
                                  ? outflowSpike
                                  : bar.severity === 'watch'
                                    ? watchColor
                                    : outflowNeutral
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )
                ) : chartModel.categoryDrivers.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                    No active monthly expense categories found in this window.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartModel.categoryDrivers}
                      margin={{ top: 28, right: 20, left: 8, bottom: 6 }}
                    >
                      <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        tickLine={false}
                        axisLine={{ stroke: gridColor }}
                      />
                      <YAxis
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        width={62}
                        tickFormatter={formatAxisTick}
                      />
                      <Tooltip content={renderDriversTooltip as never} />
                      <Bar
                        dataKey="amount"
                        name="Top Category Driver"
                        fill={netLineColor}
                        barSize={28}
                        radius={[4, 4, 0, 0]}
                        label={{
                          dataKey: 'category',
                          position: 'top',
                          fill: axisTickColor,
                          fontSize: 10,
                        }}
                      />
                      <Bar
                        dataKey="totalOutflow"
                        name="Total Outflow"
                        fill={isDark ? 'rgba(255,255,255,0.16)' : 'rgba(23,23,23,0.12)'}
                        barSize={28}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              {/* Interactive Anomaly Signal Selector Strip */}
              {chartModel.indexedAnomalies.length > 0 && !dashboardMode && (
                <div className="space-y-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {chartModel.indexedAnomalies.map((anom) => {
                      const isSelected = selectedAnomalyId === anom.id;
                      const isNegative =
                        anom.metricImpactCents < 0 ||
                        anom.kind === 'inflow_drop' ||
                        anom.kind === 'negative_net';
                      return (
                        <button
                          key={anom.id}
                          type="button"
                          data-testid={`anomaly-chip-${anom.code}`}
                          onClick={() =>
                            setSelectedAnomalyId((cur) => (cur === anom.id ? null : anom.id))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isSelected
                              ? 'border-[#B83232] dark:border-[#F07878] bg-[#B83232]/10 dark:bg-[#F07878]/15 text-[#171717] dark:text-[#F5F5F5]'
                              : 'border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                          }`}
                        >
                          <span
                            className={`font-semibold ${
                              anom.severity === 'elevated'
                                ? 'text-[#B83232] dark:text-[#F07878]'
                                : 'text-[#8F610C] dark:text-[#E6BD72]'
                            }`}
                          >
                            {anom.code}
                          </span>
                          <span>{anom.label}</span>
                          <span className="font-mono-num tabular-nums">
                            {anom.variancePct > 0 ? '+' : ''}
                            {anom.variancePct}%
                          </span>
                          <span className={isNegative ? 'text-[#B83232] dark:text-[#F07878]' : ''}>
                            {formatCents(convertCents(anom.metricImpactCents), currency, true)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Clean inline callout bar below graph (never obscures chart labels) */}
                  {selectedAnomaly && (
                    <div
                      data-testid="anomaly-marker-callout"
                      className="rounded-xl bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#B83232]/35 dark:border-[#F07878]/35 px-3.5 py-2.5 text-xs flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-semibold">
                          <span className="text-[#B83232] dark:text-[#F07878]">
                            {selectedAnomaly.code} · {selectedAnomaly.title}
                          </span>
                          <span className="font-mono-num text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                            {selectedAnomaly.variancePct > 0 ? '+' : ''}
                            {selectedAnomaly.variancePct}% · z {selectedAnomaly.zScore} ·{' '}
                            {formatCentsExact(convertCents(selectedAnomaly.metricImpactCents), currency)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-snug">
                          {selectedAnomaly.detail}
                        </p>
                        {linkedInsightByCode.get(selectedAnomaly.code)?.recommended_action && (
                          <p className="text-[11px] text-[#186F50] dark:text-[#54C99A] leading-snug">
                            {sanitizeBriefCurrencyText(
                              linkedInsightByCode.get(selectedAnomaly.code)!.recommended_action,
                              currency
                            )}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-testid="anomaly-callout-inspect-btn"
                          onClick={() =>
                            setDrillTarget({
                              kind: selectedAnomaly.kind,
                              title: selectedAnomaly.title,
                              label: selectedAnomaly.label,
                              monthKey:
                                selectedAnomaly.monthKey ||
                                parseMonthKeyFromAnomalyId(selectedAnomaly.id) ||
                                undefined,
                              category: selectedAnomaly.category,
                              severity: selectedAnomaly.severity,
                              variancePct: selectedAnomaly.variancePct,
                              zScore: selectedAnomaly.zScore,
                              impactCents: selectedAnomaly.metricImpactCents,
                              scope,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-2.5 py-1 text-[11px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
                        >
                          <span>Inspect line items</span>
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedAnomalyId(null)}
                          aria-label="Close anomaly callout"
                          className="text-[#636363] hover:text-[#171717] dark:hover:text-[#F5F5F5] p-0.5 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* BRIEF WRITTEN SUMMARY SECTION (intentionally concise below the graph) */}
          {!aiConsented ? (
            <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3 max-w-2xl">
                <Lock className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] mt-0.5 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-xs font-semibold">AI Brief Requires Privacy Opt-In</p>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                    Enable AI sharing to add a brief Gemini takeaway beneath the graph.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={enablingConsent}
                onClick={() => void handleEnableAiAndGenerate()}
                data-testid="enable-ai-brief-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{enablingConsent ? 'Enabling...' : 'Enable AI Briefs'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3 pt-4 border-t border-[#E6E6E3] dark:border-[#303030]">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#B83232]/35 dark:border-[#F07878]/35 bg-[#B83232]/10 dark:bg-[#F07878]/10 px-3.5 py-2.5 text-xs text-[#B83232] dark:text-[#F07878] flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </span>
                  {geminiConfigured && (
                    <button
                      type="button"
                      onClick={() => void generateSummary(true)}
                      className="rounded-lg bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1 text-[11px] font-medium"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}

              {generating && !brief && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-[#186F50] dark:text-[#54C99A]">
                    Drafting brief takeaway from the {months}M anomaly graph...
                  </p>
                  <div className="h-3 w-4/5 rounded bg-[#E9E9E5] dark:bg-[#222222] animate-pulse" />
                </div>
              )}

              {brief && (
                <div className="space-y-3" data-testid="gemini-anomaly-brief-content">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        Brief Takeaway
                      </h3>
                      <AiObservationNotice label={`AI brief · ${brief.model}`} />
                      {brief.is_stale && (
                        <span className="text-[11px] text-[#8F610C] dark:text-[#E6BD72] font-medium">
                          Outdated — regenerate
                        </span>
                      )}
                    </div>
                    <div className="inline-flex items-center gap-3">
                      {dashboardMode && (
                        <Link
                          to="/analytics"
                          className="text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Full Analytics</span>
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </Link>
                      )}
                      <Link
                        to="/assistant"
                        className="text-[11px] font-medium text-[#186F50] dark:text-[#54C99A] hover:underline inline-flex items-center gap-1"
                      >
                        <span>Ask Assistant</span>
                        <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>

                  {/* 1–2 concise sentences */}
                  <p className="text-xs leading-relaxed text-[#171717] dark:text-[#F5F5F5] max-w-4xl">
                    {briefSummaryText}
                  </p>

                  {/* Short Scannable Takeaway Row (max 3 brief cards, hairline separated) */}
                  {briefTakeaways.length > 0 && (
                    <div
                      className={`grid grid-cols-1 ${
                        dashboardMode ? 'md:grid-cols-2' : 'md:grid-cols-3'
                      } gap-3 pt-1`}
                    >
                      {briefTakeaways.map((item, idx) => (
                        <button
                          key={`${item.title}-${idx}`}
                          type="button"
                          onClick={() => {
                            if (item.anomalyId) {
                              setChartView('cashflow');
                              setSelectedAnomalyId((cur) =>
                                cur === item.anomalyId ? null : item.anomalyId
                              );
                            }
                          }}
                          className="text-left pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030] space-y-1 hover:border-[#186F50] dark:hover:border-[#54C99A] transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                              {item.code ? `${item.code} · ` : ''}
                              {item.title}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#186F50] dark:text-[#54C99A] leading-snug line-clamp-2">
                            {item.recommended_action}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Collapsible full written narrative & table (keeps default view clean & graph-first) */}
                  {!dashboardMode && (
                    <div className="pt-1">
                      <button
                        type="button"
                        data-testid="toggle-full-anomaly-details"
                        aria-expanded={showFullDetails}
                        onClick={() => setShowFullDetails((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                      >
                        {showFullDetails ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {showFullDetails
                            ? 'Hide full narrative & signal table'
                            : `Show full narrative & signal table (${anomalies.length})`}
                        </span>
                      </button>

                      {showFullDetails && (
                        <div className="mt-3 pt-3 border-t border-[#E6E6E3] dark:border-[#303030] space-y-4 text-xs">
                          <p className="leading-relaxed text-[#636363] dark:text-[#A3A3A3]">
                            {sanitizeBriefCurrencyText(brief.executive_summary, currency)}
                          </p>

                          {anomalies.length > 0 && (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead>
                                  <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                                    <th className="py-2 pr-3 font-medium">Month</th>
                                    <th className="py-2 pr-3 font-medium">Signal</th>
                                    <th className="py-2 pr-3 font-medium">Severity</th>
                                    <th className="py-2 pr-3 font-medium text-right">Variance</th>
                                    <th className="py-2 font-medium text-right">Impact</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                                  {anomalies.map((a) => {
                                    const isNegative =
                                      a.metricImpactCents < 0 ||
                                      a.kind === 'inflow_drop' ||
                                      a.kind === 'negative_net';
                                    const sevColor =
                                      a.severity === 'elevated'
                                        ? 'text-[#B83232] dark:text-[#F07878]'
                                        : a.severity === 'watch'
                                          ? 'text-[#8F610C] dark:text-[#E6BD72]'
                                          : 'text-[#636363] dark:text-[#A3A3A3]';
                                    return (
                                      <tr
                                        key={a.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() =>
                                          setDrillTarget({
                                            kind: a.kind,
                                            title: a.title,
                                            label: a.label,
                                            monthKey: a.monthKey || parseMonthKeyFromAnomalyId(a.id) || undefined,
                                            category: a.category,
                                            severity: a.severity,
                                            variancePct: a.variancePct,
                                            zScore: a.zScore,
                                            impactCents: a.metricImpactCents,
                                            scope,
                                          })
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            setDrillTarget({
                                              kind: a.kind,
                                              title: a.title,
                                              label: a.label,
                                              monthKey: a.monthKey || parseMonthKeyFromAnomalyId(a.id) || undefined,
                                              category: a.category,
                                              severity: a.severity,
                                              variancePct: a.variancePct,
                                              zScore: a.zScore,
                                              impactCents: a.metricImpactCents,
                                              scope,
                                            });
                                          }
                                        }}
                                        className="cursor-pointer hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                                        title="Click to inspect line-item breakdown"
                                      >
                                        <td className="py-2 pr-3 font-mono-num whitespace-nowrap">{a.label}</td>
                                        <td className="py-2 pr-3">
                                          <p className="font-medium text-[#171717] dark:text-[#F5F5F5]">{a.title}</p>
                                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{a.detail}</p>
                                        </td>
                                        <td className={`py-2 pr-3 capitalize font-medium whitespace-nowrap ${sevColor}`}>
                                          {a.severity}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono-num tabular-nums whitespace-nowrap">
                                          <span className="inline-flex items-center gap-1">
                                            {a.variancePct >= 0 ? (
                                              <TrendingUp className="w-3 h-3 text-[#B83232] dark:text-[#F07878]" />
                                            ) : (
                                              <TrendingDown className="w-3 h-3 text-[#B83232] dark:text-[#F07878]" />
                                            )}
                                            {a.variancePct > 0 ? '+' : ''}
                                            {a.variancePct}%
                                          </span>
                                        </td>
                                        <td
                                          className={`py-2 text-right font-mono-num tabular-nums font-medium whitespace-nowrap ${
                                            isNegative
                                              ? 'text-[#B83232] dark:text-[#F07878]'
                                              : 'text-[#171717] dark:text-[#F5F5F5]'
                                          }`}
                                        >
                                          {formatCentsExact(convertCents(a.metricImpactCents), currency)}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {!brief && !generating && !errorMsg && !geminiConfigured && (
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                  Gemini API key is not configured on the server yet. The interactive anomaly graph above remains live from your local ledger.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      <VarianceBreakdownModal
        target={drillTarget}
        onClose={() => setDrillTarget(null)}
      />
    </section>
  );
}
