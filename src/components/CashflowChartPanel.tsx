import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Tag,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { AppSelect } from './AppSelect';
import { apiClient } from '../api/client';
import { wsService } from '../api/websocket';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { convertCashflowBucketsForDisplay, convertCentsValue } from '../utils/currencyConversion';
import { formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import {
  CASHFLOW_GRANULARITY_OPTIONS,
  CASHFLOW_TIMEFRAME_OPTIONS,
  formatCashflowRangeLabel,
  getDefaultGranularity,
  timeframeFromDays,
  type CashflowBucketPoint,
  type CashflowChartSummary,
  type CashflowGranularity,
  type CashflowTimeframe,
} from '../utils/cashflowChart';

type ChartViewMode = 'bars' | 'area' | 'net';

interface CashflowApiResponse {
  timeframe: CashflowTimeframe;
  granularity: CashflowGranularity;
  start_date: string;
  end_date: string;
  incoming_cash_cents: number;
  outgoing_cash_cents: number;
  net_cashflow_cents: number;
  buckets: CashflowBucketPoint[];
  summary: CashflowChartSummary;
  available_categories?: {
    income: string[];
    expense: string[];
  };
  filters?: {
    income_category: string | null;
    expense_category: string | null;
  };
}

interface CashflowChartPanelProps {
  currency: string;
  scope: string;
  defaultRangeDays?: number;
  defaultGranularity?: CashflowGranularity;
  span?: number;
  isDark?: boolean;
  onNavigateAnalytics?: () => void;
  onNavigateTransactions?: () => void;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDaysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

function spanDaysBetween(startIso: string, endIso: string): number {
  const s = Date.parse(`${startIso}T00:00:00Z`);
  const e = Date.parse(`${endIso}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 30;
  return Math.max(1, Math.round(Math.abs(e - s) / 86_400_000) + 1);
}

function formatCompactAxis(value: number, locale: string, currency: string): string {
  if (!Number.isFinite(value) || value === 0) {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(0);
  }
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function CashflowTooltip({
  active,
  payload,
  currency,
  mode,
}: {
  active?: boolean;
  payload?: Array<{ payload: CashflowBucketPoint }>;
  currency: string;
  mode: ChartViewMode;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const netPositive = pt.net_cents >= 0;
  const marginPct =
    pt.inflow_cents > 0 ? Math.round((pt.net_cents / pt.inflow_cents) * 1000) / 10 : null;

  return (
    <div
      data-testid="cashflow-chart-tooltip"
      className="min-w-[210px] rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)]"
    >
      <div className="flex items-center justify-between gap-4 pb-2 border-b border-white/10">
        <span className="font-semibold text-white">{pt.label}</span>
        <span className="text-[10px] font-mono-num text-[#A3A3A3]">
          {pt.tx_count} {pt.tx_count === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      <div className="mt-2 space-y-1.5 font-mono-num">
        <div className="flex items-center justify-between gap-5">
          <span className="inline-flex items-center gap-1.5 text-[#D4D4D4] font-sans">
            <span className="h-2 w-2 rounded-full bg-[#54C99A]" aria-hidden="true" />
            Income
          </span>
          <span className="font-semibold text-[#54C99A]">
            {pt.inflow_cents > 0 ? '+' : ''}
            {formatCentsExact(pt.inflow_cents, currency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-5">
          <span className="inline-flex items-center gap-1.5 text-[#D4D4D4] font-sans">
            <span className="h-2 w-2 rounded-full bg-[#F07878]" aria-hidden="true" />
            Expenses
          </span>
          <span className="font-semibold text-[#F07878]">
            {pt.outflow_cents > 0 ? '-' : ''}
            {formatCentsExact(pt.outflow_cents, currency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-5 pt-1.5 border-t border-white/10">
          <span className="inline-flex items-center gap-1.5 text-[#D4D4D4] font-sans">
            <span className="h-2 w-2 rounded-full bg-[#B69B70]" aria-hidden="true" />
            Net Flow
          </span>
          <span className={`font-semibold ${netPositive ? 'text-white' : 'text-[#F07878]'}`}>
            {pt.net_cents > 0 ? '+' : ''}
            {formatCentsExact(pt.net_cents, currency)}
          </span>
        </div>

        {mode === 'net' && (
          <div className="flex items-center justify-between gap-5 text-[11px]">
            <span className="text-[#A3A3A3] font-sans">Cumulative</span>
            <span className="text-[#E5E5E5]">
              {pt.cumulative_net_cents >= 0 ? '+' : ''}
              {formatCentsExact(pt.cumulative_net_cents, currency)}
            </span>
          </div>
        )}

        {marginPct !== null && (
          <p className="text-[10px] text-[#A3A3A3] font-sans pt-0.5">
            Net margin: {marginPct > 0 ? '+' : ''}
            {marginPct.toFixed(1)}%
          </p>
        )}
      </div>
    </div>
  );
}

function DeltaBadge({
  deltaPct,
  invertPolarity = false,
}: {
  deltaPct: number;
  invertPolarity?: boolean;
}) {
  if (!Number.isFinite(deltaPct) || deltaPct === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
        0.0% vs prior
      </span>
    );
  }
  const isUp = deltaPct > 0;
  const isGood = invertPolarity ? !isUp : isUp;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-semibold font-mono-num ${
        isGood
          ? 'text-[#186F50] dark:text-[#54C99A]'
          : 'text-[#B83232] dark:text-[#F07878]'
      }`}
    >
      {isUp ? (
        <TrendingUp className="w-3 h-3" aria-hidden="true" />
      ) : (
        <TrendingDown className="w-3 h-3" aria-hidden="true" />
      )}
      <span>
        {isUp ? '+' : ''}
        {deltaPct.toFixed(1)}%
      </span>
      <span className="font-normal text-[#636363] dark:text-[#A3A3A3] ml-0.5">vs prior</span>
    </span>
  );
}

export function CashflowChartPanel({
  currency,
  scope,
  defaultRangeDays = 30,
  defaultGranularity,
  span = 12,
  isDark: isDarkProp,
  onNavigateAnalytics,
  onNavigateTransactions,
}: CashflowChartPanelProps) {
  const { currency: globalCurrency, rateFromBase } = useCurrency();
  const displayCurrency = globalCurrency || currency;
  const { resolvedTheme } = useTheme();
  const isDark = isDarkProp ?? resolvedTheme === 'dark';
  const locale = useMemo(() => resolveCurrencyLocale(displayCurrency), [displayCurrency]);

  const [timeframe, setTimeframe] = useState<CashflowTimeframe>(() =>
    timeframeFromDays(defaultRangeDays)
  );
  const [granularity, setGranularity] = useState<CashflowGranularity>(() =>
    defaultGranularity ?? getDefaultGranularity(timeframeFromDays(defaultRangeDays))
  );
  const [customGranularityTouched, setCustomGranularityTouched] = useState(
    Boolean(defaultGranularity)
  );

  const [draftStart, setDraftStart] = useState<string>(() => getDaysAgoIso(45));
  const [draftEnd, setDraftEnd] = useState<string>(() => getTodayIso());
  const [appliedStart, setAppliedStart] = useState<string>(() => getDaysAgoIso(45));
  const [appliedEnd, setAppliedEnd] = useState<string>(() => getTodayIso());

  const [viewMode, setViewMode] = useState<ChartViewMode>('bars');
  const [showIncome, setShowIncome] = useState(true);
  const [showExpenses, setShowExpenses] = useState(true);
  const [showNetLine, setShowNetLine] = useState(true);
  const [incomeCategory, setIncomeCategory] = useState<string>('');
  const [expenseCategory, setExpenseCategory] = useState<string>('');

  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [data, setData] = useState<CashflowApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeSpanDays = useMemo(() => {
    if (timeframe === 'custom') return spanDaysBetween(appliedStart, appliedEnd);
    if (timeframe === '7d') return 7;
    if (timeframe === '30d') return 30;
    if (timeframe === '90d') return 90;
    if (timeframe === '6m') return 183;
    if (timeframe === '2y') return 730;
    return 365;
  }, [timeframe, appliedStart, appliedEnd]);

  const dailyDisabled = activeSpanDays > 120;

  const loadCashflow = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        timeframe,
        granularity: dailyDisabled && granularity === 'daily' ? 'weekly' : granularity,
        scope,
      });
      if (timeframe === 'custom') {
        qs.set('start', appliedStart);
        qs.set('end', appliedEnd);
      }
      if (incomeCategory) {
        qs.set('income_category', incomeCategory);
      }
      if (expenseCategory) {
        qs.set('expense_category', expenseCategory);
      }
      const res = await apiClient.get<CashflowApiResponse>(`/analytics/cashflow?${qs.toString()}`);
      setData(res);
      setSelectedBucketKey((prev) =>
        prev && res.buckets?.some((b) => b.key === prev) ? prev : null
      );
    } catch {
      setErrorMsg('Unable to load cash flow series right now.');
    } finally {
      setLoading(false);
    }
  }, [timeframe, granularity, dailyDisabled, scope, appliedStart, appliedEnd, incomeCategory, expenseCategory]);

  useEffect(() => {
    void loadCashflow();
  }, [loadCashflow]);

  useEffect(() => {
    const u1 = wsService.subscribe('transaction.created', loadCashflow);
    const u2 = wsService.subscribe('transaction.updated', loadCashflow);
    const u3 = wsService.subscribe('account.balance_updated', loadCashflow);
    const onLedgerUpdate = () => void loadCashflow();
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => {
      u1();
      u2();
      u3();
      window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
    };
  }, [loadCashflow]);

  const handleSelectTimeframe = (next: CashflowTimeframe) => {
    setTimeframe(next);
    setSelectedBucketKey(null);
    if (!customGranularityTouched) {
      const spanEstimate = next === 'custom' ? spanDaysBetween(appliedStart, appliedEnd) : undefined;
      setGranularity(getDefaultGranularity(next, spanEstimate));
    } else if (next === '1y' || next === '6m' || next === '2y') {
      if (granularity === 'daily') setGranularity(next === '2y' ? 'quarterly' : 'monthly');
    } else if (next === '7d' && (granularity === 'monthly' || granularity === 'quarterly')) {
      setGranularity('daily');
    }
  };

  const handleSelectGranularity = (next: CashflowGranularity) => {
    if (next === 'daily' && dailyDisabled) return;
    setCustomGranularityTouched(true);
    setGranularity(next);
    setSelectedBucketKey(null);
    // Smart horizon upgrade so Monthly and Quarterly views immediately show multiple periods
    if (next === 'quarterly' && (timeframe === '7d' || timeframe === '30d' || timeframe === '90d')) {
      setTimeframe('1y');
    } else if (next === 'monthly' && (timeframe === '7d' || timeframe === '30d')) {
      setTimeframe('6m');
    }
  };

  const handleApplyCustomDates = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftStart || !draftEnd) return;
    const [s, en] = draftStart <= draftEnd ? [draftStart, draftEnd] : [draftEnd, draftStart];
    setDraftStart(s);
    setDraftEnd(en);
    setAppliedStart(s);
    setAppliedEnd(en);
    setSelectedBucketKey(null);
    const days = spanDaysBetween(s, en);
    if (days > 120 && granularity === 'daily') {
      setGranularity('weekly');
    } else if (!customGranularityTouched) {
      setGranularity(getDefaultGranularity('custom', days));
    }
  };

  const buckets = useMemo(
    () => convertCashflowBucketsForDisplay(data?.buckets ?? [], rateFromBase),
    [data?.buckets, rateFromBase]
  );
  const summary = useMemo(() => {
    const raw = data?.summary;
    if (!raw) return undefined;
    if (rateFromBase === 1) return raw;
    return {
      ...raw,
      total_inflow_cents: convertCentsValue(raw.total_inflow_cents, rateFromBase),
      total_outflow_cents: convertCentsValue(raw.total_outflow_cents, rateFromBase),
      net_cents: convertCentsValue(raw.net_cents, rateFromBase),
      best_bucket: raw.best_bucket
        ? { ...raw.best_bucket, net_cents: convertCentsValue(raw.best_bucket.net_cents, rateFromBase) }
        : null,
      worst_bucket: raw.worst_bucket
        ? { ...raw.worst_bucket, net_cents: convertCentsValue(raw.worst_bucket.net_cents, rateFromBase) }
        : null,
    };
  }, [data?.summary, rateFromBase]);
  const selectedBucket = useMemo(
    () => (selectedBucketKey ? buckets.find((b) => b.key === selectedBucketKey) ?? null : null),
    [buckets, selectedBucketKey]
  );

  const availableIncomeTags = data?.available_categories?.income ?? [];
  const availableExpenseTags = data?.available_categories?.expense ?? [];
  const hasCategoryFilter = Boolean(incomeCategory || expenseCategory);

  const clearCategoryFilters = () => {
    setIncomeCategory('');
    setExpenseCategory('');
    setSelectedBucketKey(null);
  };

  const hasActivity = summary?.has_activity ?? false;
  const rangeLabel = data
    ? formatCashflowRangeLabel(data.start_date, data.end_date)
    : CASHFLOW_TIMEFRAME_OPTIONS.find((t) => t.id === timeframe)?.description ?? 'Cash flow';

  const incomeColor = isDark ? '#54C99A' : '#186F50';
  const expenseColor = isDark ? '#F07878' : '#B83232';
  const netColor = isDark ? '#B69B70' : '#8E744B';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const zeroStroke = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(23,23,23,0.18)';
  const barSize = buckets.length > 20 ? 8 : buckets.length > 12 ? 14 : 22;

  const ensureAtLeastOneSeries = (
    key: 'income' | 'expenses' | 'net',
    current: boolean,
    setter: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    const activeCount = (showIncome ? 1 : 0) + (showExpenses ? 1 : 0) + (showNetLine ? 1 : 0);
    if (current && activeCount <= 1) return;
    setter(!current);
    // Keep chart readable if user hides all non-net series while on bar/area mode
    if (key !== 'net' && current && activeCount === 2 && showNetLine && viewMode === 'bars') {
      // Net line remains visible automatically
    }
  };

  return (
    <section
      data-testid="cashflow-chart-panel"
      className="h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
                Income vs Expenses Cash Flow
              </h2>
              <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                · {loading ? 'Updating…' : `${summary?.tx_count ?? 0} entries`}
              </span>
            </div>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
              {rangeLabel}
              {data ? ` · ${data.granularity.charAt(0).toUpperCase() + data.granularity.slice(1)} intervals` : ''}
              {incomeCategory ? ` · Income: ${incomeCategory}` : ''}
              {expenseCategory ? ` · Expenses: ${expenseCategory}` : ''}
            </p>
          </div>

          {onNavigateAnalytics && (
            <button
              type="button"
              onClick={onNavigateAnalytics}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 px-1 shrink-0"
            >
              <span>Deep dive</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Timeframe Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Cash flow timeframe"
            className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5 max-w-full"
          >
            {CASHFLOW_TIMEFRAME_OPTIONS.map((opt) => {
              const selected = timeframe === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleSelectTimeframe(opt.id)}
                  className={`px-3 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Custom Date Range Picker Row */}
      {timeframe === 'custom' && (
        <form
          onSubmit={handleApplyCustomDates}
          data-testid="cashflow-custom-range-form"
          className="flex flex-wrap items-end gap-3 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] pb-2">
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Custom window</span>
          </div>
          <label className="flex flex-col gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            <span>Start date</span>
            <input
              type="date"
              aria-label="Cash flow start date"
              value={draftStart}
              max={getTodayIso()}
              onChange={(e) => setDraftStart(e.target.value)}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs text-[#171717] dark:text-[#F5F5F5] font-mono-num focus:outline-none focus:ring-2 focus:ring-[#171717]/20 dark:focus:ring-white/20"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            <span>End date</span>
            <input
              type="date"
              aria-label="Cash flow end date"
              value={draftEnd}
              max={getTodayIso()}
              onChange={(e) => setDraftEnd(e.target.value)}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs text-[#171717] dark:text-[#F5F5F5] font-mono-num focus:outline-none focus:ring-2 focus:ring-[#171717]/20 dark:focus:ring-white/20"
            />
          </label>
          <button
            type="submit"
            disabled={!draftStart || !draftEnd}
            className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            Apply Range
          </button>
        </form>
      )}

      {/* Category Tag Filter Dropdowns */}
      {(availableIncomeTags.length > 0 || availableExpenseTags.length > 0 || hasCategoryFilter) && (
        <div
          data-testid="cashflow-category-filters"
          className="flex flex-wrap items-center gap-2.5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] mr-0.5">
            <Tag className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filter by tag</span>
          </span>

          <label className="relative inline-flex items-center">
            <span className="sr-only">Filter income by category tag</span>
            <span
              className="pointer-events-none absolute left-2.5 z-10 h-2 w-2 rounded-full bg-[#186F50] dark:bg-[#54C99A]"
              aria-hidden="true"
            />
            <AppSelect
              data-testid="cashflow-income-category-filter"
              aria-label="Filter income by category tag"
              value={incomeCategory}
              onChange={(e) => {
                setIncomeCategory(e.target.value);
                setSelectedBucketKey(null);
              }}
              className={`rounded-xl border pl-6 pr-3 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                incomeCategory
                  ? 'border-[#186F50]/45 bg-[#186F50]/10 dark:border-[#54C99A]/45 dark:bg-[#54C99A]/12 text-[#186F50] dark:text-[#54C99A]'
                  : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717]/25 dark:hover:border-white/25'
              }`}
            >
              <option value="">All income tags</option>
              {availableIncomeTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </AppSelect>
          </label>

          <label className="relative inline-flex items-center">
            <span className="sr-only">Filter expenses by category tag</span>
            <span
              className="pointer-events-none absolute left-2.5 z-10 h-2 w-2 rounded-full bg-[#B83232] dark:bg-[#F07878]"
              aria-hidden="true"
            />
            <AppSelect
              data-testid="cashflow-expense-category-filter"
              aria-label="Filter expenses by category tag"
              value={expenseCategory}
              onChange={(e) => {
                setExpenseCategory(e.target.value);
                setSelectedBucketKey(null);
              }}
              className={`rounded-xl border pl-6 pr-3 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                expenseCategory
                  ? 'border-[#B83232]/45 bg-[#B83232]/10 dark:border-[#F07878]/45 dark:bg-[#F07878]/12 text-[#B83232] dark:text-[#F07878]'
                  : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717]/25 dark:hover:border-white/25'
              }`}
            >
              <option value="">All expense tags</option>
              {availableExpenseTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </AppSelect>
          </label>

          {hasCategoryFilter && (
            <button
              type="button"
              data-testid="cashflow-clear-category-filters"
              onClick={clearCategoryFilters}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              <span>Clear tags</span>
            </button>
          )}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-0 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="sm:pr-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            <span className="h-2 w-2 rounded-full bg-[#186F50] dark:bg-[#54C99A]" aria-hidden="true" />
            <span>Total Income</span>
          </div>
          <p
            data-testid="cashflow-total-income"
            className="text-xl sm:text-2xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {formatCentsExact(summary?.total_inflow_cents ?? 0, displayCurrency)}
          </p>
          <DeltaBadge deltaPct={summary?.inflow_delta_pct ?? 0} />
        </div>

        <div className="sm:px-5 sm:border-l sm:border-[#E6E6E3] dark:sm:border-[#303030] space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            <span className="h-2 w-2 rounded-full bg-[#B83232] dark:bg-[#F07878]" aria-hidden="true" />
            <span>Total Expenses</span>
          </div>
          <p
            data-testid="cashflow-total-expenses"
            className="text-xl sm:text-2xl font-semibold font-mono-num tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {formatCentsExact(summary?.total_outflow_cents ?? 0, displayCurrency)}
          </p>
          <DeltaBadge deltaPct={summary?.outflow_delta_pct ?? 0} invertPolarity />
        </div>

        <div className="sm:pl-5 sm:border-l sm:border-[#E6E6E3] dark:sm:border-[#303030] space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
              <span className="h-2 w-2 rounded-full bg-[#A58A60] dark:bg-[#B69B70]" aria-hidden="true" />
              <span>Net Cash Flow</span>
            </div>
            {(summary?.total_inflow_cents ?? 0) > 0 && (
              <span className="text-[11px] font-mono-num font-medium text-[#8E744B] dark:text-[#B69B70]">
                {summary!.savings_rate_pct.toFixed(1)}% retained
              </span>
            )}
          </div>
          <p
            data-testid="cashflow-net-total"
            className={`text-xl sm:text-2xl font-semibold font-mono-num tracking-tight ${
              (summary?.net_cents ?? 0) < 0
                ? 'text-[#B83232] dark:text-[#F07878]'
                : 'text-[#186F50] dark:text-[#54C99A]'
            }`}
          >
            {(summary?.net_cents ?? 0) > 0 ? '+' : ''}
            {formatCentsExact(summary?.net_cents ?? 0, displayCurrency)}
          </p>
          <DeltaBadge deltaPct={summary?.net_delta_pct ?? 0} />
        </div>
      </div>

      {/* Controls Toolbar: View Mode, Granularity & Interactive Series Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Interactive Legend Toggles */}
          {viewMode !== 'net' ? (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Toggle chart series">
              <button
                type="button"
                aria-pressed={showIncome}
                onClick={() => ensureAtLeastOneSeries('income', showIncome, setShowIncome)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-opacity ${
                  showIncome
                    ? 'border-[#186F50]/35 bg-[#186F50]/10 dark:border-[#54C99A]/35 dark:bg-[#54C99A]/12 text-[#186F50] dark:text-[#54C99A]'
                    : 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] opacity-55'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-[#186F50] dark:bg-[#54C99A]" aria-hidden="true" />
                <span>Income</span>
              </button>
              <button
                type="button"
                aria-pressed={showExpenses}
                onClick={() => ensureAtLeastOneSeries('expenses', showExpenses, setShowExpenses)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-opacity ${
                  showExpenses
                    ? 'border-[#B83232]/35 bg-[#B83232]/10 dark:border-[#F07878]/35 dark:bg-[#F07878]/12 text-[#B83232] dark:text-[#F07878]'
                    : 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] opacity-55'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-[#B83232] dark:bg-[#F07878]" aria-hidden="true" />
                <span>Expenses</span>
              </button>
              <button
                type="button"
                aria-pressed={showNetLine}
                onClick={() => ensureAtLeastOneSeries('net', showNetLine, setShowNetLine)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-opacity ${
                  showNetLine
                    ? 'border-[#8E744B]/40 bg-[#8E744B]/10 dark:border-[#B69B70]/40 dark:bg-[#B69B70]/12 text-[#8E744B] dark:text-[#B69B70]'
                    : 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] opacity-55'
                }`}
              >
                <span className="h-0.5 w-3 rounded-full bg-[#8E744B] dark:bg-[#B69B70]" aria-hidden="true" />
                <span>Net Line</span>
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-3 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#186F50] dark:bg-[#54C99A]" aria-hidden="true" />
                Period Net Flow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded-full bg-[#A58A60] dark:bg-[#B69B70]" aria-hidden="true" />
                Cumulative Net
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Granularity */}
          <div
            role="group"
            aria-label="Bucket granularity"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            {CASHFLOW_GRANULARITY_OPTIONS.map((g) => {
              const disabled = g.id === 'daily' && dailyDisabled;
              const selected = (data?.granularity ?? granularity) === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  data-testid={`cashflow-granularity-${g.id}`}
                  disabled={disabled}
                  aria-pressed={selected}
                  title={disabled ? 'Daily view is available for ranges up to 120 days' : `Group cash flow by ${g.label.toLowerCase()} periods`}
                  onClick={() => handleSelectGranularity(g.id)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
                      : disabled
                        ? 'text-[#A3A3A3] dark:text-[#555555] cursor-not-allowed'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>

          {/* View Mode */}
          <div
            role="group"
            aria-label="Chart visualization mode"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'bars'}
              onClick={() => setViewMode('bars')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors ${
                viewMode === 'bars'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <BarChart3 className="w-3 h-3" aria-hidden="true" />
              <span>Bars</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'area'}
              onClick={() => setViewMode('area')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors ${
                viewMode === 'area'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <Activity className="w-3 h-3" aria-hidden="true" />
              <span>Area</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'net'}
              onClick={() => setViewMode('net')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors ${
                viewMode === 'net'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <TrendingUp className="w-3 h-3" aria-hidden="true" />
              <span>Net</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Chart Surface */}
      <div className={`${span <= 6 ? 'h-[250px]' : 'h-[300px]'} w-full min-w-0`}>
        {errorMsg ? (
          <div className="h-full rounded-xl border border-dashed border-[#B83232]/40 dark:border-[#F07878]/40 flex flex-col items-center justify-center text-center px-6">
            <p className="text-sm font-medium text-[#B83232] dark:text-[#F07878]">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void loadCashflow()}
              className="mt-3 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium hover:opacity-90"
            >
              Retry
            </button>
          </div>
        ) : !loading && !hasActivity ? (
          <div
            data-testid="cashflow-chart-empty"
            className="h-full rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6"
          >
            <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
              {hasCategoryFilter
                ? 'No entries match the selected category tags'
                : 'No income or expense entries in this timeframe'}
            </p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-sm">
              {hasCategoryFilter
                ? 'Clear the income or expense tag filter, or widen the timeframe to inspect more ledger activity.'
                : 'Try widening the timeframe to 90D or 1Y, or record a new income or expense transaction in your ledger.'}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {hasCategoryFilter && (
                <button
                  type="button"
                  onClick={clearCategoryFilters}
                  className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium hover:opacity-90"
                >
                  Clear category filters
                </button>
              )}
              {timeframe !== '1y' && (
                <button
                  type="button"
                  onClick={() => handleSelectTimeframe('1y')}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-1.5 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  View Last 12 Months
                </button>
              )}
              {onNavigateTransactions && !hasCategoryFilter && (
                <button
                  type="button"
                  onClick={onNavigateTransactions}
                  className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium hover:opacity-90"
                >
                  Record Entry
                </button>
              )}
            </div>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={buckets}
              margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
              onClick={(state) => {
                const payload = (state as { activePayload?: Array<{ payload: CashflowBucketPoint }> } | null)
                  ?.activePayload;
                const key = payload?.[0]?.payload?.key;
                if (key) {
                  setSelectedBucketKey((prev) => (prev === key ? null : key));
                }
              }}
            >
              <defs>
                <linearGradient id="auvrentaCfIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={incomeColor} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={incomeColor} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="auvrentaCfExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={expenseColor} stopOpacity={0.26} />
                  <stop offset="95%" stopColor={expenseColor} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="auvrentaCfNetGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={netColor} stopOpacity={0.26} />
                  <stop offset="95%" stopColor={netColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
              <XAxis
                dataKey="short_label"
                axisLine={false}
                tickLine={false}
                minTickGap={16}
                tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={58}
                domain={[
                  (dataMin: number) => (dataMin < 0 ? Math.floor(dataMin * 1.12) : 0),
                  (dataMax: number) => (dataMax > 0 ? Math.ceil(dataMax * 1.1) : 100),
                ]}
                tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                tickFormatter={(v) => formatCompactAxis(Number(v || 0), locale, displayCurrency)}
              />
              <ReferenceLine y={0} stroke={zeroStroke} strokeWidth={1} />
              <Tooltip
                cursor={{
                  fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)',
                  stroke: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(23,23,23,0.12)',
                  strokeWidth: 1,
                }}
                content={<CashflowTooltip currency={displayCurrency} mode={viewMode} />}
              />

              {viewMode === 'bars' && (
                <>
                  {showIncome && (
                    <Bar
                      dataKey="inflow"
                      name="Income"
                      fill={incomeColor}
                      radius={[5, 5, 0, 0]}
                      barSize={barSize}
                      isAnimationActive={false}
                    />
                  )}
                  {showExpenses && (
                    <Bar
                      dataKey="outflow"
                      name="Expenses"
                      fill={expenseColor}
                      radius={[5, 5, 0, 0]}
                      barSize={barSize}
                      isAnimationActive={false}
                    />
                  )}
                  {showNetLine && (
                    <Line
                      type="monotone"
                      dataKey="net"
                      name="Net Flow"
                      stroke={netColor}
                      strokeWidth={2.25}
                      dot={(dotProps) => {
                        const { cx, cy, index, payload } = dotProps as {
                          cx?: number;
                          cy?: number;
                          index?: number;
                          payload?: CashflowBucketPoint;
                        };
                        if (typeof cx !== 'number' || typeof cy !== 'number' || !payload || payload.tx_count === 0) {
                          return <circle key={`empty-${index}`} cx={0} cy={0} r={0} fill="none" />;
                        }
                        return (
                          <circle
                            key={`dot-${payload.key}`}
                            cx={cx}
                            cy={cy}
                            r={3}
                            fill={netColor}
                            stroke={isDark ? '#191919' : '#FFFFFF'}
                            strokeWidth={1.25}
                          />
                        );
                      }}
                      activeDot={{ r: 5, fill: netColor, stroke: isDark ? '#191919' : '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  )}
                </>
              )}

              {viewMode === 'area' && (
                <>
                  {showIncome && (
                    <Area
                      type="monotone"
                      dataKey="inflow"
                      name="Income"
                      stroke={incomeColor}
                      strokeWidth={2.25}
                      fill="url(#auvrentaCfIncomeGrad)"
                      activeDot={{ r: 4.5, fill: incomeColor, stroke: isDark ? '#191919' : '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  )}
                  {showExpenses && (
                    <Area
                      type="monotone"
                      dataKey="outflow"
                      name="Expenses"
                      stroke={expenseColor}
                      strokeWidth={2.25}
                      fill="url(#auvrentaCfExpenseGrad)"
                      activeDot={{ r: 4.5, fill: expenseColor, stroke: isDark ? '#191919' : '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  )}
                  {showNetLine && (
                    <Line
                      type="monotone"
                      dataKey="net"
                      name="Net Flow"
                      stroke={netColor}
                      strokeWidth={2}
                      strokeDasharray="4 3"
                      dot={false}
                      activeDot={{ r: 4, fill: netColor }}
                      isAnimationActive={false}
                    />
                  )}
                </>
              )}

              {viewMode === 'net' && (
                <>
                  <Bar
                    dataKey="net"
                    name="Period Net Flow"
                    fill={incomeColor}
                    fillOpacity={0.68}
                    radius={[4, 4, 4, 4]}
                    barSize={barSize}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="cumulative_net"
                    name="Cumulative Net"
                    stroke={netColor}
                    strokeWidth={2.4}
                    fill="url(#auvrentaCfNetGrad)"
                    activeDot={{ r: 5, fill: netColor, stroke: isDark ? '#191919' : '#FFFFFF', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                </>
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Pinned Selected Bucket Detail Strip or Peak/Trough Summary Footer */}
      {selectedBucket ? (
        <div
          data-testid="cashflow-pinned-bucket"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-4 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
              {selectedBucket.label}
            </span>
            <span className="font-mono-num text-[#186F50] dark:text-[#54C99A]">
              In: +{formatCentsExact(selectedBucket.inflow_cents, displayCurrency)}
            </span>
            <span className="font-mono-num text-[#B83232] dark:text-[#F07878]">
              Out: -{formatCentsExact(selectedBucket.outflow_cents, displayCurrency)}
            </span>
            <span className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Net: {selectedBucket.net_cents >= 0 ? '+' : ''}
              {formatCentsExact(selectedBucket.net_cents, displayCurrency)}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {onNavigateTransactions && (
              <button
                type="button"
                onClick={onNavigateTransactions}
                className="font-medium underline underline-offset-4 text-[#171717] dark:text-[#F5F5F5]"
              >
                View ledger
              </button>
            )}
            <button
              type="button"
              aria-label="Clear selected interval"
              onClick={() => setSelectedBucketKey(null)}
              className="text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        summary?.has_activity && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3] pt-1">
            <span>
              Click any interval on the chart to pin its exact breakdown.
            </span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
              {summary.best_bucket && (
                <span>
                  Best:{' '}
                  <span className="font-semibold text-[#186F50] dark:text-[#54C99A]">
                    {summary.best_bucket.label} ({summary.best_bucket.net_cents >= 0 ? '+' : ''}
                    {formatCentsExact(summary.best_bucket.net_cents, displayCurrency)})
                  </span>
                </span>
              )}
              {summary.worst_bucket && summary.worst_bucket.label !== summary.best_bucket?.label && (
                <span>
                  Lowest:{' '}
                  <span
                    className={`font-semibold ${
                      summary.worst_bucket.net_cents < 0
                        ? 'text-[#B83232] dark:text-[#F07878]'
                        : 'text-[#171717] dark:text-[#F5F5F5]'
                    }`}
                  >
                    {summary.worst_bucket.label} ({summary.worst_bucket.net_cents >= 0 ? '+' : ''}
                    {formatCentsExact(summary.worst_bucket.net_cents, displayCurrency)})
                  </span>
                </span>
              )}
            </div>
          </div>
        )
      )}
    </section>
  );
}
