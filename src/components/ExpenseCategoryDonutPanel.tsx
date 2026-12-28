import React, { useMemo, useState } from 'react';
import { ArrowUpRight, PieChart as PieChartIcon, TrendingDown, TrendingUp } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { formatCents, formatCentsExact } from '../utils/finance';
import {
  buildExpenseDonutModel,
  type ExpenseDonutSlice,
  type RawExpenseCategory,
} from '../utils/expenseDonut';

interface ExpenseCategoryDonutPanelProps {
  monthlyCategories: RawExpenseCategory[];
  monthlyDeltaPct?: number;
  activeRangeCategories?: RawExpenseCategory[];
  activeRangeDays: number;
  currency: string;
  span: number;
  isDark: boolean;
  onNavigateTransactions: () => void;
}

interface ChartDatum {
  name: string;
  value: number;
  percentage: number;
  formattedShare: string;
  fill: string;
  isOtherGroup?: boolean;
  groupedCategories?: string[];
}

function getRangeShortLabel(days: number): string {
  if (days === 7) return '7D';
  if (days === 30) return '30D';
  if (days === 90) return '90D';
  if (days === 365) return '12M';
  return `${days}D`;
}

function ExpenseDonutTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
  currency: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div
      data-testid="expense-donut-tooltip"
      className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] shadow-[0_12px_32px_rgba(0,0,0,0.35)]"
    >
      <div className="flex items-center gap-2">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: item.fill }}
          aria-hidden="true"
        />
        <span className="font-semibold text-[#F5F5F5]">{item.name}</span>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-4 font-mono-num">
        <span className="font-semibold text-white">
          {formatCentsExact(item.value, currency)}
        </span>
        <span className="text-[11px] text-[#A3A3A3]">{item.formattedShare}</span>
      </div>
      {item.isOtherGroup && item.groupedCategories && item.groupedCategories.length > 0 && (
        <p className="mt-1 max-w-[190px] truncate text-[10px] text-[#A3A3A3]">
          Includes {item.groupedCategories.join(', ')}
        </p>
      )}
    </div>
  );
}

