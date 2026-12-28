import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  BarChart3,
  Eye,
  EyeOff,
  PieChart as PieChartIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { wsService } from '../api/websocket';
import { useTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { convertHoldingsForDisplay } from '../utils/currencyConversion';
import type { InvestmentHolding } from '../types';
import { formatCents, formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import {
  computePortfolioAllocation,
  PORTFOLIO_CATEGORIES,
  PORTFOLIO_CATEGORY_META,
  sortAllocationSlices,
  type AllocationSortKey,
  type PortfolioAllocationSlice,
} from '../utils/portfolioAllocation';
import { AppSelect } from './AppSelect';

interface InvestmentsApiSnapshot {
  holdings: InvestmentHolding[];
}

interface PortfolioAssetAllocationPanelProps {
  currency: string;
  holdings?: InvestmentHolding[];
  selectedCategory?: string;
  onCategoryChange?: (category: string) => void;
  onAddPosition?: () => void;
  onOpenAiAssistant?: () => void;
  manageLinkHref?: string;
  className?: string;
}

type ChartMode = 'donut' | 'bars';

function AllocationTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: Array<{ payload: PortfolioAllocationSlice }>;
  currency: string;
}) {
  if (!active || !payload?.length) return null;
  const slice = payload[0]?.payload;
  if (!slice) return null;
  const pnlPos = slice.pnlCents >= 0;

  return (
    <div
      data-testid="portfolio-allocation-tooltip"
      className="min-w-[215px] rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)]"
    >
      <div className="flex items-center justify-between gap-4 pb-2 border-b border-white/10">
        <div className="min-w-0">
          <p className="font-semibold text-white truncate">{slice.label}</p>
          <p className="text-[10px] text-[#A3A3A3] truncate">{slice.subtitle}</p>
        </div>
        <span className="font-mono-num text-[11px] font-semibold text-[#B69B70] shrink-0">
          {slice.sharePct.toFixed(1)}%
        </span>
      </div>

      <div className="mt-2 space-y-1 font-mono-num tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#A3A3A3] font-sans">Market Value</span>
          <span className="font-semibold text-white">{formatCentsExact(slice.valueCents, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#A3A3A3] font-sans">Cost Basis</span>
          <span className="text-[#D4D4D4]">{formatCentsExact(slice.costCents, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-white/10">
          <span className="text-[#A3A3A3] font-sans">Unrealised P&amp;L</span>
          <span className={`font-semibold ${pnlPos ? 'text-[#54C99A]' : 'text-[#F07878]'}`}>
            {pnlPos ? '+' : ''}
            {formatCentsExact(slice.pnlCents, currency)} ({slice.returnPct >= 0 ? '+' : ''}
            {slice.returnPct.toFixed(1)}%)
          </span>
        </div>
      </div>
    </div>
  );
}

export function PortfolioAssetAllocationPanel({
  currency,
  holdings: externalHoldings,
  selectedCategory: controlledCategory,
  onCategoryChange,
  onAddPosition,
  onOpenAiAssistant,
  manageLinkHref,
  className = '',
}: PortfolioAssetAllocationPanelProps) {
  const { resolvedTheme } = useTheme();
  const { rateFromBase } = useCurrency();
  const isDark = resolvedTheme === 'dark';
  const locale = useMemo(() => resolveCurrencyLocale(currency), [currency]);

  const [fetchedHoldings, setFetchedHoldings] = useState<InvestmentHolding[]>([]);
  const [loading, setLoading] = useState(!externalHoldings);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date>(() => new Date());

  const [internalCategory, setInternalCategory] = useState<string>('all');
  const [excludedCategories, setExcludedCategories] = useState<string[]>([]);
  const [chartMode, setChartMode] = useState<ChartMode>('donut');
  const [sortBy, setSortBy] = useState<AllocationSortKey>('value');
  const [hoveredSliceId, setHoveredSliceId] = useState<string | null>(null);

  const selectedCategory = controlledCategory ?? internalCategory;
  const updateCategory = useCallback(
    (next: string) => {
      if (onCategoryChange) onCategoryChange(next);
      else setInternalCategory(next);
    },
    [onCategoryChange]
  );

  const loadHoldings = useCallback(
    async (silent = false) => {
      if (externalHoldings) {
        setLastUpdatedAt(new Date());
        return;
      }
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await apiClient.get<InvestmentsApiSnapshot>('/investments');
        setFetchedHoldings(res.holdings ?? []);
        setLastUpdatedAt(new Date());
      } catch {
        // Preserve prior state silently
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [externalHoldings]
  );

  useEffect(() => {
    void loadHoldings(false);
  }, [loadHoldings]);

  useEffect(() => {
    if (externalHoldings) {
      setLoading(false);
      setLastUpdatedAt(new Date());
    }
  }, [externalHoldings]);

  // Real-time subscription over WebSocket and workspace ledger updates
  useEffect(() => {
    const onLiveUpdate = () => {
      void loadHoldings(true);
    };
    const unsubInv = wsService.subscribe('investment.updated', onLiveUpdate);
    const unsubAcct = wsService.subscribe('account.balance_updated', onLiveUpdate);
    window.addEventListener('aurelis:ledger-updated', onLiveUpdate);
    return () => {
      unsubInv();
      unsubAcct();
      window.removeEventListener('aurelis:ledger-updated', onLiveUpdate);
    };
  }, [loadHoldings]);

  const activeHoldings = useMemo(
    () => externalHoldings ?? convertHoldingsForDisplay(fetchedHoldings, rateFromBase),
    [externalHoldings, fetchedHoldings, rateFromBase]
  );

  const allocation = useMemo(
    () =>
      computePortfolioAllocation({
        holdings: activeHoldings,
        selectedCategory,
        excludedCategories,
        isDark,
      }),
    [activeHoldings, selectedCategory, excludedCategories, isDark]
  );

  const sortedSlices = useMemo(
    () => sortAllocationSlices(allocation.chartSlices, sortBy),
    [allocation.chartSlices, sortBy]
  );

  const presentCategories = useMemo(
    () => allocation.categorySummaries.filter((c) => c.holdingsCount > 0),
    [allocation.categorySummaries]
  );

  const filterTabs = useMemo(() => {
    const presentSet = new Set(presentCategories.map((c) => c.category));
    const orderedCats = PORTFOLIO_CATEGORIES.filter((cat) => presentSet.has(cat));
    return [
      { id: 'all', label: 'All Classes', count: allocation.activeHoldingsCount },
      ...orderedCats.map((cat) => {
        const meta = PORTFOLIO_CATEGORY_META[cat];
        const summary = allocation.categorySummaries.find((s) => s.category === cat);
        return {
          id: cat,
          label: meta.label,
          count: summary?.holdingsCount ?? 0,
        };
      }),
    ];
  }, [presentCategories, allocation.activeHoldingsCount, allocation.categorySummaries]);

  const toggleExcludeCategory = (cat: string) => {
    setExcludedCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const resetAllFilters = () => {
    updateCategory('all');
    setExcludedCategories([]);
  };

  const hasFilters = selectedCategory !== 'all' || excludedCategories.length > 0;
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const lastSyncTime = useMemo(
    () =>
      lastUpdatedAt.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    [lastUpdatedAt]
  );

  return (
    <section
      data-testid="portfolio-asset-allocation-panel"
      aria-label="Real-time portfolio asset allocation breakdown"
      className={`rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-5 ${className}`}
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
              Portfolio Asset Allocation
            </h2>
            <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
              · Live sync {lastSyncTime}
            </span>
          </div>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            {selectedCategory === 'all'
              ? 'Real-time market valuation across asset classes — click a slice or filter category to inspect holdings.'
              : `Focused breakdown inside ${PORTFOLIO_CATEGORY_META[selectedCategory as keyof typeof PORTFOLIO_CATEGORY_META]?.label ?? selectedCategory} (${allocation.filteredShareOfPortfolioPct.toFixed(1)}% of portfolio).`}
          </p>
        </div>

        {/* Mode Switch, Sort Select, Refresh & Manage Link */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Allocation chart view"
            className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            <button
              type="button"
              data-testid="alloc-view-donut"
              aria-pressed={chartMode === 'donut'}
              onClick={() => setChartMode('donut')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                chartMode === 'donut'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <PieChartIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Breakdown</span>
            </button>
            <button
              type="button"
              data-testid="alloc-view-bars"
              aria-pressed={chartMode === 'bars'}
              onClick={() => setChartMode('bars')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                chartMode === 'bars'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Comparison</span>
            </button>
          </div>

          <AppSelect
            data-testid="alloc-sort-select"
            aria-label="Sort asset allocation breakdown"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as AllocationSortKey)}
            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]"
          >
            <option value="value">Sort: Weight</option>
            <option value="return">Sort: Return %</option>
            <option value="pnl">Sort: Unrealised P&amp;L</option>
          </AppSelect>

          {!externalHoldings && (
            <button
              type="button"
              aria-label="Refresh portfolio allocation"
              onClick={() => void loadHoldings(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Sync</span>
            </button>
          )}

          {onOpenAiAssistant && (
            <button
              type="button"
              data-testid="alloc-ai-review-btn"
              onClick={onOpenAiAssistant}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#222222] border border-[#A58A60]/55 dark:border-[#B69B70]/55 px-2.5 py-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:bg-[#A58A60]/10 dark:hover:bg-[#B69B70]/14 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#8E744B] dark:text-[#D5BE97]" aria-hidden="true" />
              <span>AI Review</span>
            </button>
          )}

          {manageLinkHref && (
            <Link
              to={manageLinkHref}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 px-1 whitespace-nowrap"
            >
              <span>Portfolio</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {/* Interactive Category Filter Toolbar */}
      {filterTabs.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
          <div
            role="group"
            aria-label="Filter allocation by asset class"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            {filterTabs.map((tab) => {
              const active = selectedCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`alloc-cat-filter-${tab.id}`}
                  aria-pressed={active}
                  onClick={() => updateCategory(active && tab.id !== 'all' ? 'all' : tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono-num text-[10px] ${
                      active ? 'opacity-75' : 'text-[#858585] dark:text-[#929292]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {hasFilters && (
            <button
              type="button"
              data-testid="alloc-reset-filters"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3 py-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          )}
        </div>
      )}

      {/* Filtered Summary Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            {hasFilters ? 'Filtered Valuation' : 'Total Portfolio'}
          </p>
          <p
            data-testid="alloc-filtered-value"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]"
          >
            {formatCentsExact(allocation.filteredValueCents, currency)}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
            {allocation.filteredHoldingsCount} {allocation.filteredHoldingsCount === 1 ? 'position' : 'positions'} ·{' '}
            {allocation.filteredShareOfPortfolioPct.toFixed(1)}% weight
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Cost Basis</p>
          <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
            {formatCentsExact(allocation.filteredCostCents, currency)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Invested capital</p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Unrealised P&amp;L</p>
          <p
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums ${
              allocation.filteredPnlCents > 0
                ? 'text-[#186F50] dark:text-[#54C99A]'
                : allocation.filteredPnlCents < 0
                  ? 'text-[#B83232] dark:text-[#F07878]'
                  : 'text-[#171717] dark:text-[#F5F5F5]'
            }`}
          >
            {allocation.filteredPnlCents > 0 ? '+' : ''}
            {formatCentsExact(allocation.filteredPnlCents, currency)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Mark vs average cost</p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Weighted Return</p>
          <p
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums ${
              allocation.filteredReturnPct > 0
                ? 'text-[#186F50] dark:text-[#54C99A]'
                : allocation.filteredReturnPct < 0
                  ? 'text-[#B83232] dark:text-[#F07878]'
                  : 'text-[#171717] dark:text-[#F5F5F5]'
            }`}
          >
            {allocation.filteredReturnPct > 0 ? '+' : ''}
            {allocation.filteredReturnPct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            Full portfolio: {formatCents(allocation.totalPortfolioValueCents, currency, true)}
          </p>
        </div>
      </div>

      {/* Main Content: Visualization + Interactive Legend Breakdown */}
      {loading && activeHoldings.length === 0 ? (
        <div className="h-[240px] rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
      ) : activeHoldings.length === 0 ? (
        <div
          data-testid="portfolio-allocation-empty"
          className="h-[220px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6"
        >
          <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">No investment holdings tracked yet</p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-sm">
            Add equities, ETFs, bonds, or fixed-income positions to inspect real-time portfolio weights.
          </p>
          {onAddPosition ? (
            <button
              type="button"
              onClick={onAddPosition}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Position</span>
            </button>
          ) : (
            <Link
              to="/investments"
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              <span>Open Investments</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      ) : sortedSlices.length === 0 ? (
        <div className="h-[220px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
          <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
            All matching asset classes are hidden
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
            Re-enable at least one category filter below to render allocation weights.
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="mt-3 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold"
          >
            Restore All Classes
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Interactive Recharts Canvas */}
          <div className="lg:col-span-5 h-[240px] w-full min-w-0 relative" data-testid="portfolio-allocation-chart">
            {chartMode === 'donut' ? (
              <>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={sortedSlices}
                      dataKey="valueCents"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={92}
                      paddingAngle={sortedSlices.length > 1 ? 2.5 : 0}
                      stroke="none"
                      isAnimationActive={false}
                      onMouseEnter={(_, index) => setHoveredSliceId(sortedSlices[index]?.id ?? null)}
                      onMouseLeave={() => setHoveredSliceId(null)}
                      onClick={(_, index) => {
                        const target = sortedSlices[index];
                        if (!target) return;
                        if (selectedCategory === 'all') {
                          updateCategory(target.category);
                        }
                      }}
                    >
                      {sortedSlices.map((slice) => {
                        const dimmed = hoveredSliceId !== null && hoveredSliceId !== slice.id;
                        return (
                          <Cell
                            key={slice.id}
                            fill={slice.color}
                            fillOpacity={dimmed ? 0.35 : 1}
                            className={selectedCategory === 'all' ? 'cursor-pointer transition-opacity' : ''}
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip content={<AllocationTooltip currency={currency} />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    {selectedCategory === 'all'
                      ? 'Active Mix'
                      : PORTFOLIO_CATEGORY_META[selectedCategory as keyof typeof PORTFOLIO_CATEGORY_META]?.shortLabel ??
                        selectedCategory}
                  </span>
                  <span className="text-sm font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                    {formatCents(allocation.filteredValueCents, currency, true)}
                  </span>
                </div>
              </>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={sortedSlices.map((s) => ({
                    ...s,
                    valueMajor: Math.round(s.valueCents / 100),
                    costMajor: Math.round(s.costCents / 100),
                  }))}
                  margin={{ top: 10, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: axisTickColor }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={54}
                    tick={{ fontSize: 11, fill: axisTickColor }}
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
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                    content={<AllocationTooltip currency={currency} />}
                  />
                  <Bar dataKey="costMajor" name="Cost Basis" fill={isDark ? '#444444' : '#D4D4CE'} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                  <Bar dataKey="valueMajor" name="Market Value" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false}>
                    {sortedSlices.map((slice) => (
                      <Cell key={`bar-${slice.id}`} fill={slice.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Interactive Allocation Ledger List */}
          <div className="lg:col-span-7 divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
            {selectedCategory === 'all'
              ? presentCategories.map((catSummary) => {
                  const isExcluded = catSummary.excluded;
                  const sliceMatch = sortedSlices.find((s) => s.category === catSummary.category);
                  const displayShare = isExcluded ? 0 : sliceMatch?.sharePct ?? catSummary.sharePct;

                  return (
                    <div
                      key={catSummary.category}
                      data-testid={`alloc-row-${catSummary.category}`}
                      onMouseEnter={() => !isExcluded && setHoveredSliceId(catSummary.category)}
                      onMouseLeave={() => setHoveredSliceId(null)}
                      className={`py-3 flex items-center justify-between gap-3 transition-opacity ${
                        isExcluded ? 'opacity-45' : 'opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => updateCategory(catSummary.category)}
                        className="min-w-0 flex-1 text-left group flex items-center gap-3"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: catSummary.color }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] group-hover:underline underline-offset-4 truncate">
                              {catSummary.label}
                            </span>
                            <span className="text-xs font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5] shrink-0">
                              {displayShare.toFixed(1)}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#F5F5F3] dark:bg-[#222222] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.min(100, Math.max(0, displayShare))}%`,
                                backgroundColor: catSummary.color,
                              }}
                            />
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                            <span>
                              {catSummary.holdingsCount} {catSummary.holdingsCount === 1 ? 'holding' : 'holdings'} ·{' '}
                              {formatCentsExact(catSummary.valueCents, currency)}
                            </span>
                            <span
                              className={`font-mono-num tabular-nums font-medium ${
                                catSummary.returnPct >= 0
                                  ? 'text-[#186F50] dark:text-[#54C99A]'
                                  : 'text-[#B83232] dark:text-[#F07878]'
                              }`}
                            >
                              {catSummary.returnPct >= 0 ? '+' : ''}
                              {catSummary.returnPct.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        data-testid={`alloc-toggle-${catSummary.category}`}
                        aria-label={`${isExcluded ? 'Include' : 'Exclude'} ${catSummary.label} in chart`}
                        aria-pressed={!isExcluded}
                        onClick={() => toggleExcludeCategory(catSummary.category)}
                        className="w-8 h-8 rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] flex items-center justify-center shrink-0 transition-colors"
                      >
                        {isExcluded ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })
              : sortedSlices.map((slice) => (
                  <div
                    key={slice.id}
                    data-testid={`alloc-holding-row-${slice.label}`}
                    onMouseEnter={() => setHoveredSliceId(slice.id)}
                    onMouseLeave={() => setHoveredSliceId(null)}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-3">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                            {slice.label} · <span className="font-normal text-[#636363] dark:text-[#A3A3A3]">{slice.subtitle}</span>
                          </span>
                          <span className="text-xs font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5] shrink-0">
                            {slice.sharePct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#F5F5F3] dark:bg-[#222222] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(0, slice.sharePct))}%`,
                              backgroundColor: slice.color,
                            }}
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          <span className="font-mono-num tabular-nums">
                            {formatCentsExact(slice.valueCents, currency)} ({slice.portfolioSharePct.toFixed(1)}% of total)
                          </span>
                          <span
                            className={`font-mono-num tabular-nums font-medium ${
                              slice.returnPct >= 0
                                ? 'text-[#186F50] dark:text-[#54C99A]'
                                : 'text-[#B83232] dark:text-[#F07878]'
                            }`}
                          >
                            {slice.returnPct >= 0 ? '+' : ''}
                            {slice.returnPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
          </div>
        </div>
      )}
    </section>
  );
}
