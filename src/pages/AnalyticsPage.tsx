import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { motion, useReducedMotion } from 'motion/react';
import { Landmark, TrendingUp, TrendingDown, Minus, Activity, Check } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient } from '../api/client';
import type { AnalyticsOverview } from '../types';
import { convertCentsValue, convertMonthlySeriesForDisplay } from '../utils/currencyConversion';
import { formatCents, formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { AURELIS_EASE, MotionCard, MotionSection } from '../components/MotionPrimitives';
import { PageHeader } from '../components/DesignPrimitives';
import { DashboardSkeleton } from '../components/Skeletons';
import { LiquidTabs } from '../components/OpticalGlass';
import { AnalyticsExportMenu } from '../components/AnalyticsExportMenu';
import { CashflowAnomalyAssistant } from '../components/CashflowAnomalyAssistant';
import { CashflowForecastChart } from '../components/CashflowForecastChart';
import { RiskAlertsPanel } from '../components/RiskAlertsPanel';
import { CashflowDrilldownPanel } from '../components/CashflowDrilldownPanel';
import { AgingReportPanel } from '../components/AgingReportPanel';
import { RecurringVendorSpendChart } from '../components/RecurringVendorSpendChart';
import { BankReconciliationPanel } from '../components/BankReconciliationPanel';
import { useMetricFlash } from '../hooks/usePerceivedPerf';
import { AppSelect } from '../components/AppSelect';

interface TelemetrySummary {
  total_page_views: number;
  total_cta_clicks: number;
  unique_sessions: number;
  avg_load_ms: number;
  p95_load_ms: number;
  top_routes: Array<{ route: string; views: number }>;
  recent_events: Array<{
    id: number;
    event_type: string;
    route: string;
    label: string;
    duration_ms: number | null;
    created_at: string;
  }>;
}

const DATE_PRESETS = [
  { id: '7', label: '7 days', days: 7 },
  { id: '30', label: '30 days', days: 30 },
  { id: '90', label: '90 days', days: 90 },
  { id: '365', label: '12 months', days: 365 },
  { id: 'custom', label: 'Custom', days: 180 },
];

export function AnalyticsPage() {
  const [searchParams] = useSearchParams();
  const initialMetric = searchParams.get('metric') || 'revenue';
  const [activeMetric, setActiveMetric] = useState(initialMetric);
  const [preset, setPreset] = useState('30');
  const [customDays, setCustomDays] = useState(45);
  const [comparePrev, setComparePrev] = useState(true);
  const [reportCadence, setReportCadence] = useState<'monthly' | 'quarterly' | 'annual'>('monthly');
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const { currency, rateFromBase } = useCurrency();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const { pushToast } = useToast();
  const locale = useMemo(() => resolveCurrencyLocale(currency), [currency]);
  const kpiFlashing = useMetricFlash(overview);
  const prefersReducedMotion = useReducedMotion();

  const days = preset === 'custom' ? customDays : Number(preset);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [data, tel] = await Promise.all([
        apiClient.get<AnalyticsOverview>(`/analytics/overview?days=${days}`),
        apiClient.get<TelemetrySummary>('/analytics/telemetry').catch(() => null),
      ]);
      setOverview(data);
      if (tel) setTelemetry(tel);
    } catch {
      pushToast({ title: 'Unable to load analytics', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [days, pushToast]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    const onLedgerUpdate = () => {
      void loadAnalytics();
    };
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
  }, [loadAnalytics]);

  const convertedOverview = useMemo<AnalyticsOverview | null>(() => {
    if (!overview) return null;
    if (rateFromBase === 1) return overview;
    return {
      ...overview,
      kpis: {
        ...overview.kpis,
        total_revenue_cents: convertCentsValue(overview.kpis.total_revenue_cents, rateFromBase),
        total_expenses_cents: convertCentsValue(overview.kpis.total_expenses_cents, rateFromBase),
        net_profit_cents: convertCentsValue(overview.kpis.net_profit_cents, rateFromBase),
        net_cashflow_cents: convertCentsValue(overview.kpis.net_cashflow_cents, rateFromBase),
        total_assets_cents: convertCentsValue(overview.kpis.total_assets_cents, rateFromBase),
      },
      monthly_series: convertMonthlySeriesForDisplay(overview.monthly_series, rateFromBase),
      expense_by_category: overview.expense_by_category.map((cat) => ({
        ...cat,
        amount_cents: convertCentsValue(cat.amount_cents, rateFromBase),
      })),
    };
  }, [overview, rateFromBase]);

  if (loading && !overview) {
    return <DashboardSkeleton />;
  }

  const k = convertedOverview?.kpis;
  const metricCards = [
    { id: 'revenue', label: 'Revenue', value: k?.total_revenue_cents ?? 0, delta: k?.revenue_delta_pct ?? 0 },
    { id: 'expenses', label: 'Expenses', value: k?.total_expenses_cents ?? 0, delta: k?.expenses_delta_pct ?? 0 },
    { id: 'profit', label: 'Profit & Loss', value: k?.net_profit_cents ?? 0, delta: k?.profit_delta_pct ?? 0 },
    { id: 'cashflow', label: 'Net Cash Flow', value: k?.net_cashflow_cents ?? 0, delta: k?.cashflow_delta_pct ?? 0 },
    { id: 'assets', label: 'Asset Base', value: k?.total_assets_cents ?? 0, delta: k?.assets_delta_pct ?? 0 },
  ];

  return (
    <div className="space-y-6">
      <MotionSection>
        <PageHeader
          kicker="Executive Reporting"
          title="Analytics & Financial Reporting"
          subtitle="Database-backed P&L, cash flow velocity, expense allocation and exportable executive reports."
          actions={
            <>
              <Link
                to="/treasury"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] transition-colors whitespace-nowrap"
              >
                <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Treasury</span>
              </Link>
              <AppSelect
                aria-label="Report cadence"
                value={reportCadence}
                onChange={(e) => setReportCadence(e.target.value as 'monthly' | 'quarterly' | 'annual')}
                className="rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium"
              >
                <option value="monthly">Monthly Report</option>
                <option value="quarterly">Quarterly Report</option>
                <option value="annual">Annual Report</option>
              </AppSelect>
              <AnalyticsExportMenu
                overview={convertedOverview}
                currency={currency}
                days={days}
                cadence={reportCadence}
              />
            </>
          }
        />
      </MotionSection>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5 max-w-full">
          <LiquidTabs
            layoutId="analytics-date-presets"
            size="sm"
            tabs={DATE_PRESETS.map((p) => ({ id: p.id, label: p.label }))}
            value={preset}
            onChange={setPreset}
          />
          {preset === 'custom' && (
            <label className="inline-flex items-center gap-2 text-xs bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] rounded-xl px-3 py-1.5">
              <span className="text-[#636363] dark:text-[#A3A3A3]">Days:</span>
              <input
                type="number"
                min={1}
                max={730}
                value={customDays}
                onChange={(e) => setCustomDays(Math.max(1, Number(e.target.value) || 30))}
                className="w-14 bg-transparent font-mono-num focus:outline-none"
              />
            </label>
          )}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={comparePrev}
          onClick={() => setComparePrev((v) => !v)}
          className="inline-flex items-center gap-2.5 text-xs font-medium text-[#171717] dark:text-[#F5F5F5]"
        >
          <span
            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
              comparePrev ? 'bg-[#171717] dark:bg-[#F5F5F5] justify-end' : 'bg-[#E9E9E5] dark:bg-[#303030] justify-start'
            }`}
          >
            <span className={`w-4 h-4 rounded-full ${comparePrev ? 'bg-white dark:bg-[#171717]' : 'bg-white'}`} />
          </span>
          <span>vs previous period</span>
        </button>
      </div>

      {/* 5 Metric Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {metricCards.map((card, index) => {
          const active = activeMetric === card.id;
          const deltaColor =
            card.delta > 0
              ? 'text-[#54C99A]'
              : card.delta < 0
                ? 'text-[#F07878]'
                : active
                  ? 'text-[#A3A3A3]'
                  : 'text-[#636363] dark:text-[#A3A3A3]';
          const DeltaIcon = card.delta > 0 ? TrendingUp : card.delta < 0 ? TrendingDown : Minus;
          return (
            <motion.button
              key={card.id}
              type="button"
              data-testid={`analytics-kpi-${card.id}`}
              aria-pressed={active}
              onClick={() => setActiveMetric(card.id)}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.988 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.28, delay: index * 0.045, ease: AURELIS_EASE }
              }
              whileHover={prefersReducedMotion ? undefined : { y: -3, transition: { duration: 0.18, ease: AURELIS_EASE } }}
              className={`text-left rounded-[18px] p-5 border aurelis-card-interactive ${
                active
                  ? 'bg-[#171717] dark:bg-[#191919] text-white border-[#262626] dark:border-white/40 ring-2 ring-[#171717]/15 dark:ring-white/25'
                  : 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border-[#E6E6E3] dark:border-[#303030]'
              } ${kpiFlashing ? 'metric-flash-active' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className={`text-xs font-medium ${active ? 'text-[#A3A3A3]' : 'text-[#636363] dark:text-[#A3A3A3]'}`}>{card.label}</p>
                {active && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2 py-0.5 text-[10px] font-medium text-[#54C99A]">
                    <Check className="w-2.5 h-2.5" />
                    Active
                  </span>
                )}
              </div>
              <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">{formatCents(card.value, currency)}</p>
              <p className={`mt-2 text-xs flex items-center gap-1 tabular-nums ${deltaColor}`}>
                <DeltaIcon className="w-3 h-3" />
                {card.delta > 0 ? '+' : ''}
                {card.delta}% vs previous
              </p>
            </motion.button>
          );
        })}
      </div>

      {/* Main Comparison Chart + Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {(() => {
          const seriesData = convertedOverview?.monthly_series || [];
          const currentKey =
            activeMetric === 'expenses'
              ? 'expenses'
              : activeMetric === 'profit'
                ? 'profit'
                : activeMetric === 'cashflow'
                  ? 'cashflow'
                  : activeMetric === 'assets'
                    ? 'assets'
                    : 'revenue';
          const prevKey =
            activeMetric === 'expenses'
              ? 'previous_expenses'
              : activeMetric === 'profit'
                ? 'previous_profit'
                : activeMetric === 'cashflow'
                  ? 'previous_cashflow'
                  : activeMetric === 'assets'
                    ? null
                    : 'previous_revenue';
          const hasMainData = seriesData.some((pt) => {
            const cur = Number((pt as Record<string, unknown>)[currentKey] ?? 0);
            const prev = prevKey ? Number((pt as Record<string, unknown>)[prevKey] ?? 0) : 0;
            return cur !== 0 || prev !== 0;
          });

          return (
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.34, delay: 0.08, ease: AURELIS_EASE }}
          className="lg:col-span-8 min-w-0 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em] capitalize">{activeMetric} Over Time</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                Last {days} days · {loading ? 'Refreshing...' : 'Authoritative ledger series'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#636363] dark:text-[#A3A3A3]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#186F50] dark:bg-[#54C99A] inline-block" />
                This period
              </span>
              {comparePrev && prevKey && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t border-dashed border-[#858585] inline-block" />
                  Previous period
                </span>
              )}
            </div>
          </div>

          <div className="h-[300px] w-full">
            {!hasMainData ? (
              <div className="h-full rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
                <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                  No {activeMetric} activity recorded yet
                </p>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-sm">
                  Add accounts and post ledger entries to generate live time-series trends for your workspace.
                </p>
              </div>
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={seriesData} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="aurelisAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isDark ? '#54C99A' : '#186F50'} stopOpacity={0.24} />
                    <stop offset="95%" stopColor={isDark ? '#54C99A' : '#186F50'} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)'}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                  tickFormatter={(v) =>
                    new Intl.NumberFormat(locale, {
                      style: 'currency',
                      currency,
                      notation: 'compact',
                      maximumFractionDigits: 1,
                    }).format(Number(v || 0))
                  }
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #303030',
                    backgroundColor: '#171717',
                    color: '#F5F5F5',
                    fontSize: '12px',
                  }}
                  formatter={(v) =>
                    new Intl.NumberFormat(locale, {
                      style: 'currency',
                      currency,
                      maximumFractionDigits: 0,
                    }).format(Number(v || 0))
                  }
                />
                {comparePrev && prevKey && (
                  <Area
                    type="monotone"
                    dataKey={prevKey}
                    name="Previous period"
                    stroke={isDark ? '#929292' : '#858585'}
                    strokeDasharray="4 4"
                    fill="none"
                    strokeWidth={1.75}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey={currentKey}
                  name="Current period"
                  stroke={isDark ? '#54C99A' : '#186F50'}
                  fill="url(#aurelisAreaGrad)"
                  strokeWidth={2.5}
                />
              </AreaChart>
            </ResponsiveContainer>
            )}
          </div>
        </motion.div>
          );
        })()}

        {/* Expense & Cashflow Breakdown */}
        <MotionCard index={3} className="lg:col-span-4 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-[-0.015em]">Operating Expense Mix</h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
              Category distribution over {days} days
            </p>
            {(convertedOverview?.expense_by_category || []).length === 0 ? (
              <div className="mt-5 py-6 px-4 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] text-center">
                <p className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">No expenses recorded yet</p>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Expense categories appear here once disbursements or withdrawals are posted.
                </p>
              </div>
            ) : (
            <div className="mt-5 space-y-3.5">
              {(convertedOverview?.expense_by_category || []).map((cat) => {
                const totalExp = convertedOverview?.kpis.total_expenses_cents || 1;
                const pct = Math.min(100, Math.round((cat.amount_cents / totalExp) * 100));
                return (
                  <div key={cat.category} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{cat.category}</span>
                      <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                        {formatCentsExact(cat.amount_cents, currency)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#E9E9E5] dark:bg-[#222222] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#171717] dark:bg-[#F5F5F5] transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-[#E6E6E3] dark:border-[#303030]">
            <h3 className="text-xs font-semibold mb-3">Cash Inflow vs Outflow</h3>
            {(() => {
              const cashSlice = (convertedOverview?.monthly_series || []).slice(-5);
              const hasCash = cashSlice.some((m) => m.cash_in > 0 || m.cash_out > 0);
              if (!hasCash) {
                return (
                  <div className="h-32 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-center px-4">
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No cash inflows or outflows yet.</p>
                  </div>
                );
              }
              return (
            <div className="h-32 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashSlice}>
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: isDark ? '#A3A3A3' : '#636363' }}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #303030',
                      backgroundColor: '#171717',
                      color: '#F5F5F5',
                      fontSize: '11px',
                    }}
                    formatter={(v) =>
                      new Intl.NumberFormat(locale, {
                        style: 'currency',
                        currency,
                        maximumFractionDigits: 0,
                      }).format(Number(v || 0))
                    }
                  />
                  <Bar dataKey="cash_in" name="Inflow" fill={isDark ? '#54C99A' : '#186F50'} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="cash_out" name="Outflow" fill={isDark ? '#F07878' : '#B83232'} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
              );
            })()}
          </div>
        </MotionCard>
      </div>

      {/* Interactive Monthly Cash Flow Drill-Down & Comparison */}
      <CashflowDrilldownPanel currency={currency} locale={locale} />

      {/* 12-Month Predictive Cash Flow Forecasting Chart */}
      <CashflowForecastChart overview={convertedOverview} currency={currency} locale={locale} />

      {/* Customizable Liquidity & Portfolio Drawdown Alert Thresholds */}
      <RiskAlertsPanel defaultTab="liquidity" />

      {/* AR & AP Aging Report with Drill-Down by Terms */}
      <AgingReportPanel currency={currency} locale={locale} />

      {/* Recurring Vendor Expenditure Breakdown */}
      <RecurringVendorSpendChart currency={currency} locale={locale} />

      {/* Bank Statement CSV Import, Auto-Match & Reconciliation */}
      <BankReconciliationPanel currency={currency} locale={locale} />

      {/* Gemini Monthly Cash Flow Anomaly Executive Summary & Bullet Insights */}
      <CashflowAnomalyAssistant />

      {/* Platform Site Analytics & Page Load Speed Telemetry */}
      <MotionCard index={4} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center">
              <Activity className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Platform Engagement &amp; Web Vitals</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                First-party consented page views, CTA engagement, and browser load latency stored in SQLite
              </p>
            </div>
          </div>
          <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">
            Avg Load: {telemetry?.avg_load_ms ?? 0} ms · P95: {telemetry?.p95_load_ms ?? 0} ms
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <MotionCard
            index={0}
            hoverLift
            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5"
          >
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Tracked Page Views</p>
            <p className="text-xl font-semibold font-mono-num mt-1">{telemetry?.total_page_views ?? 0}</p>
          </MotionCard>
          <MotionCard
            index={1}
            hoverLift
            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5"
          >
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">CTA Conversions</p>
            <p className="text-xl font-semibold font-mono-num mt-1">{telemetry?.total_cta_clicks ?? 0}</p>
          </MotionCard>
          <MotionCard
            index={2}
            hoverLift
            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5"
          >
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Unique Sessions</p>
            <p className="text-xl font-semibold font-mono-num mt-1">{telemetry?.unique_sessions ?? 0}</p>
          </MotionCard>
          <MotionCard
            index={3}
            hoverLift
            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5"
          >
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Avg Load Time</p>
            <p className="text-xl font-semibold font-mono-num mt-1 text-[#186F50] dark:text-[#54C99A]">
              {telemetry?.avg_load_ms ?? 0} ms
            </p>
          </MotionCard>
        </div>

        {(telemetry?.top_routes?.length ?? 0) > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 text-xs">
            <div className="min-w-0 rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-2">
              <h3 className="font-semibold">Top Visited Routes</h3>
              <ul className="space-y-1.5">
                {telemetry!.top_routes.map((r) => (
                  <li key={r.route} className="flex items-center justify-between gap-2 min-w-0">
                    <span className="font-mono-num truncate">{r.route}</span>
                    <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3] shrink-0">{r.views} views</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="min-w-0 rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-2">
              <h3 className="font-semibold">Recent Telemetry Stream</h3>
              <ul className="space-y-1.5">
                {telemetry!.recent_events.slice(0, 5).map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between gap-2 min-w-0">
                    <span className="truncate min-w-0">
                      <span className="font-semibold">{ev.event_type}</span> · {ev.route}
                    </span>
                    <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3] truncate max-w-[48%] text-right">
                      {ev.duration_ms ? `${ev.duration_ms}ms` : ev.label || 'logged'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </MotionCard>
    </div>
  );
}
