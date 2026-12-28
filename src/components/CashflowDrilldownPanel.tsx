import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownLeft, ArrowUpRight, Layers, Tag, TrendingDown, TrendingUp, X } from 'lucide-react';
import { AppSelect } from './AppSelect';
import { apiClient } from '../api/client';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { convertCentsValue } from '../utils/currencyConversion';
import { formatCents, formatCentsExact } from '../utils/finance';
import {
  compareCashflowMonths,
  extractDrilldownCategories,
  filterBucketsByCategoryTags,
  filterDrilldownTransactions,
  isCashInflowType,
  type CashflowTxInput,
  type MonthlyCashflowBucket,
} from '../utils/cashflowDrilldown';
import { MotionCard } from './MotionPrimitives';

interface CashflowDrilldownPanelProps {
  currency: string;
  locale: string;
  scope?: string;
}

interface DrilldownResponse {
  months_count: number;
  scope: string;
  buckets: MonthlyCashflowBucket[];
  transactions: CashflowTxInput[];
}

function DrilldownTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: Array<{ payload: { fullLabel: string; inflow: number; outflow: number; net: number; tx_count: number } }>;
  currency: string;
}) {
  if (!active || !payload?.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="min-w-[200px] rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)]">
      <div className="flex items-center justify-between gap-4 pb-2 border-b border-white/10">
        <span className="font-semibold text-white">{pt.fullLabel}</span>
        <span className="text-[10px] font-mono-num text-[#A3A3A3]">
          {pt.tx_count} {pt.tx_count === 1 ? 'tx' : 'txs'}
        </span>
      </div>
      <div className="mt-2 space-y-1 font-mono-num tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#A3A3A3] font-sans">Inflows</span>
          <span className="font-semibold text-[#54C99A]">+{formatCentsExact(pt.inflow * 100, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#A3A3A3] font-sans">Outflows</span>
          <span className="font-semibold text-[#F07878]">−{formatCentsExact(pt.outflow * 100, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-white/10">
          <span className="text-[#A3A3A3] font-sans">Net Flow</span>
          <span className="font-semibold text-[#D5BE97]">
            {pt.net >= 0 ? '+' : ''}
            {formatCentsExact(pt.net * 100, currency)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function CashflowDrilldownPanel({
  currency,
  locale,
  scope = 'all',
}: CashflowDrilldownPanelProps) {
  const { currency: globalCurrency, rateFromBase } = useCurrency();
  const displayCurrency = globalCurrency || currency;
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [monthsRange, setMonthsRange] = useState<6 | 12>(12);
  const [flowFilter, setFlowFilter] = useState<'all' | 'inflow' | 'outflow'>('all');
  const [primaryMonth, setPrimaryMonth] = useState<string>('');
  const [compareMonth, setCompareMonth] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [incomeCategory, setIncomeCategory] = useState<string>('');
  const [expenseCategory, setExpenseCategory] = useState<string>('');
  const [data, setData] = useState<DrilldownResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDrilldown = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<DrilldownResponse>(
        `/analytics/cashflow-drilldown?months=${monthsRange}&scope=${encodeURIComponent(scope)}`
      );
      setData(res);
      const buckets = res.buckets || [];
      if (buckets.length > 0) {
        setPrimaryMonth((prev) => {
          if (prev && buckets.some((b) => b.month === prev)) return prev;
          const withActivity = [...buckets].reverse().find((b) => b.tx_count > 0);
          return withActivity?.month ?? buckets[buckets.length - 1].month;
        });
        setCompareMonth((prev) => {
          if (prev === 'none') return 'none';
          if (prev && buckets.some((b) => b.month === prev)) return prev;
          const activeIdx = (() => {
            for (let i = buckets.length - 1; i >= 0; i--) {
              if (buckets[i].tx_count > 0) return i;
            }
            return buckets.length - 1;
          })();
          return activeIdx > 0 ? buckets[activeIdx - 1].month : 'none';
        });
      }
    } catch {
      // Keep prior view cleanly
    } finally {
      setLoading(false);
    }
  }, [monthsRange, scope]);

  useEffect(() => {
    void loadDrilldown();
  }, [loadDrilldown]);

  useEffect(() => {
    const onUpdate = () => void loadDrilldown();
    window.addEventListener('aurelis:ledger-updated', onUpdate);
    return () => window.removeEventListener('aurelis:ledger-updated', onUpdate);
  }, [loadDrilldown]);

  const rawBuckets = data?.buckets ?? [];
  const convertedBuckets = useMemo(() => {
    if (rateFromBase === 1) return rawBuckets;
    return rawBuckets.map((b) => ({
      ...b,
      inflow_cents: convertCentsValue(b.inflow_cents, rateFromBase),
      outflow_cents: convertCentsValue(b.outflow_cents, rateFromBase),
      net_cents: convertCentsValue(b.net_cents, rateFromBase),
      categories: b.categories.map((c) => ({
        ...c,
        inflow_cents: convertCentsValue(c.inflow_cents, rateFromBase),
        outflow_cents: convertCentsValue(c.outflow_cents, rateFromBase),
        net_cents: convertCentsValue(c.net_cents, rateFromBase),
      })),
    }));
  }, [rawBuckets, rateFromBase]);
  const availableCategories = useMemo(() => extractDrilldownCategories(convertedBuckets), [convertedBuckets]);
  const hasCategoryFilter = Boolean(incomeCategory || expenseCategory);

  const buckets = useMemo(
    () =>
      filterBucketsByCategoryTags(convertedBuckets, {
        incomeCategory: incomeCategory || null,
        expenseCategory: expenseCategory || null,
      }),
    [convertedBuckets, incomeCategory, expenseCategory]
  );

  const effectivePrimary =
    primaryMonth && buckets.some((b) => b.month === primaryMonth)
      ? primaryMonth
      : buckets[buckets.length - 1]?.month ?? '';
  const effectiveCompare =
    compareMonth && compareMonth !== 'none' && compareMonth !== effectivePrimary && buckets.some((b) => b.month === compareMonth)
      ? compareMonth
      : null;

  const selectFocusMonth = useCallback(
    (nextMonth: string) => {
      setPrimaryMonth(nextMonth);
      setSelectedCategory(null);
      setCompareMonth((prev) => {
        if (prev !== nextMonth) return prev;
        const idx = buckets.findIndex((b) => b.month === nextMonth);
        return idx > 0 ? buckets[idx - 1].month : 'none';
      });
    },
    [buckets]
  );

  const comparison = useMemo(
    () =>
      buckets.length > 0
        ? compareCashflowMonths(buckets, effectivePrimary, effectiveCompare, flowFilter)
        : null,
    [buckets, effectivePrimary, effectiveCompare, flowFilter]
  );

  const drilledTxs = useMemo(() => {
    if (!data || !effectivePrimary) return [];
    const filtered = filterDrilldownTransactions(data.transactions, {
      month: effectivePrimary,
      flow: flowFilter,
      category: selectedCategory,
      incomeCategory: incomeCategory || null,
      expenseCategory: expenseCategory || null,
    });
    if (rateFromBase === 1) return filtered;
    return filtered.map((tx) => ({
      ...tx,
      amount_cents: convertCentsValue(tx.amount_cents, rateFromBase),
    }));
  }, [data, effectivePrimary, flowFilter, selectedCategory, incomeCategory, expenseCategory, rateFromBase]);

  const chartData = useMemo(
    () =>
      buckets.map((b) => ({
        month: b.month,
        label: b.shortLabel,
        fullLabel: b.label,
        inflow: Math.round(b.inflow_cents / 100),
        outflow: Math.round(b.outflow_cents / 100),
        net: Math.round(b.net_cents / 100),
        tx_count: b.tx_count,
      })),
    [buckets]
  );

  const fmtCompact = (v: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: displayCurrency,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(v);

  const fmtDeltaBadge = (deltaPct: number, invertGood = false) => {
    const positive = deltaPct > 0;
    const isGood = invertGood ? deltaPct < 0 : deltaPct > 0;
    const Icon = positive ? TrendingUp : TrendingDown;
    const colorClass =
      deltaPct === 0
        ? 'text-[#636363] dark:text-[#A3A3A3] bg-[#F5F5F3] dark:bg-[#222222]'
        : isGood
          ? 'text-[#186F50] dark:text-[#54C99A] bg-[#186F50]/10 dark:bg-[#54C99A]/12'
          : 'text-[#B83232] dark:text-[#F07878] bg-[#B83232]/10 dark:bg-[#F07878]/12';
    return (
      <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-mono-num font-semibold ${colorClass}`}>
        {deltaPct !== 0 && <Icon className="w-3 h-3" />}
        {deltaPct > 0 ? '+' : ''}
        {deltaPct.toFixed(1)}%
      </span>
    );
  };

  const inflowFill = isDark ? '#54C99A' : '#186F50';
  const outflowFill = isDark ? '#F07878' : '#B83232';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const zeroStroke = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(23,23,23,0.18)';

  return (
    <MotionCard
      index={2}
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      <div data-testid="cashflow-drilldown-panel" className="space-y-5">
        {/* Header & Monthly Comparison Filters */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">
                Interactive Cash Flow Drill-Down &amp; Monthly Comparison
              </h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                Click any month bar or category to inspect underlying ledger transactions and month-over-month variance.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Range 6M / 12M */}
            <div className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1">
              {([6, 12] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  data-testid={`cf-range-${r}`}
                  aria-pressed={monthsRange === r}
                  onClick={() => setMonthsRange(r)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-mono-num font-semibold transition-colors ${
                    monthsRange === r
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {r}M
                </button>
              ))}
            </div>

            {/* Flow Filter */}
            <div className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1">
              {(
                [
                  { id: 'all', label: 'All Flows' },
                  { id: 'inflow', label: 'Inflows' },
                  { id: 'outflow', label: 'Outflows' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-testid={`cf-flow-${f.id}`}
                  aria-pressed={flowFilter === f.id}
                  onClick={() => {
                    setFlowFilter(f.id);
                    setSelectedCategory(null);
                  }}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    flowFilter === f.id
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Focus Month vs Compare Month Selectors */}
        {buckets.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-2">
              <span className="text-[#636363] dark:text-[#A3A3A3] font-medium">Focus Month:</span>
              <AppSelect
                data-testid="cf-primary-month"
                value={effectivePrimary}
                onChange={(e) => selectFocusMonth(e.target.value)}
                className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium"
              >
                {[...buckets].reverse().map((b) => (
                  <option key={b.month} value={b.month}>
                    {b.label} ({b.tx_count} tx)
                  </option>
                ))}
              </AppSelect>
            </label>

            <label className="inline-flex items-center gap-2">
              <span className="text-[#636363] dark:text-[#A3A3A3] font-medium">Compare vs:</span>
              <AppSelect
                data-testid="cf-compare-month"
                value={effectiveCompare ?? 'none'}
                onChange={(e) => setCompareMonth(e.target.value)}
                className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium"
              >
                <option value="none">No comparison</option>
                {[...buckets]
                  .reverse()
                  .filter((b) => b.month !== effectivePrimary)
                  .map((b) => (
                    <option key={b.month} value={b.month}>
                      {b.label} ({b.tx_count} tx)
                    </option>
                  ))}
              </AppSelect>
            </label>

            {(availableCategories.income.length > 0 || availableCategories.expense.length > 0 || hasCategoryFilter) && (
              <>
                <span className="hidden sm:inline-block h-4 w-px bg-[#E6E6E3] dark:bg-[#303030]" aria-hidden="true" />
                <span className="inline-flex items-center gap-1 text-[#636363] dark:text-[#A3A3A3] font-medium">
                  <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tags:</span>
                </span>

                <label className="relative inline-flex items-center">
                  <span className="sr-only">Filter drill-down income by category tag</span>
                  <span
                    className="pointer-events-none absolute left-2.5 z-10 h-2 w-2 rounded-full bg-[#186F50] dark:bg-[#54C99A]"
                    aria-hidden="true"
                  />
                  <AppSelect
                    data-testid="cf-income-category-filter"
                    aria-label="Filter drill-down income by category tag"
                    value={incomeCategory}
                    onChange={(e) => {
                      setIncomeCategory(e.target.value);
                      setSelectedCategory(null);
                    }}
                    className={`rounded-xl border pl-6 pr-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                      incomeCategory
                        ? 'border-[#186F50]/45 bg-[#186F50]/10 dark:border-[#54C99A]/45 dark:bg-[#54C99A]/12 text-[#186F50] dark:text-[#54C99A]'
                        : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5]'
                    }`}
                  >
                    <option value="">All income tags</option>
                    {availableCategories.income.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </AppSelect>
                </label>

                <label className="relative inline-flex items-center">
                  <span className="sr-only">Filter drill-down expenses by category tag</span>
                  <span
                    className="pointer-events-none absolute left-2.5 z-10 h-2 w-2 rounded-full bg-[#B83232] dark:bg-[#F07878]"
                    aria-hidden="true"
                  />
                  <AppSelect
                    data-testid="cf-expense-category-filter"
                    aria-label="Filter drill-down expenses by category tag"
                    value={expenseCategory}
                    onChange={(e) => {
                      setExpenseCategory(e.target.value);
                      setSelectedCategory(null);
                    }}
                    className={`rounded-xl border pl-6 pr-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                      expenseCategory
                        ? 'border-[#B83232]/45 bg-[#B83232]/10 dark:border-[#F07878]/45 dark:bg-[#F07878]/12 text-[#B83232] dark:text-[#F07878]'
                        : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5]'
                    }`}
                  >
                    <option value="">All expense tags</option>
                    {availableCategories.expense.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </AppSelect>
                </label>

                {hasCategoryFilter && (
                  <button
                    type="button"
                    data-testid="cf-clear-category-filters"
                    onClick={() => {
                      setIncomeCategory('');
                      setExpenseCategory('');
                      setSelectedCategory(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                    <span>Clear tags</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Comparison Summary Cards */}
        {comparison && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
                  Cash Inflows · {comparison.primary.shortLabel}
                </span>
                {comparison.compare && fmtDeltaBadge(comparison.inflow_delta_pct, false)}
              </div>
              <p className="text-xl font-semibold font-mono-num text-[#186F50] dark:text-[#54C99A]">
                {formatCents(comparison.primary.inflow_cents, displayCurrency)}
              </p>
              <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                {comparison.compare
                  ? `vs ${formatCents(comparison.compare.inflow_cents, displayCurrency)} in ${comparison.compare.shortLabel}`
                  : `${comparison.primary.tx_count} entries in ${comparison.primary.label}`}
              </p>
            </div>

            <div className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
                  Cash Outflows · {comparison.primary.shortLabel}
                </span>
                {comparison.compare && fmtDeltaBadge(comparison.outflow_delta_pct, true)}
              </div>
              <p className="text-xl font-semibold font-mono-num text-[#B83232] dark:text-[#F07878]">
                {formatCents(comparison.primary.outflow_cents, displayCurrency)}
              </p>
              <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                {comparison.compare
                  ? `vs ${formatCents(comparison.compare.outflow_cents, displayCurrency)} in ${comparison.compare.shortLabel}`
                  : `Selected flow filter: ${flowFilter}`}
              </p>
            </div>

            <div className="rounded-xl bg-[#171717] dark:bg-[#191919] text-white border border-[#262626] dark:border-[#303030] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#A3A3A3]">
                  Net Cash Flow · {comparison.primary.shortLabel}
                </span>
                {comparison.compare && fmtDeltaBadge(comparison.net_delta_pct, false)}
              </div>
              <p className="text-xl font-semibold font-mono-num">
                {formatCents(comparison.primary.net_cents, displayCurrency)}
              </p>
              <p className="text-[11px] font-mono-num text-[#A3A3A3]">
                {comparison.compare
                  ? `Δ ${comparison.net_delta_cents >= 0 ? '+' : ''}${formatCents(comparison.net_delta_cents, displayCurrency)} vs ${comparison.compare.shortLabel}`
                  : 'Select a comparison month to view variance'}
              </p>
            </div>
          </div>
        )}

        {/* Clickable Monthly Drill-Down Chart + Category Variance */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Interactive Bar Chart */}
          <div className="lg:col-span-7 rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold">Monthly Cash Flow (Click a bar to drill in)</span>
              <div className="flex items-center gap-3 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                {flowFilter !== 'outflow' && (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#186F50] dark:bg-[#54C99A]" /> Inflow
                  </span>
                )}
                {flowFilter !== 'inflow' && (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#B83232] dark:bg-[#F07878]" /> Outflow
                  </span>
                )}
              </div>
            </div>

            {loading && !data ? (
              <div className="flex-1 min-h-[260px] rounded-lg bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
            ) : (
              <div className="flex-1 min-h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
                    onClick={(state) => {
                      const idx = Number(state?.activeTooltipIndex);
                      const clicked = Number.isFinite(idx) ? chartData[idx] : undefined;
                      if (clicked?.month) {
                        selectFocusMonth(clicked.month);
                      }
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: axisTickColor }} />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) => fmtCompact(Number(v || 0))}
                    />
                    <ReferenceLine y={0} stroke={zeroStroke} />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                      content={<DrilldownTooltip currency={displayCurrency} />}
                    />
                    {flowFilter !== 'outflow' && (
                      <Bar dataKey="inflow" name="Inflow" radius={[4, 4, 0, 0]} className="cursor-pointer">
                        {chartData.map((entry) => {
                          const isPrimary = entry.month === effectivePrimary;
                          const isCompare = entry.month === effectiveCompare;
                          return (
                            <Cell
                              key={`in-${entry.month}`}
                              fill={inflowFill}
                              fillOpacity={isPrimary ? 1 : isCompare ? 0.65 : 0.35}
                            />
                          );
                        })}
                      </Bar>
                    )}
                    {flowFilter !== 'inflow' && (
                      <Bar dataKey="outflow" name="Outflow" radius={[4, 4, 0, 0]} className="cursor-pointer">
                        {chartData.map((entry) => {
                          const isPrimary = entry.month === effectivePrimary;
                          const isCompare = entry.month === effectiveCompare;
                          return (
                            <Cell
                              key={`out-${entry.month}`}
                              fill={outflowFill}
                              fillOpacity={isPrimary ? 1 : isCompare ? 0.65 : 0.35}
                            />
                          );
                        })}
                      </Bar>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Quick Clickable Month Chips for Keyboard & Touch Accessibility */}
            <div className="flex flex-wrap gap-1.5 pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030]">
              {buckets.map((b) => {
                const active = b.month === effectivePrimary;
                const isComp = b.month === effectiveCompare;
                return (
                  <button
                    key={b.month}
                    type="button"
                    data-testid={`cf-month-chip-${b.month}`}
                    onClick={() => selectFocusMonth(b.month)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-mono-num border transition-colors ${
                      active
                        ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                        : isComp
                          ? 'bg-[#186F50]/10 dark:bg-[#54C99A]/12 text-[#186F50] border-[#186F50]/30 dark:text-[#54C99A] dark:border-[#54C99A]/30'
                          : b.tx_count > 0
                            ? 'border-[#D4D4CF] dark:border-[#404040] text-[#171717] dark:text-[#E5E5E5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                            : 'border-[#E6E6E3] dark:border-[#303030] text-[#858585] dark:text-[#737373] hover:text-[#171717] dark:hover:text-white'
                    }`}
                  >
                    {b.shortLabel}
                    {active ? ' · Focus' : isComp ? ' · Compare' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category Variance Breakdown (clickable to filter ledger table) */}
          <div className="lg:col-span-5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold">
                Category Breakdown · {comparison?.primary.shortLabel || ''}
              </span>
              {selectedCategory && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory(null)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                >
                  <X className="w-3 h-3" /> Clear
                </button>
              )}
            </div>

            {!comparison || comparison.category_variances.length === 0 ? (
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] py-6 text-center">
                No cash flow category activity for this selection.
              </p>
            ) : (
              <div className="space-y-2">
                {comparison.category_variances.map((row) => {
                  const maxVal = Math.max(
                    ...comparison.category_variances.map((r) => Math.max(r.primary_cents, r.compare_cents)),
                    1
                  );
                  const primaryPct = Math.round((row.primary_cents / maxVal) * 100);
                  const comparePct = Math.round((row.compare_cents / maxVal) * 100);
                  const active = selectedCategory === row.category;

                  return (
                    <button
                      key={`${row.flow}-${row.category}`}
                      type="button"
                      data-testid={`cf-cat-row-${row.category}`}
                      onClick={() =>
                        setSelectedCategory((prev) => (prev === row.category ? null : row.category))
                      }
                      className={`w-full text-left rounded-lg p-2 border transition-colors ${
                        active
                          ? 'bg-[#171717]/[0.05] dark:bg-[#F5F5F5]/[0.08] border-[#171717]/40 dark:border-white/40'
                          : 'border-transparent hover:bg-[#F5F5F3]/70 dark:hover:bg-[#222222]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium truncate">{row.category}</span>
                        <span className="font-mono-num text-[11px] shrink-0">
                          {formatCents(row.primary_cents, displayCurrency)}
                          {comparison.compare && (
                            <span
                              className={`ml-1.5 ${
                                row.delta_cents === 0
                                  ? 'text-[#636363] dark:text-[#A3A3A3]'
                                  : (row.flow === 'inflow' ? row.delta_cents > 0 : row.delta_cents < 0)
                                    ? 'text-[#186F50] dark:text-[#54C99A]'
                                    : 'text-[#B83232] dark:text-[#F07878]'
                              }`}
                            >
                              ({row.delta_pct > 0 ? '+' : ''}
                              {row.delta_pct.toFixed(0)}%)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="mt-1.5 space-y-1">
                        <div className="h-1.5 rounded-full bg-[#E9E9E5] dark:bg-[#2A2A2A] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              row.flow === 'inflow' ? 'bg-[#186F50] dark:bg-[#54C99A]' : 'bg-[#B83232] dark:bg-[#F07878]'
                            }`}
                            style={{ width: `${primaryPct}%` }}
                          />
                        </div>
                        {comparison.compare && (
                          <div className="h-1 rounded-full bg-[#E9E9E5] dark:bg-[#2A2A2A] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#858585]/60 dark:bg-[#A3A3A3]/45"
                              style={{ width: `${comparePct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Underlying Ledger Transactions Drill-Down Table */}
        <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
          <div className="px-4 py-2.5 bg-[#F5F5F3]/70 dark:bg-[#222222]/60 border-b border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold">
              Ledger Entries · {comparison?.primary.label || effectivePrimary}
              {selectedCategory ? ` · ${selectedCategory}` : ''}
            </span>
            <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
              {drilledTxs.length} matching {drilledTxs.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>

          {drilledTxs.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
              No matching cash flow transactions found for this month and filter.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F5F5F3]/40 dark:bg-[#191919] text-[#636363] dark:text-[#A3A3A3] sticky top-0">
                  <tr className="border-b border-[#E6E6E3] dark:border-[#303030]">
                    <th className="py-2 px-4 font-medium">Date</th>
                    <th className="py-2 px-3 font-medium">Description</th>
                    <th className="py-2 px-3 font-medium">Category</th>
                    <th className="py-2 px-3 font-medium">Account</th>
                    <th className="py-2 px-4 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                  {drilledTxs.map((tx) => {
                    const isIn = isCashInflowType(tx.type);
                    return (
                      <tr
                        key={tx.id}
                        data-testid={`cf-tx-row-${tx.id}`}
                        className="hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/50 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-mono-num whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                          {tx.occurred_at.slice(0, 10)}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-[#171717] dark:text-[#F5F5F5]">
                          {tx.title}
                        </td>
                        <td className="py-2.5 px-3 text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                          {tx.category}
                        </td>
                        <td className="py-2.5 px-3 text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                          {tx.account_name || 'Ledger'}
                        </td>
                        <td
                          className={`py-2.5 px-4 font-mono-num font-semibold text-right whitespace-nowrap ${
                            isIn
                              ? 'text-[#186F50] dark:text-[#54C99A]'
                              : 'text-[#B83232] dark:text-[#F07878]'
                          }`}
                        >
                          <span className="inline-flex items-center justify-end gap-1">
                            {isIn ? (
                              <ArrowDownLeft className="w-3 h-3" />
                            ) : (
                              <ArrowUpRight className="w-3 h-3" />
                            )}
                            {isIn ? '+' : '−'}
                            {formatCentsExact(tx.amount_cents, displayCurrency)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </MotionCard>
  );
}
