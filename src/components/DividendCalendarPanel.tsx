import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  List,
  BarChart3,
  Pencil,
  Check,
  X,
  RotateCcw,
} from 'lucide-react';
import type { InvestmentHolding } from '../types';
import {
  buildDividendCalendar,
  computeMonthlyPayoutBreakdown,
  DIVIDEND_FREQUENCY_LABELS,
  filterMonthlyYieldSeries,
  formatExactUtcDate,
  loadDividendOverrides,
  saveDividendOverrides,
  type DividendOverrideMap,
  type DividendPayoutEvent,
  type PayoutFrequency,
} from '../utils/dividendCalendar';
import { formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import { useTheme } from '../context/ThemeContext';
import { AppSelect } from './AppSelect';

interface DividendCalendarPanelProps {
  holdings: InvestmentHolding[];
  currency: string;
}

type CalendarViewMode = 'timeline' | 'calendar' | 'chart';
type ChartMetricMode = 'yield' | 'payout';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatShortDate(iso: string): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function DividendCalendarPanel({ holdings, currency }: DividendCalendarPanelProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const locale = useMemo(() => resolveCurrencyLocale(currency), [currency]);

  const [viewMode, setViewMode] = useState<CalendarViewMode>('timeline');
  const [chartMetric, setChartMetric] = useState<ChartMetricMode>('yield');
  const [horizonMonths, setHorizonMonths] = useState<3 | 6 | 12>(12);
  const [freqFilter, setFreqFilter] = useState<'all' | PayoutFrequency>('all');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const [calendarMonthOffset, setCalendarMonthOffset] = useState(0);

  const [overrides, setOverrides] = useState<DividendOverrideMap>(() => loadDividendOverrides());
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editingSymbol, setEditingSymbol] = useState<string | null>(null);
  const [draftYield, setDraftYield] = useState('');
  const [draftFreq, setDraftFreq] = useState<PayoutFrequency>('quarterly');

  const nowDate = useMemo(() => new Date(), []);

  const calendar = useMemo(
    () =>
      buildDividendCalendar({
        holdings,
        nowDate,
        horizonMonths,
        overrides,
      }),
    [holdings, nowDate, horizonMonths, overrides]
  );

  const filteredEvents = useMemo(() => {
    return calendar.events.filter((ev) => {
      if (freqFilter !== 'all' && ev.frequency !== freqFilter) return false;
      if (selectedMonthKey && ev.monthKey !== selectedMonthKey) return false;
      if (selectedDayIso && ev.payDate !== selectedDayIso) return false;
      return true;
    });
  }, [calendar.events, freqFilter, selectedMonthKey, selectedDayIso]);

  const chartBars = useMemo(
    () => filterMonthlyYieldSeries(calendar.monthlyBars, calendar.summary.totalPortfolioValueCents, freqFilter),
    [calendar.monthlyBars, calendar.summary.totalPortfolioValueCents, freqFilter]
  );

  const avgMonthlyYieldPct = useMemo(() => {
    if (chartBars.length === 0) return 0;
    const sum = chartBars.reduce((acc, b) => acc + b.monthlyYieldPct, 0);
    return Math.round((sum / chartBars.length) * 100) / 100;
  }, [chartBars]);

  const peakYieldBar = useMemo(() => {
    if (chartBars.length === 0) return null;
    return chartBars.reduce((best, cur) => (cur.monthlyYieldPct > best.monthlyYieldPct ? cur : best), chartBars[0]);
  }, [chartBars]);

  const activeCalendarDate = useMemo(
    () => new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() + calendarMonthOffset, 1)),
    [nowDate, calendarMonthOffset]
  );
  const calYear = activeCalendarDate.getUTCFullYear();
  const calMonth0 = activeCalendarDate.getUTCMonth();
  const calMonthKey = `${calYear}-${String(calMonth0 + 1).padStart(2, '0')}`;
  const firstWeekday = activeCalendarDate.getUTCDay();
  const daysInMonth = new Date(Date.UTC(calYear, calMonth0 + 1, 0)).getUTCDate();

  const eventsByDayInMonth = useMemo(() => {
    const map = new Map<string, DividendPayoutEvent[]>();
    for (const ev of calendar.events) {
      if (ev.monthKey !== calMonthKey) continue;
      if (freqFilter !== 'all' && ev.frequency !== freqFilter) continue;
      const list = map.get(ev.payDate) ?? [];
      list.push(ev);
      map.set(ev.payDate, list);
    }
    return map;
  }, [calendar.events, calMonthKey, freqFilter]);

  const todayIso = nowDate.toISOString().slice(0, 10);

  const calendarMonthTotalCents = useMemo(() => {
    let total = 0;
    for (const list of eventsByDayInMonth.values()) {
      for (const ev of list) total += ev.amountCents;
    }
    return total;
  }, [eventsByDayInMonth]);

  const formatCompact = (units: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: Math.abs(units) >= 1000 ? 1 : 0,
    }).format(units);

  const startEdit = (rowId: string, symbol: string, yieldPct: number, freq: PayoutFrequency) => {
    setEditingRowId(rowId);
    setEditingSymbol(symbol);
    setDraftYield(String(yieldPct));
    setDraftFreq(freq);
  };

  const commitEdit = () => {
    if (!editingSymbol) return;
    const nextYield = Math.max(0, Math.min(25, Number(draftYield) || 0));
    const next: DividendOverrideMap = {
      ...overrides,
      [editingSymbol]: {
        annualYieldPct: draftFreq === 'none' ? 0 : nextYield,
        frequency: draftFreq,
      },
    };
    setOverrides(next);
    saveDividendOverrides(next);
    setEditingRowId(null);
    setEditingSymbol(null);
  };

  const resetAllOverrides = () => {
    setOverrides({});
    saveDividendOverrides({});
    setEditingRowId(null);
    setEditingSymbol(null);
  };

  const hasOverrides = Object.keys(overrides).length > 0;
  const accentEmerald = isDark ? '#54C99A' : '#186F50';
  const accentGold = isDark ? '#D5BE97' : '#8E744B';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';

  return (
    <section
      data-testid="dividend-calendar-panel"
      aria-label="Dividend and coupon payment calendar"
      className="scroll-mt-24 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      {/* Header & View Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
            Dividend &amp; Coupon Calendar
          </h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            Estimated upcoming distributions across {calendar.summary.payingHoldingsCount} income-generating positions · {currency}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* View Mode Switcher */}
          <div
            role="group"
            aria-label="Dividend calendar view mode"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            {(
              [
                { id: 'timeline', label: 'Timeline', Icon: List },
                { id: 'calendar', label: 'Month Grid', Icon: CalendarDays },
                { id: 'chart', label: '12M Chart', Icon: BarChart3 },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`dividend-view-${id}`}
                  aria-pressed={active}
                  onClick={() => setViewMode(id)}
                  className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Horizon Selector */}
          <div
            role="group"
            aria-label="Dividend projection horizon"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            {([3, 6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                data-testid={`dividend-horizon-${m}`}
                aria-pressed={horizonMonths === m}
                onClick={() => {
                  setHorizonMonths(m);
                  setSelectedMonthKey(null);
                  setSelectedDayIso(null);
                  if (calendarMonthOffset >= m) setCalendarMonthOffset(0);
                }}
                className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors ${
                  horizonMonths === m
                    ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                    : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                {m}M
              </button>
            ))}
          </div>

          {/* Frequency Filter */}
          <AppSelect
            data-testid="dividend-frequency-filter"
            aria-label="Filter payouts by frequency"
            value={freqFilter}
            onChange={(e) => setFreqFilter(e.target.value as 'all' | PayoutFrequency)}
            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]"
          >
            <option value="all">All frequencies</option>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
            <option value="semi_annual">Semi-Annual</option>
            <option value="annual">Annual</option>
          </AppSelect>

          {hasOverrides && (
            <button
              type="button"
              onClick={resetAllOverrides}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-[11px] font-medium text-[#8E744B] dark:text-[#D5BE97] hover:border-[#A58A60] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset yields</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Projected Annual Income</p>
          <p
            data-testid="dividend-annual-income"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {formatCentsExact(calendar.summary.annualProjectedCents, currency)}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A]">
            {calendar.summary.weightedYieldPct.toFixed(2)}% portfolio yield · {formatCentsExact(calendar.summary.monthlyAvgCents, currency)}/mo avg
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Next 30 Days</p>
          <p
            data-testid="dividend-next-30d"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {formatCentsExact(calendar.summary.next30dCents, currency)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            {calendar.summary.next30dCount} {calendar.summary.next30dCount === 1 ? 'payout' : 'payouts'} scheduled
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Next 90 Days</p>
          <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]">
            {formatCentsExact(calendar.summary.next90dCents, currency)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            {calendar.summary.next90dCount} upcoming {calendar.summary.next90dCount === 1 ? 'distribution' : 'distributions'}
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Next Payout</p>
          {calendar.summary.nextPayout ? (
            <>
              <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#186F50] dark:text-[#54C99A]">
                +{formatCentsExact(calendar.summary.nextPayout.amountCents, currency)}
              </p>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                {calendar.summary.nextPayout.symbol} · {formatShortDate(calendar.summary.nextPayout.payDate)} (in {calendar.summary.nextPayout.daysUntil}d)
              </p>
            </>
          ) : (
            <>
              <p className="text-lg sm:text-xl font-semibold font-mono-num text-[#636363] dark:text-[#A3A3A3]">—</p>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">No scheduled payouts</p>
            </>
          )}
        </div>
      </div>

      {/* Empty State */}
      {holdings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] py-12 px-6 text-center space-y-1.5">
          <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">No portfolio positions yet</p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Add dividend-paying equities, ETFs, or Treasury funds to project upcoming payouts.
          </p>
        </div>
      ) : (
        <>
          {/* Dynamic Projected Dividend Yield & Payout Chart (Recharts ComposedChart) */}
          {(viewMode === 'chart' || viewMode === 'timeline') && (
            <div data-testid="dividend-yield-chart" className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    {chartMetric === 'yield' ? 'Projected Dividend Yield Trajectory' : 'Monthly Payout Forecast'}
                    {selectedMonthKey
                      ? ` · Filtered: ${chartBars.find((b) => b.monthKey === selectedMonthKey)?.label ?? selectedMonthKey}`
                      : ''}
                  </span>
                  <span className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                    {chartMetric === 'yield'
                      ? `Avg ${avgMonthlyYieldPct.toFixed(2)}%/mo${peakYieldBar && peakYieldBar.monthlyYieldPct > 0 ? ` · Peak ${peakYieldBar.label} (${peakYieldBar.monthlyYieldPct.toFixed(2)}%)` : ''}`
                      : `${horizonMonths}M cumulative ${chartBars[chartBars.length - 1]?.cumulativeYieldPct.toFixed(2) ?? '0.00'}% yield`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedMonthKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMonthKey(null);
                        setSelectedDayIso(null);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8E744B] dark:text-[#D5BE97] hover:underline"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                      <span>Clear month filter</span>
                    </button>
                  )}

                  <div
                    role="group"
                    aria-label="Dividend chart metric"
                    className="inline-flex items-center gap-0.5 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-0.5"
                  >
                    <button
                      type="button"
                      data-testid="dividend-chart-metric-yield"
                      aria-pressed={chartMetric === 'yield'}
                      onClick={() => setChartMetric('yield')}
                      className={`px-2 py-1 rounded-[6px] text-[11px] font-semibold transition-colors ${
                        chartMetric === 'yield'
                          ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                          : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      Yield %
                    </button>
                    <button
                      type="button"
                      data-testid="dividend-chart-metric-payout"
                      aria-pressed={chartMetric === 'payout'}
                      onClick={() => setChartMetric('payout')}
                      className={`px-2 py-1 rounded-[6px] text-[11px] font-semibold transition-colors ${
                        chartMetric === 'payout'
                          ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                          : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      Payouts ({currency})
                    </button>
                  </div>
                </div>
              </div>

              <div className={viewMode === 'chart' ? 'h-[290px] w-full' : 'h-[205px] w-full'}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={chartBars}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    onClick={(state) => {
                      const idx = Number((state as { activeTooltipIndex?: number } | null)?.activeTooltipIndex);
                      const clicked = Number.isFinite(idx) ? chartBars[idx] : undefined;
                      if (clicked) {
                        setSelectedDayIso(null);
                        setSelectedMonthKey((prev) => (prev === clicked.monthKey ? null : clicked.monthKey));
                      }
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                    />
                    <YAxis
                      yAxisId="left"
                      axisLine={false}
                      tickLine={false}
                      width={56}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) =>
                        chartMetric === 'yield' ? `${Number(v || 0).toFixed(2)}%` : formatCompact(Number(v || 0))
                      }
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      axisLine={false}
                      tickLine={false}
                      width={52}
                      tick={{ fontSize: 11, fill: accentGold }}
                      tickFormatter={(v) => `${Number(v || 0).toFixed(2)}%`}
                    />
                    {chartMetric === 'yield' && avgMonthlyYieldPct > 0 && (
                      <ReferenceLine
                        yAxisId="left"
                        y={avgMonthlyYieldPct}
                        stroke={accentEmerald}
                        strokeDasharray="4 4"
                        strokeOpacity={0.55}
                      />
                    )}
                    <Tooltip
                      allowEscapeViewBox={{ x: false, y: true }}
                      wrapperStyle={{ zIndex: 40, pointerEvents: 'none' }}
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof chartBars)[number];
                        const breakdown = computeMonthlyPayoutBreakdown(
                          row,
                          calendar.summary.totalPortfolioValueCents
                        );
                        const hiddenItems = breakdown.slice(5);
                        const hiddenPct = hiddenItems.reduce((sum, b) => sum + b.shareOfMonthPct, 0);
                        return (
                          <div
                            data-testid="dividend-chart-tooltip"
                            className="min-w-[295px] max-w-[345px] rounded-xl bg-[#171717] border border-[#303030] p-3.5 text-xs text-[#F5F5F5] shadow-[0_16px_40px_rgba(0,0,0,0.48)] space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-2">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-white">{row.label}</span>
                                <span className="text-[10px] text-[#A3A3A3] font-mono-num">
                                  {row.payoutsCount} {row.payoutsCount === 1 ? 'payout' : 'payouts'}
                                </span>
                              </div>
                              <span className="font-semibold font-mono-num tabular-nums text-[#54C99A]">
                                +{formatCentsExact(row.totalCents, currency)}
                              </span>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-num tabular-nums">
                              <div className="rounded-lg bg-white/[0.04] px-2 py-1.5">
                                <span className="block text-[10px] text-[#A3A3A3] font-sans">Monthly Yield</span>
                                <span className="font-semibold text-[#54C99A]">
                                  {row.monthlyYieldPct.toFixed(2)}%
                                </span>
                              </div>
                              <div className="rounded-lg bg-white/[0.04] px-2 py-1.5">
                                <span className="block text-[10px] text-[#A3A3A3] font-sans">Cumulative</span>
                                <span className="font-semibold text-[#D5BE97]">
                                  {row.cumulativeYieldPct.toFixed(2)}%
                                </span>
                              </div>
                              <div className="rounded-lg bg-white/[0.04] px-2 py-1.5">
                                <span className="block text-[10px] text-[#A3A3A3] font-sans">Run-Rate</span>
                                <span className="font-semibold text-white">
                                  {row.annualizedYieldPct.toFixed(2)}%
                                </span>
                              </div>
                            </div>

                            {breakdown.length > 0 && (
                              <div className="border-t border-white/10 pt-2 space-y-2">
                                <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.06em] text-[#A3A3A3]">
                                  <span>Payout Breakdown &amp; Ex-Dates</span>
                                  <span>Share %</span>
                                </div>
                                <div className="space-y-2">
                                  {breakdown.slice(0, 5).map((item) => (
                                    <div key={item.event.id} className="space-y-1">
                                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num tabular-nums">
                                        <span className="flex items-center gap-1.5 min-w-0 font-sans">
                                          <span className="font-semibold text-white">{item.event.symbol}</span>
                                          <span className="text-[10px] text-[#A3A3A3] font-mono-num">
                                            {item.event.annualYieldPct.toFixed(2)}% yld
                                          </span>
                                        </span>
                                        <span className="flex items-center gap-2 shrink-0">
                                          <span className="font-semibold text-[#54C99A]">
                                            {item.shareOfMonthPct.toFixed(1)}%
                                          </span>
                                          <span className="text-white">
                                            {formatCentsExact(item.event.amountCents, currency)}
                                          </span>
                                        </span>
                                      </div>
                                      <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                                        <div
                                          className="h-full rounded-full bg-[#54C99A]"
                                          style={{ width: `${Math.min(100, Math.max(4, item.shareOfMonthPct))}%` }}
                                        />
                                      </div>
                                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#A3A3A3] font-mono-num">
                                        <span>Ex-div: {formatExactUtcDate(item.event.exDate)}</span>
                                        <span>
                                          Pay: {formatExactUtcDate(item.event.payDate)} · +{item.portfolioYieldContributionPct.toFixed(2)}%
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                                {hiddenItems.length > 0 && (
                                  <p className="text-[10px] text-[#A3A3A3] font-mono-num pt-0.5">
                                    +{hiddenItems.length} more holding{hiddenItems.length === 1 ? '' : 's'} ({hiddenPct.toFixed(1)}% share)
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey={chartMetric === 'yield' ? 'monthlyYieldPct' : 'totalUnits'}
                      name={chartMetric === 'yield' ? 'Monthly Yield %' : `Payout (${currency})`}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={32}
                      className="cursor-pointer"
                      isAnimationActive={false}
                    >
                      {chartBars.map((bar) => (
                        <Cell
                          key={bar.monthKey}
                          fill={selectedMonthKey === bar.monthKey ? accentGold : accentEmerald}
                          fillOpacity={selectedMonthKey && selectedMonthKey !== bar.monthKey ? 0.35 : 0.9}
                        />
                      ))}
                    </Bar>
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumulativeYieldPct"
                      name="Cumulative Yield %"
                      stroke={accentGold}
                      strokeWidth={2.2}
                      dot={{ r: 3, fill: accentGold, strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: accentGold, stroke: isDark ? '#191919' : '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Clean Chart Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: accentEmerald }} aria-hidden="true" />
                    <span>{chartMetric === 'yield' ? 'Monthly Yield % (left axis)' : `Monthly Payout in ${currency} (left axis)`}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: accentGold }} aria-hidden="true" />
                    <span>Cumulative Portfolio Yield % (right axis)</span>
                  </span>
                  {chartMetric === 'yield' && avgMonthlyYieldPct > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-0 w-3.5 border-t border-dashed"
                        style={{ borderColor: accentEmerald }}
                        aria-hidden="true"
                      />
                      <span>Avg Monthly Yield ({avgMonthlyYieldPct.toFixed(2)}%)</span>
                    </span>
                  )}
                </div>
                <span>Click any month bar to filter schedule</span>
              </div>
            </div>
          )}

          {/* Month Grid Calendar View */}
          {viewMode === 'calendar' && (
            <div data-testid="dividend-month-grid" className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Previous month"
                    disabled={calendarMonthOffset <= 0}
                    onClick={() => {
                      setCalendarMonthOffset((v) => Math.max(0, v - 1));
                      setSelectedDayIso(null);
                    }}
                    className="w-8 h-8 rounded-lg border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] disabled:opacity-35 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="text-sm font-semibold min-w-[140px] text-center text-[#171717] dark:text-[#F5F5F5]">
                    {MONTH_NAMES[calMonth0]} {calYear}
                  </span>
                  <button
                    type="button"
                    aria-label="Next month"
                    disabled={calendarMonthOffset >= horizonMonths - 1}
                    onClick={() => {
                      setCalendarMonthOffset((v) => Math.min(horizonMonths - 1, v + 1));
                      setSelectedDayIso(null);
                    }}
                    className="w-8 h-8 rounded-lg border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] disabled:opacity-35 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="text-xs font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                  Month total:{' '}
                  <span className="font-semibold text-[#186F50] dark:text-[#54C99A]">
                    +{formatCentsExact(calendarMonthTotalCents, currency)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-[#636363] dark:text-[#A3A3A3] uppercase tracking-wider">
                {WEEKDAYS.map((day) => (
                  <div key={day} className="py-1">
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <div key={`pad-${i}`} className="min-h-[68px] rounded-xl bg-[#F8F8F6]/50 dark:bg-[#141414]/40" />
                ))}
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const day = i + 1;
                  const iso = `${calMonthKey}-${String(day).padStart(2, '0')}`;
                  const dayEvents = eventsByDayInMonth.get(iso) ?? [];
                  const daySum = dayEvents.reduce((s, e) => s + e.amountCents, 0);
                  const isToday = iso === todayIso;
                  const isSelected = selectedDayIso === iso;
                  const isPast = iso < todayIso;

                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={dayEvents.length === 0}
                      onClick={() => setSelectedDayIso((prev) => (prev === iso ? null : iso))}
                      className={`min-h-[68px] rounded-xl border p-1.5 sm:p-2 text-left flex flex-col justify-between transition-colors ${
                        isSelected
                          ? 'border-[#8E744B] bg-[#8E744B]/12 dark:border-[#D5BE97] dark:bg-[#B69B70]/16'
                          : dayEvents.length > 0
                            ? 'border-[#186F50]/35 dark:border-[#54C99A]/35 bg-[#186F50]/[0.05] dark:bg-[#54C99A]/[0.08] hover:border-[#186F50] cursor-pointer'
                            : 'border-[#E6E6E3]/80 dark:border-[#262626] bg-white dark:bg-[#191919] cursor-default'
                      } ${isPast && dayEvents.length === 0 ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span
                          className={`text-[11px] font-mono-num font-semibold ${
                            isToday
                              ? 'w-5 h-5 rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] inline-flex items-center justify-center text-[10px]'
                              : 'text-[#171717] dark:text-[#F5F5F5]'
                          }`}
                        >
                          {day}
                        </span>
                        {dayEvents.length > 0 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#186F50] dark:bg-[#54C99A]" aria-hidden="true" />
                        )}
                      </div>

                      {dayEvents.length > 0 && (
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-[10px] font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] truncate">
                            +{formatCompact(daySum / 100)}
                          </p>
                          <p className="hidden sm:block text-[9px] text-[#636363] dark:text-[#A3A3A3] truncate">
                            {dayEvents.map((e) => e.symbol).join(', ')}
                          </p>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Upcoming Payouts Schedule Table */}
          <div className="space-y-2.5 pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {selectedDayIso
                  ? `Payouts on ${formatShortDate(selectedDayIso)}`
                  : selectedMonthKey
                    ? `Scheduled Payouts · ${calendar.monthlyBars.find((b) => b.monthKey === selectedMonthKey)?.label ?? selectedMonthKey}`
                    : 'Upcoming Payout Schedule'}
              </span>
              <div className="flex items-center gap-3">
                {selectedDayIso && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayIso(null)}
                    className="text-[11px] font-medium text-[#8E744B] dark:text-[#D5BE97] hover:underline"
                  >
                    Show all dates
                  </button>
                )}
                <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                  {filteredEvents.length} {filteredEvents.length === 1 ? 'payout' : 'payouts'}
                </span>
              </div>
            </div>

            {filteredEvents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] py-8 px-4 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                No upcoming payouts match your active filter.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-white dark:bg-[#191919] border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                    <tr>
                      <th className="py-2.5 pr-4 font-semibold">Pay Date</th>
                      <th className="py-2.5 px-3 font-semibold">Asset</th>
                      <th className="py-2.5 px-3 font-semibold">Ex-Date</th>
                      <th className="py-2.5 px-3 font-semibold">Schedule</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Est. Yield</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Per Share</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Est. Payout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
                    {filteredEvents.slice(0, 36).map((ev) => {
                      const isEditing = editingRowId === ev.id;
                      return (
                        <tr
                          key={ev.id}
                          className="hover:bg-[#F5F5F3]/70 dark:hover:bg-[#222222]/55 transition-colors"
                        >
                          <td className="py-2.5 pr-4 whitespace-nowrap font-mono-num tabular-nums">
                            <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                              {formatShortDate(ev.payDate)}
                            </span>
                            <span
                              className={`ml-1.5 text-[10px] ${
                                ev.isDueSoon
                                  ? 'text-[#186F50] dark:text-[#54C99A] font-semibold'
                                  : 'text-[#636363] dark:text-[#A3A3A3]'
                              }`}
                            >
                              {ev.daysUntil === 0 ? 'Today' : `${ev.daysUntil}d`}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 min-w-[140px]">
                            <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                              {ev.symbol}
                              {ev.isCustomized && (
                                <span className="ml-1 text-[10px] font-normal text-[#8E744B] dark:text-[#D5BE97]">
                                  · custom
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate max-w-[200px]">
                              {ev.name}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                            {formatShortDate(ev.exDate)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                            {isEditing ? (
                              <AppSelect
                                aria-label={`Payout frequency for ${ev.symbol}`}
                                value={draftFreq}
                                onChange={(e) => setDraftFreq(e.target.value as PayoutFrequency)}
                                className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2 py-1 text-[11px]"
                              >
                                <option value="monthly">Monthly</option>
                                <option value="quarterly">Quarterly</option>
                                <option value="semi_annual">Semi-Annual</option>
                                <option value="annual">Annual</option>
                                <option value="none">Non-paying</option>
                              </AppSelect>
                            ) : (
                              DIVIDEND_FREQUENCY_LABELS[ev.frequency]
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={25}
                                  step={0.05}
                                  aria-label={`Annual yield percentage for ${ev.symbol}`}
                                  value={draftYield}
                                  onChange={(e) => setDraftYield(e.target.value)}
                                  className="w-16 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2 py-1 text-right text-[11px] font-mono-num"
                                />
                                <button
                                  type="button"
                                  aria-label="Save dividend override"
                                  onClick={commitEdit}
                                  className="w-6 h-6 rounded-md bg-[#186F50] text-white inline-flex items-center justify-center hover:opacity-90"
                                >
                                  <Check className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Cancel edit"
                                  onClick={() => {
                                    setEditingRowId(null);
                                    setEditingSymbol(null);
                                  }}
                                  className="w-6 h-6 rounded-md border border-[#E6E6E3] dark:border-[#303030] inline-flex items-center justify-center"
                                >
                                  <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                title={`Edit indicative yield and schedule for ${ev.symbol}`}
                                onClick={() => startEdit(ev.id, ev.symbol, ev.annualYieldPct, ev.frequency)}
                                className="inline-flex items-center gap-1 text-[#171717] dark:text-[#F5F5F5] hover:text-[#8E744B] dark:hover:text-[#D5BE97] transition-colors"
                              >
                                <span>{ev.annualYieldPct.toFixed(2)}%</span>
                                <Pencil className="w-2.5 h-2.5 opacity-55" aria-hidden="true" />
                              </button>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                            {formatCentsExact(ev.perShareCents, currency)}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] whitespace-nowrap">
                            +{formatCentsExact(ev.amountCents, currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
        Projected payouts use indicative annual yields and typical distribution schedules. Click any yield percentage to customize an asset&apos;s rate or payout cadence.
      </p>
    </section>
  );
}
