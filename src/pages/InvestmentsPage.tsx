import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  Minus,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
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
import { apiClient, ApiError } from '../api/client';
import { wsService } from '../api/websocket';
import type { InvestmentHolding, WatchlistItem } from '../types';
import { formatCentsExact, parseCurrencyToCents, resolveCurrencyLocale } from '../utils/finance';
import {
  buildHoldingPnlBars,
  computePortfolioPerformanceMetrics,
  filterPerformanceTimeframe,
  sortHoldings,
  type HoldingSortKey,
  type PerformanceTimeframe,
  type SortDirection,
} from '../utils/portfolioMetrics';
import {
  BASE_LEDGER_CURRENCY,
  convertHoldingsForDisplay,
} from '../utils/currencyConversion';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { PageHeader } from '../components/DesignPrimitives';
import { CardGridSkeleton } from '../components/Skeletons';
import { LiquidTabs, ReactionDock, type ReactionType } from '../components/OpticalGlass';
import { useScrollRestoration, useSessionState } from '../hooks/usePreservedListState';
import { useDebounce } from '../hooks/usePerceivedPerf';
import { DisabledHint, FieldLabel } from '../components/FormPrimitives';
import { AppSelect } from '../components/AppSelect';
import { PortfolioAssetAllocationPanel } from '../components/PortfolioAssetAllocationPanel';
import { PortfolioAiDrawer } from '../components/PortfolioAiDrawer';
import { DividendCalendarPanel } from '../components/DividendCalendarPanel';
import { PortfolioRiskWidget } from '../components/PortfolioRiskWidget';
import { MacroVarStressModule } from '../components/MacroVarStressModule';
import { PortfolioStressTestPanel } from '../components/PortfolioStressTestPanel';
import { RiskAlertsPanel } from '../components/RiskAlertsPanel';

interface InvestmentsPayload {
  summary: {
    total_value_cents: number;
    total_cost_cents: number;
    unrealised_pnl_cents: number;
    return_pct: number;
    is_demo_data: boolean;
  };
  holdings: InvestmentHolding[];
  allocation: Array<{ category: string; value_cents: number; percentage: number }>;
  watchlist: WatchlistItem[];
  historical_performance: Array<{ month: string; portfolio: number; benchmark: number }>;
}

const CATEGORY_LABELS: Record<string, string> = {
  equities: 'Equities',
  mutual_funds: 'Mutual Funds',
  etfs: 'ETFs',
  bonds: 'Bonds',
  fixed_income: 'Fixed Income',
  other: 'Other Assets',
};

const TIMEFRAMES: PerformanceTimeframe[] = ['3M', '6M', '1Y', 'ALL'];