export function ExpenseCategoryDonutPanel({
  monthlyCategories,
  monthlyDeltaPct,
  activeRangeCategories,
  activeRangeDays,
  currency,
  span,
  isDark,
  onNavigateTransactions,
}: ExpenseCategoryDonutPanelProps) {
  const [periodMode, setPeriodMode] = useState<'monthly' | 'active'>('monthly');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const effectiveMode = activeRangeDays === 30 ? 'monthly' : periodMode;
  const sourceCategories =
    effectiveMode === 'active' && activeRangeCategories
      ? activeRangeCategories
      : monthlyCategories;

  const model = useMemo(() => buildExpenseDonutModel(sourceCategories, 5), [sourceCategories]);

  const chartData: ChartDatum[] = useMemo(
    () =>
      model.slices.map((slice: ExpenseDonutSlice) => ({
        name: slice.category,
        value: slice.amountCents,
        percentage: slice.percentage,
        formattedShare: slice.formattedShare,
        fill: isDark ? slice.darkColor : slice.lightColor,
        isOtherGroup: slice.isOtherGroup,
        groupedCategories: slice.groupedCategories,
      })),
    [model.slices, isDark]
  );

  const activeDatum =
    activeIndex !== null && activeIndex >= 0 && activeIndex < chartData.length
      ? chartData[activeIndex]
      : null;

  const periodLabel =
    effectiveMode === 'monthly'
      ? 'Last 30 days'
      : `Last ${getRangeShortLabel(activeRangeDays)}`;

  const showDelta =
    effectiveMode === 'monthly' &&
    typeof monthlyDeltaPct === 'number' &&
    Number.isFinite(monthlyDeltaPct) &&
    model.totalCents > 0;
  const deltaUp = (monthlyDeltaPct ?? 0) > 0;

  return (
    <div
      data-testid="monthly-expense-donut-card"
      className="h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between gap-4"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
              Monthly Expenses by Category
            </h2>
            {showDelta && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold font-mono-num tabular-nums ${
                  deltaUp
                    ? 'bg-[#B83232]/10 text-[#B83232] dark:bg-[#F07878]/12 dark:text-[#F07878]'
                    : 'bg-[#186F50]/10 text-[#186F50] dark:bg-[#54C99A]/12 dark:text-[#54C99A]'
                }`}
                title="Change vs previous 30-day period"
              >
                {deltaUp ? (
                  <TrendingUp className="w-2.5 h-2.5" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-2.5 h-2.5" aria-hidden="true" />
                )}
                <span>
                  {deltaUp ? '+' : ''}
                  {monthlyDeltaPct!.toFixed(1)}%
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
            {periodLabel}
            {model.categoryCount > 0
              ? ` · ${model.categoryCount} ${model.categoryCount === 1 ? 'category' : 'categories'}`
              : ' · Outflow allocation'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 pt-0.5">
          {activeRangeDays !== 30 && (
            <div
              role="group"
              aria-label="Expense donut timeframe"
              className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
            >
              <button
                type="button"
                aria-pressed={effectiveMode === 'monthly'}
                onClick={() => {
                  setActiveIndex(null);
                  setPeriodMode('monthly');
                }}
                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors ${
                  effectiveMode === 'monthly'
                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                    : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                30D
              </button>
              <button
                type="button"
                aria-pressed={effectiveMode === 'active'}
                onClick={() => {
                  setActiveIndex(null);
                  setPeriodMode('active');
                }}
                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors ${
                  effectiveMode === 'active'
                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                    : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                {getRangeShortLabel(activeRangeDays)}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onNavigateTransactions}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4"
          >
            <span>Ledger</span>
            <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Content */}
      {chartData.length === 0 ? (
        <div
          data-testid="monthly-expense-empty"
          className="min-h-[210px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6 py-6"
        >
          <div className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] mb-2.5">
            <PieChartIcon className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
            No expenses recorded for {periodLabel.toLowerCase()}
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-xs leading-relaxed">
            Log categorized outflows like Housing, Investments, or Subscriptions to track your monthly spending mix.
          </p>
          <button
            type="button"
            onClick={onNavigateTransactions}
            className="mt-3 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity"
          >
            Record Expense
          </button>
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 ${
            span >= 5 ? 'sm:grid-cols-12' : ''
          } items-center ${span >= 10 ? 'gap-6 lg:gap-8' : 'gap-4'}`}
        >
          {/* Recharts Donut */}
          <div
            data-testid="monthly-expense-donut"
            className={`${span >= 5 ? 'sm:col-span-5' : ''} relative h-[212px] w-full`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={84}
                  paddingAngle={3}
                  cornerRadius={4}
                  stroke="none"
                  isAnimationActive={false}
                  onMouseEnter={(_, idx) => setActiveIndex(idx)}
                  onMouseLeave={() => setActiveIndex(null)}
                >
                  {chartData.map((entry, idx) => {
                    const dimmed = activeIndex !== null && activeIndex !== idx;
                    return (
                      <Cell
                        key={entry.name}
                        fill={entry.fill}
                        fillOpacity={dimmed ? 0.35 : 1}
                        className="cursor-pointer transition-opacity duration-150 outline-none"
                      />
                    );
                  })}
                </Pie>
                <Tooltip
                  content={<ExpenseDonutTooltip currency={currency} />}
                  wrapperStyle={{ zIndex: 30, outline: 'none' }}
                />
              </PieChart>
            </ResponsiveContainer>

            {/* Center Donut Summary Readout */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
              <span className="max-w-[96px] truncate text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                {activeDatum ? activeDatum.name : effectiveMode === 'monthly' ? '30D Spend' : `${getRangeShortLabel(activeRangeDays)} Spend`}
              </span>
              <span
                data-testid="monthly-expense-total"
                className="mt-0.5 text-sm sm:text-[15px] font-bold font-mono-num tracking-tight text-[#171717] dark:text-[#F5F5F5]"
              >
                {formatCents(activeDatum ? activeDatum.value : model.totalCents, currency, true)}
              </span>
              <span className="text-[10px] font-mono-num font-medium text-[#8E744B] dark:text-[#B69B70]">
                {activeDatum
                  ? `${activeDatum.formattedShare} share`
                  : `${model.slices.length} ${model.slices.length === 1 ? 'slice' : 'slices'}`}
              </span>
            </div>
          </div>

          {/* Category Breakdown Legend */}
          <div className={`${span >= 5 ? 'sm:col-span-7' : ''} space-y-2`}>
            {chartData.map((item, idx) => {
              const isHighlighted = activeIndex === idx;
              const isDimmed = activeIndex !== null && activeIndex !== idx;
              return (
                <button
                  key={item.name}
                  type="button"
                  data-testid={`expense-category-row-${idx}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(idx)}
                  onBlur={() => setActiveIndex(null)}
                  onClick={onNavigateTransactions}
                  className={`w-full text-left rounded-xl px-2.5 py-2 transition-all border ${
                    isHighlighted
                      ? 'bg-[#F5F5F3] dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030]'
                      : 'border-transparent hover:bg-[#F5F5F3]/75 dark:hover:bg-[#222222]/60'
                  } ${isDimmed ? 'opacity-55' : 'opacity-100'}`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 min-w-0 font-medium text-[#171717] dark:text-[#F5F5F5]">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.fill }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.name}</span>
                      {item.isOtherGroup && item.groupedCategories && item.groupedCategories.length > 0 && (
                        <span className="hidden xl:inline truncate text-[10px] font-normal text-[#636363] dark:text-[#A3A3A3]">
                          ({item.groupedCategories.length} categories)
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-2.5 shrink-0 font-mono-num">
                      <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                        {item.formattedShare}
                      </span>
                      <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {formatCentsExact(item.value, currency)}
                      </span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 w-full rounded-full bg-[#E9E9E5] dark:bg-[#2A2A2A] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(4, Math.min(100, item.percentage))}%`,
                        backgroundColor: item.fill,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