export function InvestmentsPage() {
  const [data, setData] = useState<InvestmentsPayload | null>(null);
  const [activeCat, setActiveCat] = useSessionState<string>('investments.cat', 'all');
  const [timeframe, setTimeframe] = useState<PerformanceTimeframe>('6M');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 140);
  const [sortKey, setSortKey] = useState<HoldingSortKey>('value');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  // Add / Edit Position Modal & AI Drawer state
  const [modalOpen, setModalOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [editingHolding, setEditingHolding] = useState<InvestmentHolding | null>(null);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<InvestmentHolding['category']>('etfs');
  const [quantity, setQuantity] = useState('100');
  const [costInput, setCostInput] = useState('250.00');
  const [priceInput, setPriceInput] = useState('275.00');
  const [dayChangeInput, setDayChangeInput] = useState('0');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [watchlistReactions, setWatchlistReactions] = useState<Record<string, Set<ReactionType>>>({});
  const { currency, rateFromBase, convertCents } = useCurrency();
  const { resolvedTheme } = useTheme();
  const { pushToast } = useToast();
  const isDark = resolvedTheme === 'dark';
  const locale = useMemo(() => resolveCurrencyLocale(currency), [currency]);

  useScrollRestoration('investments', Boolean(data));

  const loadWatchlistReactions = useCallback(async () => {
    try {
      const res = await apiClient.get<{
        reactions: Array<{ target_id: string; reaction: ReactionType }>;
      }>('/reactions?target_type=watchlist');
      const nextMap: Record<string, Set<ReactionType>> = {};
      for (const row of res.reactions) {
        if (!nextMap[row.target_id]) nextMap[row.target_id] = new Set<ReactionType>();
        nextMap[row.target_id].add(row.reaction);
      }
      setWatchlistReactions(nextMap);
    } catch {
      // Non-blocking
    }
  }, []);

  const load = useCallback(
    async (bypassCache = false) => {
      try {
        if (bypassCache) {
          apiClient.invalidatePrefix('/investments');
        }
        const res = await apiClient.get<InvestmentsPayload>('/investments');
        setData(res);
      } catch {
        pushToast({ title: 'Unable to load portfolio', variant: 'error' });
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void load(false);
    void loadWatchlistReactions();
    const unsubWs = wsService.subscribe('investment.updated', () => void load(true));
    const onLedgerUpdate = () => void load(true);
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => {
      unsubWs();
      window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
    };
  }, [load, loadWatchlistReactions]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        setModalOpen(false);
        setEditingHolding(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, saving]);

  const openAddModal = () => {
    setEditingHolding(null);
    setSymbol('');
    setName('');
    setCategory('etfs');
    setQuantity('100');
    setCostInput('250.00');
    setPriceInput('275.00');
    setDayChangeInput('0');
    setModalOpen(true);
  };

  const openEditModal = (h: InvestmentHolding) => {
    const raw = data?.holdings.find((item) => item.id === h.id) ?? h;
    setEditingHolding(raw);
    setSymbol(raw.symbol);
    setName(raw.name);
    setCategory(raw.category);
    setQuantity(String(raw.quantity));
    setCostInput((raw.avg_cost_cents / 100).toFixed(2));
    setPriceInput((raw.current_price_cents / 100).toFixed(2));
    setDayChangeInput(String(raw.day_change_pct ?? 0));
    setModalOpen(true);
  };

  const handleSavePosition = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const payload = {
      symbol: symbol.trim().toUpperCase(),
      name: name.trim(),
      category,
      quantity: Number(quantity),
      avg_cost_cents: parseCurrencyToCents(costInput),
      current_price_cents: parseCurrencyToCents(priceInput),
      ...(editingHolding ? { day_change_pct: Number(dayChangeInput) || 0 } : {}),
    };
    try {
      if (editingHolding) {
        await apiClient.put(`/investments/${editingHolding.id}`, payload);
        pushToast({ title: 'Position updated', description: `${payload.symbol} mark and allocation updated.` });
      } else {
        await apiClient.post('/investments', payload);
        pushToast({ title: 'Position added', description: `${payload.symbol} added to your portfolio.` });
      }
      setModalOpen(false);
      setEditingHolding(null);
      await load(true);
    } catch (err) {
      pushToast({
        title: editingHolding ? 'Unable to update position' : 'Unable to add position',
        description: err instanceof ApiError ? err.detail : 'Check position inputs.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteHolding = async (holding: InvestmentHolding) => {
    const rawHolding = data?.holdings.find((item) => item.id === holding.id) ?? holding;
    setDeletingId(rawHolding.id);
    // Optimistically remove from current list for immediate response
    const previousData = data;
    if (data) {
      setData({
        ...data,
        holdings: data.holdings.filter((h) => h.id !== rawHolding.id),
      });
    }
    try {
      await apiClient.delete(`/investments/${rawHolding.id}`);
      await load(true);
      pushToast({
        title: `Removed ${rawHolding.symbol}`,
        description: 'Position removed from portfolio tracking.',
        action: {
          label: 'Undo',
          onClick: () => {
            void apiClient
              .post('/investments', {
                symbol: rawHolding.symbol,
                name: rawHolding.name,
                category: rawHolding.category,
                quantity: rawHolding.quantity,
                avg_cost_cents: rawHolding.avg_cost_cents,
                current_price_cents: rawHolding.current_price_cents,
              })
              .then(() => load(true))
              .catch(() => pushToast({ title: 'Could not restore position', variant: 'error' }));
          },
        },
      });
    } catch {
      if (previousData) setData(previousData);
      pushToast({ title: 'Could not remove position', variant: 'error' });
    } finally {
      setDeletingId(null);
    }
  };

  const handleWatchlistReaction = async (
    targetType: 'ai_message' | 'task' | 'notification' | 'watchlist',
    targetId: string,
    reaction: ReactionType
  ) => {
    const prevSet = new Set(watchlistReactions[targetId] || []);
    const nextSet = new Set(prevSet);
    if (nextSet.has(reaction)) nextSet.delete(reaction);
    else nextSet.add(reaction);

    setWatchlistReactions((prev) => ({ ...prev, [targetId]: nextSet }));
    try {
      await apiClient.post('/reactions', {
        target_type: targetType,
        target_id: targetId,
        reaction,
      });
    } catch {
      setWatchlistReactions((prev) => ({ ...prev, [targetId]: prevSet }));
      pushToast({ title: 'Could not update watchlist bookmark', variant: 'error' });
    }
  };

  const toggleSort = (key: HoldingSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'symbol' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (key: HoldingSortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 opacity-40" aria-hidden="true" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 opacity-90" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 opacity-90" aria-hidden="true" />
    );
  };

  const displayHoldings = useMemo(
    () => convertHoldingsForDisplay(data?.holdings ?? [], rateFromBase),
    [data?.holdings, rateFromBase]
  );

  const displaySummary = useMemo(
    () => ({
      total_value_cents: convertCents(data?.summary.total_value_cents ?? 0),
      total_cost_cents: convertCents(data?.summary.total_cost_cents ?? 0),
      unrealised_pnl_cents: convertCents(data?.summary.unrealised_pnl_cents ?? 0),
      return_pct: data?.summary.return_pct ?? 0,
    }),
    [data?.summary, convertCents]
  );

  const perfMetrics = useMemo(
    () => computePortfolioPerformanceMetrics(displayHoldings),
    [displayHoldings]
  );

  const timeframePerf = useMemo(
    () => filterPerformanceTimeframe(data?.historical_performance ?? [], timeframe),
    [data?.historical_performance, timeframe]
  );

  const perfChartData = useMemo(
    () =>
      timeframePerf.points.map((p) => ({
        month: p.month,
        portfolio: Math.round(convertCents(p.portfolio) / 100),
        benchmark: Math.round(convertCents(p.benchmark) / 100),
      })),
    [timeframePerf.points, convertCents]
  );

  const pnlBars = useMemo(
    () => buildHoldingPnlBars(displayHoldings, 8),
    [displayHoldings]
  );

  const visibleHoldings = useMemo(() => {
    const byCat =
      activeCat === 'all' ? displayHoldings : displayHoldings.filter((h) => h.category === activeCat);
    const q = debouncedSearch.trim().toLowerCase();
    const filtered = q
      ? byCat.filter(
          (h) =>
            h.symbol.toLowerCase().includes(q) ||
            h.name.toLowerCase().includes(q) ||
            (CATEGORY_LABELS[h.category] || '').toLowerCase().includes(q)
        )
      : byCat;
    return sortHoldings(filtered, sortKey, sortDir);
  }, [displayHoldings, activeCat, debouncedSearch, sortKey, sortDir]);

  if (!data) {
    return <CardGridSkeleton cards={4} />;
  }

  const formatCompactCurrency = (units: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(units);

  const positiveColor = isDark ? '#54C99A' : '#186F50';
  const negativeColor = isDark ? '#F07878' : '#B83232';

  return (
    <div className="space-y-6">
      <MotionSection>
        <PageHeader
          kicker="Capital Allocation"
          title="Investment Portfolio"
          subtitle="Portfolio tracking · Asset allocation, performance attribution, and live holdings"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="open-portfolio-ai-btn"
                onClick={() => setAiDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#A58A60]/55 dark:border-[#B69B70]/55 px-3.5 py-2 text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] hover:bg-[#A58A60]/10 dark:hover:bg-[#B69B70]/14 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#8E744B] dark:text-[#D5BE97]" aria-hidden="true" />
                <span>AI Risk Review</span>
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-2 text-xs font-semibold hover:opacity-90 transition-opacity btn-tactile"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Position</span>
              </button>
            </div>
          }
        />
      </MotionSection>

      {/* Primary Portfolio Performance KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MotionCard
          index={0}
          hoverLift
          className="relative overflow-hidden rounded-[18px] bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-5"
        >
          <div className="aurelis-accent-hairline h-[2px] w-full absolute top-0 left-0" aria-hidden="true" />
          <p className="text-xs text-[#A3A3A3]">Total Portfolio Value</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            {formatCentsExact(displaySummary.total_value_cents, currency)}
          </p>
          <p className="text-xs text-[#A3A3A3] mt-2 font-mono-num tabular-nums">
            Day change{' '}
            <span
              className={
                perfMetrics.weightedDayChangePct > 0
                  ? 'text-[#54C99A]'
                  : perfMetrics.weightedDayChangePct < 0
                    ? 'text-[#F07878]'
                    : 'text-[#D4D4D4]'
              }
            >
              {perfMetrics.weightedDayChangePct > 0 ? '+' : ''}
              {perfMetrics.weightedDayChangePct}%
            </span>
          </p>
        </MotionCard>

        <MotionCard
          index={1}
          hoverLift
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5"
        >
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Unrealised Gain / Loss</p>
          <p
            className={`text-2xl font-semibold font-mono-num tabular-nums mt-2 ${
              displaySummary.unrealised_pnl_cents > 0
                ? 'text-[#186F50] dark:text-[#54C99A]'
                : displaySummary.unrealised_pnl_cents < 0
                  ? 'text-[#B83232] dark:text-[#F07878]'
                  : 'text-[#171717] dark:text-[#F5F5F5]'
            }`}
          >
            {displaySummary.unrealised_pnl_cents > 0 ? '+' : ''}
            {formatCentsExact(displaySummary.unrealised_pnl_cents, currency)}
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-2 font-mono-num tabular-nums">
            Cost basis {formatCentsExact(displaySummary.total_cost_cents, currency)}
          </p>
        </MotionCard>

        <MotionCard
          index={2}
          hoverLift
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5"
        >
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Total Return &amp; Hit Rate</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2 flex items-center gap-1.5">
            <span>
              {data.summary.return_pct > 0 ? '+' : ''}
              {data.summary.return_pct}%
            </span>
            {data.summary.return_pct > 0 ? (
              <TrendingUp className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
            ) : data.summary.return_pct < 0 ? (
              <TrendingDown className="w-4 h-4 text-[#B83232] dark:text-[#F07878]" aria-hidden="true" />
            ) : (
              <Minus className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" aria-hidden="true" />
            )}
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-2 font-mono-num tabular-nums">
            {data.holdings.length === 0
              ? 'Add positions to track return'
              : `${perfMetrics.gainersCount} gaining · ${perfMetrics.losersCount} declining (${perfMetrics.winRatePct}% win)`}
          </p>
        </MotionCard>

        <MotionCard
          index={3}
          hoverLift
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5"
        >
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Diversification</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            {data.holdings.length > 0 ? `${perfMetrics.effectivePositions} eff.` : '—'}
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-2 truncate">
            {perfMetrics.topHolding
              ? `${perfMetrics.diversificationLabel} · Top ${perfMetrics.topHolding.symbol} ${perfMetrics.topHolding.weightPct}%`
              : `Across ${data.allocation.length} asset classes`}
          </p>
        </MotionCard>
      </div>

      {/* Performance Highlights Strip */}
      {data.holdings.length > 0 && (
        <MotionCard
          index={4}
          hoverLift
          aria-label="Portfolio performance highlights"
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-6 py-4 grid grid-cols-1 sm:grid-cols-3 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E6E3] dark:divide-[#2A2A2A]"
        >
          <div className="sm:pr-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Best Performer</p>
              <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                {perfMetrics.bestPerformer ? `${perfMetrics.bestPerformer.symbol} · ${perfMetrics.bestPerformer.name}` : '—'}
              </p>
            </div>
            {perfMetrics.bestPerformer && (
              <span className="text-sm font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] shrink-0">
                {perfMetrics.bestPerformer.returnPct >= 0 ? '+' : ''}
                {perfMetrics.bestPerformer.returnPct}%
              </span>
            )}
          </div>
          <div className="pt-3 sm:pt-0 sm:px-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Lagging Position</p>
              <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                {perfMetrics.worstPerformer ? `${perfMetrics.worstPerformer.symbol} · ${perfMetrics.worstPerformer.name}` : 'Single holding'}
              </p>
            </div>
            {perfMetrics.worstPerformer && (
              <span
                className={`text-sm font-semibold font-mono-num tabular-nums shrink-0 ${
                  perfMetrics.worstPerformer.returnPct >= 0
                    ? 'text-[#186F50] dark:text-[#54C99A]'
                    : 'text-[#B83232] dark:text-[#F07878]'
                }`}
              >
                {perfMetrics.worstPerformer.returnPct >= 0 ? '+' : ''}
                {perfMetrics.worstPerformer.returnPct}%
              </span>
            )}
          </div>
          <div className="pt-3 sm:pt-0 sm:pl-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Concentration Index (HHI)</p>
              <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                {perfMetrics.diversificationLabel}
              </p>
            </div>
            <span className="text-sm font-semibold font-mono-num tabular-nums text-[#8E744B] dark:text-[#B69B70] shrink-0">
              {perfMetrics.hhiScore.toLocaleString(locale)}
            </span>
          </div>
        </MotionCard>
      )}

      {/* Real-time Interactive Asset Allocation Breakdown */}
      <MotionSection>
        <PortfolioAssetAllocationPanel
          holdings={displayHoldings}
          currency={currency}
          selectedCategory={activeCat}
          onCategoryChange={setActiveCat}
          onAddPosition={openAddModal}
          onOpenAiAssistant={() => setAiDrawerOpen(true)}
        />
      </MotionSection>

      {/* Performance Trajectory & P&L Attribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <MotionCard
          index={4}
          className="lg:col-span-7 h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Portfolio Value vs Cost Basis</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num tabular-nums">
                {perfChartData.length === 0
                  ? 'Valuation trajectory across holdings'
                  : timeframePerf.startValueCents <= 0
                    ? (() => {
                        const firstActive = timeframePerf.points.find((p) => p.portfolio > 0);
                        return firstActive
                          ? `Tracking since ${firstActive.month} · Max drawdown ${timeframePerf.maxDrawdownPct}%`
                          : `${timeframe} window · No prior balances recorded`;
                      })()
                    : `${timeframe} change ${timeframePerf.periodChangePct >= 0 ? '+' : ''}${timeframePerf.periodChangePct}% · Max drawdown ${timeframePerf.maxDrawdownPct}%`}
              </p>
            </div>
            <div
              role="group"
              aria-label="Performance timeframe"
              className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
            >
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  aria-pressed={timeframe === tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors ${
                    timeframe === tf
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          {perfChartData.length === 0 ? (
            <div className="flex-1 min-h-[256px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
              <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">No portfolio valuation history yet</p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-sm">
                Add your first investment position to track market value against cost basis.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-[256px] w-full">
              <ResponsiveContainer width="100%" height="100%" debounce={60}>
                <AreaChart data={perfChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="auvrentaInvPerfGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={positiveColor} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={positiveColor} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)'}
                  />
                  <XAxis
                    dataKey="month"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={58}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                    tickFormatter={(v) => formatCompactCurrency(Number(v || 0))}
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
                  <Area
                    type="monotone"
                    dataKey="benchmark"
                    name="Cost Basis"
                    stroke={isDark ? '#929292' : '#858585'}
                    strokeDasharray="4 4"
                    fill="none"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="portfolio"
                    name="Portfolio"
                    stroke={positiveColor}
                    fill="url(#auvrentaInvPerfGrad)"
                    strokeWidth={2.4}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </MotionCard>

        <MotionCard
          index={5}
          className="lg:col-span-5 h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-4"
        >
          <div>
            <h2 className="text-base font-semibold tracking-[-0.015em]">Unrealised P&amp;L by Holding</h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
              Top contributors and detractors relative to cost basis
            </p>
          </div>
          {pnlBars.length === 0 ? (
            <div className="flex-1 min-h-[256px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
              <p className="text-sm font-medium">No positions to attribute</p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
                Performance attribution appears once holdings are recorded.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-[256px] w-full">
              <ResponsiveContainer width="100%" height="100%" debounce={60}>
                <BarChart data={pnlBars} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)'}
                  />
                  <XAxis
                    dataKey="symbol"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={58}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                    tickFormatter={(v) => formatCompactCurrency(Number(v || 0))}
                  />
                  <ReferenceLine y={0} stroke={isDark ? '#444444' : '#CCCCCC'} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const bar = payload[0].payload as (typeof pnlBars)[number];
                      return (
                        <div className="rounded-xl bg-[#171717] border border-[#303030] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)]">
                          <p className="font-semibold text-white">
                            {bar.symbol} · {bar.name}
                          </p>
                          <p
                            className={`font-mono-num tabular-nums mt-0.5 font-medium ${
                              bar.isGain ? 'text-[#54C99A]' : 'text-[#F07878]'
                            }`}
                          >
                            {bar.pnlCents >= 0 ? '+' : ''}
                            {formatCentsExact(bar.pnlCents, currency)} ({bar.returnPct >= 0 ? '+' : ''}
                            {bar.returnPct}%)
                          </p>
                          <p className="text-[11px] text-[#A3A3A3] mt-0.5">
                            Weight {bar.weightPct}% of portfolio
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="pnlUnits" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                    {pnlBars.map((entry) => (
                      <Cell key={entry.id} fill={entry.isGain ? positiveColor : negativeColor} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </MotionCard>
      </div>

      {/* Portfolio Risk Analytics: VaR, CVaR & Volatility */}
      <MotionSection>
        <PortfolioRiskWidget
          holdings={displayHoldings}
          historicalSeries={data.historical_performance}
          currency={currency}
        />
      </MotionSection>

      {/* Macroeconomic Shock VaR Stress Testing */}
      <MotionSection>
        <MacroVarStressModule holdings={displayHoldings} currency={currency} />
      </MotionSection>

      {/* Historical Market Crash Stress Testing */}
      <MotionSection>
        <PortfolioStressTestPanel holdings={displayHoldings} currency={currency} />
      </MotionSection>

      {/* Customizable Portfolio Drawdown & Liquidity Alert Thresholds */}
      <MotionSection>
        <RiskAlertsPanel defaultTab="portfolio" />
      </MotionSection>

      {/* Dividend & Coupon Payment Calendar */}
      <MotionSection>
        <DividendCalendarPanel holdings={displayHoldings} currency={currency} />
      </MotionSection>

      {/* Holdings Table + Watchlist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <MotionCard
          index={6}
          className="lg:col-span-8 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-base font-semibold tracking-[-0.015em]">Portfolio Holdings</h2>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[#858585] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search symbol or name..."
                aria-label="Search portfolio holdings"
                className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-[#8E744B]"
              />
            </div>
          </div>

          <LiquidTabs
            layoutId="investment-cat-tabs"
            size="sm"
            tabs={['all', 'equities', 'etfs', 'mutual_funds', 'bonds', 'fixed_income', 'other'].map((cat) => ({
              id: cat,
              label: cat === 'all' ? 'All' : CATEGORY_LABELS[cat],
            }))}
            value={activeCat}
            onChange={setActiveCat}
          />

          {visibleHoldings.length === 0 ? (
            <div className="py-10 text-center space-y-2.5">
              <p className="text-sm font-semibold">
                {data.holdings.length === 0
                  ? 'Add an investment to begin tracking your portfolio.'
                  : 'No holdings match your current filter'}
              </p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                {data.holdings.length === 0
                  ? 'Create a holding to evaluate asset allocation and unrealised P&L.'
                  : 'Clear the search box or switch back to All asset classes.'}
              </p>
              <div className="pt-1 flex items-center justify-center gap-2">
                {(activeCat !== 'all' || searchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCat('all');
                      setSearchQuery('');
                    }}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                  >
                    Reset filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={openAddModal}
                  className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium"
                >
                  Add Position
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                    <th className="py-2.5 pr-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('symbol')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                      >
                        Instrument {renderSortIcon('symbol')}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('weight')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                      >
                        Weight {renderSortIcon('weight')}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('shares')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                      >
                        Shares {renderSortIcon('shares')}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-medium text-right">Mark</th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('value')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                      >
                        Value {renderSortIcon('value')}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('pnl')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                      >
                        P&amp;L {renderSortIcon('pnl')}
                      </button>
                    </th>
                    <th className="py-2.5 pl-2 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
                  {visibleHoldings.map((h) => {
                    const weightPct =
                      perfMetrics.totalValueCents > 0
                        ? Math.round((h.market_value_cents / perfMetrics.totalValueCents) * 1000) / 10
                        : 0;
                    return (
                      <tr key={h.id} className="hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/50 transition-colors">
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">{h.symbol}</p>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate max-w-[180px]">
                            {h.name} · {CATEGORY_LABELS[h.category]}
                          </p>
                        </td>
                        <td className="py-3 px-2 text-right font-mono-num tabular-nums">
                          <span>{weightPct.toFixed(1)}%</span>
                          <div className="w-14 h-1 ml-auto mt-1 rounded-full bg-[#E6E6E3] dark:bg-[#2A2A2A] overflow-hidden">
                            <div
                              className="h-full bg-[#8E744B] dark:bg-[#B69B70]"
                              style={{ width: `${Math.min(100, weightPct)}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right font-mono-num tabular-nums">{h.quantity}</td>
                        <td className="py-3 px-2 text-right font-mono-num tabular-nums">
                          {formatCentsExact(h.current_price_cents, currency)}
                        </td>
                        <td className="py-3 px-2 text-right font-mono-num tabular-nums font-semibold">
                          {formatCentsExact(h.market_value_cents, currency)}
                        </td>
                        <td
                          className={`py-3 px-2 text-right font-mono-num tabular-nums font-medium whitespace-nowrap ${
                            h.unrealised_pnl_cents >= 0
                              ? 'text-[#186F50] dark:text-[#54C99A]'
                              : 'text-[#B83232] dark:text-[#F07878]'
                          }`}
                        >
                          {h.unrealised_pnl_cents >= 0 ? '+' : ''}
                          {formatCentsExact(h.unrealised_pnl_cents, currency)} ({h.return_pct >= 0 ? '+' : ''}
                          {h.return_pct}%)
                        </td>
                        <td className="py-3 pl-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(h)}
                              aria-label={`Edit ${h.symbol}`}
                              className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white hover:bg-[#E6E6E3]/60 dark:hover:bg-[#303030] transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === h.id}
                              onClick={() => void handleDeleteHolding(h)}
                              aria-label={`Remove ${h.symbol}`}
                              className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#B83232] dark:hover:text-[#F07878] hover:bg-[#B83232]/10 transition-colors disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </MotionCard>

        <MotionCard
          index={7}
          className="lg:col-span-4 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold tracking-[-0.015em]">Watchlist</h2>
            <Eye className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" aria-hidden="true" />
          </div>
          {data.watchlist.length === 0 ? (
            <div className="py-10 text-center space-y-1.5 flex flex-col items-center justify-center">
              <p className="text-sm font-medium">No watchlist symbols yet</p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Tracked instruments and market marks will appear here once added.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
              {data.watchlist.map((w) => (
                <div key={w.id} className="py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{w.symbol}</p>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] truncate">{w.name}</p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <ReactionDock
                      targetType="watchlist"
                      targetId={String(w.id)}
                      activeReactions={watchlistReactions[String(w.id)] || new Set()}
                      onToggle={handleWatchlistReaction}
                      options={['bookmark']}
                      compact
                    />
                    <div className="text-right">
                      <p className="text-sm font-mono-num tabular-nums font-medium">
                        {formatCentsExact(convertCents(w.price_cents), currency)}
                      </p>
                      <p
                        className={`text-xs font-mono-num tabular-nums ${
                          w.change_pct >= 0 ? 'text-[#186F50] dark:text-[#54C99A]' : 'text-[#B83232] dark:text-[#F07878]'
                        }`}
                      >
                        {w.change_pct >= 0 ? '+' : ''}
                        {w.change_pct}%
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </MotionCard>
      </div>

      {/* Add / Edit Position Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setModalOpen(false)}
              className="fixed inset-0 bg-black/45"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 6 }}
              transition={{ duration: 0.16 }}
              role="dialog"
              aria-modal="true"
              aria-label={editingHolding ? `Edit ${editingHolding.symbol}` : 'Add investment position'}
              className="relative z-10 w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">
                  {editingHolding ? `Edit ${editingHolding.symbol}` : 'Add Position'}
                </h2>
                <button type="button" onClick={() => setModalOpen(false)} aria-label="Close">
                  <X className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
                </button>
              </div>
              <form noValidate onSubmit={handleSavePosition} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="inv-sym" required>
                      Symbol
                    </FieldLabel>
                    <input
                      id="inv-sym"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value)}
                      placeholder="QQQ"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm uppercase"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-cat" required>
                      Class
                    </FieldLabel>
                    <AppSelect
                      id="inv-cat"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as InvestmentHolding['category'])}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="etfs">ETFs</option>
                      <option value="equities">Equities</option>
                      <option value="mutual_funds">Mutual Funds</option>
                      <option value="bonds">Bonds</option>
                      <option value="fixed_income">Fixed Income</option>
                      <option value="other">Other</option>
                    </AppSelect>
                  </div>
                </div>
                <div>
                  <FieldLabel htmlFor="inv-name" required>
                    Instrument Name
                  </FieldLabel>
                  <input
                    id="inv-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Invesco QQQ Trust"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                  />
                </div>
                <div className={`grid ${editingHolding ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'} gap-3`}>
                  <div>
                    <FieldLabel htmlFor="inv-qty" required>
                      Quantity
                    </FieldLabel>
                    <input
                      id="inv-qty"
                      type="number"
                      step="any"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-cost" required>
                      Avg Cost ({BASE_LEDGER_CURRENCY})
                    </FieldLabel>
                    <input
                      id="inv-cost"
                      value={costInput}
                      onChange={(e) => setCostInput(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-price" required>
                      Mark Price ({BASE_LEDGER_CURRENCY})
                    </FieldLabel>
                    <input
                      id="inv-price"
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                  {editingHolding && (
                    <div>
                      <FieldLabel htmlFor="inv-daychg">Day %</FieldLabel>
                      <input
                        id="inv-daychg"
                        type="number"
                        step="0.01"
                        value={dayChangeInput}
                        onChange={(e) => setDayChangeInput(e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                  )}
                </div>
                <div className="pt-2 space-y-2">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-xl px-4 py-2 text-xs border border-[#E6E6E3] dark:border-[#303030]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={
                        saving ||
                        !symbol.trim() ||
                        !name.trim() ||
                        Number(quantity) <= 0 ||
                        parseCurrencyToCents(priceInput) <= 0
                      }
                      className="rounded-xl px-5 py-2 text-xs font-medium bg-[#171717] text-white dark:bg-white dark:text-[#171717] disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : editingHolding ? 'Update Position' : 'Save Position'}
                    </button>
                  </div>
                  <DisabledHint
                    reason={
                      !symbol.trim() || !name.trim()
                        ? 'Enter ticker symbol and instrument name to save this position.'
                        : Number(quantity) <= 0 || parseCurrencyToCents(priceInput) <= 0
                          ? 'Quantity and mark price must be greater than 0.'
                          : null
                    }
                    className="justify-end w-full"
                  />
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <PortfolioAiDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        portfolioVersion={data?.holdings.length ?? 0}
      />
    </div>
  );
}
