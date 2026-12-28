import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Search, ShieldAlert, X } from 'lucide-react';
import type { InvestmentHolding } from '../types';
import {
  VAR_CONFIDENCE_PRESETS,
  type HoldingRiskContribution,
  type PortfolioRiskSummary,
  type VarConfidence,
  type VarHorizonDays,
} from '../utils/portfolioRisk';
import { formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import { useTheme } from '../context/ThemeContext';

interface VarContributionModalProps {
  open: boolean;
  onClose: () => void;
  summary: PortfolioRiskSummary;
  contributions: HoldingRiskContribution[];
  confidence: VarConfidence;
  onConfidenceChange: (c: VarConfidence) => void;
  horizonDays: VarHorizonDays;
  onHorizonDaysChange: (h: VarHorizonDays) => void;
  currency: string;
  initialSelectedHoldingId?: number | null;
}

type SortKey = 'component_var' | 'risk_multiplier' | 'standalone_var' | 'volatility' | 'weight';

const CATEGORY_LABELS: Record<InvestmentHolding['category'], string> = {
  equities: 'Equities',
  etfs: 'ETFs',
  mutual_funds: 'Mutual Funds',
  bonds: 'Bonds',
  fixed_income: 'Fixed Income',
  other: 'Other',
};

const CONFIDENCE_OPTIONS: ReadonlyArray<VarConfidence> = VAR_CONFIDENCE_PRESETS.map((p) => p.value);
const HORIZON_OPTIONS: ReadonlyArray<{ value: VarHorizonDays; label: string }> = [
  { value: 1, label: '1D' },
  { value: 10, label: '10D' },
  { value: 21, label: '1M' },
];

export function VarContributionModal({
  open,
  onClose,
  summary,
  contributions,
  confidence,
  onConfidenceChange,
  horizonDays,
  onHorizonDaysChange,
  currency,
  initialSelectedHoldingId = null,
}: VarContributionModalProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('component_var');
  const [selectedHoldingId, setSelectedHoldingId] = useState<number | null>(
    initialSelectedHoldingId ?? contributions[0]?.holdingId ?? null
  );

  // Sync highlighted holding whenever modal opens with an explicit target
  useEffect(() => {
    if (!open) return;
    if (
      initialSelectedHoldingId !== null &&
      contributions.some((c) => c.holdingId === initialSelectedHoldingId)
    ) {
      setSelectedHoldingId(initialSelectedHoldingId);
    } else if (contributions.length > 0) {
      setSelectedHoldingId((prev) =>
        prev !== null && contributions.some((c) => c.holdingId === prev)
          ? prev
          : contributions[0].holdingId
      );
    }
  }, [open, initialSelectedHoldingId, contributions]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const horizonLabel = HORIZON_OPTIONS.find((h) => h.value === horizonDays)?.label ?? `${horizonDays}D`;
  const locale = resolveCurrencyLocale(currency);

  const formatCompact = (units: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: Math.abs(units) >= 1000 ? 1 : 0,
    }).format(units);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? contributions.filter(
          (c) =>
            c.symbol.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q) ||
            CATEGORY_LABELS[c.category].toLowerCase().includes(q)
        )
      : [...contributions];

    list.sort((a, b) => {
      switch (sortBy) {
        case 'standalone_var':
          return b.standaloneVarCents - a.standaloneVarCents;
        case 'risk_multiplier':
          return b.riskWeightMultiplier - a.riskWeightMultiplier;
        case 'volatility':
          return b.annualVolPct - a.annualVolPct;
        case 'weight':
          return b.weightPct - a.weightPct;
        case 'component_var':
        default:
          return b.componentVarCents - a.componentVarCents;
      }
    });
    return list;
  }, [contributions, searchQuery, sortBy]);

  const chartData = useMemo(
    () =>
      filteredAndSorted.map((c) => ({
        holdingId: c.holdingId,
        symbol: c.symbol,
        name: c.name,
        componentVarUnits: Math.round(c.componentVarCents / 100),
        standaloneVarUnits: Math.round(c.standaloneVarCents / 100),
        componentVarCents: c.componentVarCents,
        standaloneVarCents: c.standaloneVarCents,
        diversificationOffsetCents: c.diversificationOffsetCents,
        incrementalVarCents: c.incrementalVarCents,
        varSharePct: c.varSharePct,
        weightPct: c.weightPct,
        riskWeightMultiplier: c.riskWeightMultiplier,
      })),
    [filteredAndSorted]
  );

  const selectedAsset = useMemo(
    () =>
      contributions.find((c) => c.holdingId === selectedHoldingId) ??
      filteredAndSorted[0] ??
      contributions[0] ??
      null,
    [contributions, filteredAndSorted, selectedHoldingId]
  );

  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const componentColor = isDark ? '#F07878' : '#B83232';
  const standaloneColor = isDark ? '#E5A952' : '#B47B2B';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="var-drilldown-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <motion.div
            key="var-drilldown-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="var-drilldown-modal-title"
            data-testid="var-contribution-modal"
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[90vh] rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-[0_24px_64px_rgba(0,0,0,0.24)] flex flex-col overflow-hidden my-auto"
          >
            {/* Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-[#E6E6E3] dark:border-[#303030] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#8E744B] dark:text-[#D5BE97] shrink-0" aria-hidden="true" />
                  <h2
                    id="var-drilldown-modal-title"
                    className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]"
                  >
                    Asset Contribution to Total Portfolio VaR
                  </h2>
                </div>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num">
                  {confidence}% Confidence · {horizonLabel} Horizon · {summary.holdingsCount} Positions · Euler Component Decomposition ({currency})
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  role="group"
                  aria-label="Modal confidence level"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
                >
                  {CONFIDENCE_OPTIONS.map((c) => {
                    const active = confidence === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        data-testid={`var-modal-confidence-${c}`}
                        aria-pressed={active}
                        onClick={() => onConfidenceChange(c)}
                        className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors ${
                          active
                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                            : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                        }`}
                      >
                        {c}%
                      </button>
                    );
                  })}
                </div>

                <div
                  role="group"
                  aria-label="Modal time horizon"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
                >
                  {HORIZON_OPTIONS.map((opt) => {
                    const active = horizonDays === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`var-modal-horizon-${opt.label}`}
                        aria-pressed={active}
                        onClick={() => onHorizonDaysChange(opt.value)}
                        className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors ${
                          active
                            ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                            : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid="var-modal-close-btn"
                  onClick={onClose}
                  aria-label="Close VaR asset breakdown modal"
                  className="rounded-lg p-2 text-[#636363] hover:bg-[#F5F5F3] dark:text-[#A3A3A3] dark:hover:bg-[#2A2A2A] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
              {/* Top 4-Metric Decomposition Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-[#E6E6E3] dark:border-[#303030]">
                <div className="space-y-0.5">
                  <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Diversified Portfolio VaR
                  </p>
                  <p
                    data-testid="var-modal-total-var"
                    className="text-lg font-semibold font-mono-num tabular-nums text-[#B83232] dark:text-[#F07878]"
                  >
                    -{formatCentsExact(summary.varCents, currency)}
                  </p>
                  <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                    -{summary.varPct.toFixed(2)}% of {formatCentsExact(summary.totalValueCents, currency)}
                  </p>
                </div>

                <div className="space-y-0.5">
                  <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Undiversified Asset Sum
                  </p>
                  <p className="text-lg font-semibold font-mono-num tabular-nums text-[#B47B2B] dark:text-[#E5A952]">
                    -{formatCentsExact(summary.undiversifiedVarCents, currency)}
                  </p>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    Sum of standalone position VaRs
                  </p>
                </div>

                <div className="space-y-0.5">
                  <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Diversification Offset
                  </p>
                  <p className="text-lg font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A]">
                    +{formatCentsExact(summary.totalDiversificationOffsetCents, currency)}
                  </p>
                  <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                    -{summary.diversificationReductionPct.toFixed(1)}% correlation vol shield
                  </p>
                </div>

                <div className="space-y-0.5">
                  <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Dominant Tail Driver
                  </p>
                  <p className="text-lg font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                    {summary.topContributor ? summary.topContributor.symbol : '—'}
                  </p>
                  <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                    {summary.topContributor
                      ? `${summary.topContributor.varSharePct.toFixed(1)}% VaR · ${summary.topContributor.riskWeightMultiplier.toFixed(2)}× wt`
                      : 'No holdings'}
                  </p>
                </div>
              </div>

              {/* Component VaR vs Standalone VaR Comparative BarChart */}
              {chartData.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      Component VaR (Diversified Share) vs Standalone Position VaR
                    </span>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: componentColor }} aria-hidden="true" />
                        <span>Component VaR</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: standaloneColor }} aria-hidden="true" />
                        <span>Standalone VaR</span>
                      </span>
                    </div>
                  </div>

                  <div className="h-[210px] w-full" data-testid="var-modal-comparison-chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={chartData}
                        margin={{ top: 8, right: 12, left: 0, bottom: 2 }}
                        barGap={4}
                        barCategoryGap="24%"
                        onClick={(state) => {
                          const sym = state?.activeLabel;
                          const match = chartData.find((d) => d.symbol === sym);
                          if (match) setSelectedHoldingId(match.holdingId);
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                        <XAxis
                          dataKey="symbol"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: axisTickColor, fontWeight: 600 }}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          width={58}
                          padding={{ top: 12, bottom: 0 }}
                          domain={[0, 'auto']}
                          tick={{ fontSize: 11, fill: axisTickColor }}
                          tickFormatter={(v) => formatCompact(Number(v || 0))}
                        />
                        <Tooltip
                          cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const row = payload[0].payload as (typeof chartData)[number];
                            return (
                              <div className="min-w-[235px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-1.5">
                                <div className="border-b border-white/10 pb-1.5">
                                  <p className="font-semibold text-white">{row.symbol}</p>
                                  <p className="text-[10px] text-[#A3A3A3] truncate max-w-[215px]">{row.name}</p>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                                  <span className="text-[#F07878] font-sans">Component VaR</span>
                                  <span className="text-right font-semibold text-[#F07878]">
                                    -{formatCentsExact(row.componentVarCents, currency)} ({row.varSharePct.toFixed(1)}%)
                                  </span>
                                  <span className="text-[#E5A952] font-sans">Standalone VaR</span>
                                  <span className="text-right text-[#E5A952]">
                                    -{formatCentsExact(row.standaloneVarCents, currency)}
                                  </span>
                                  <span className="text-[#54C99A] font-sans">Div. Saved</span>
                                  <span className="text-right text-[#54C99A]">
                                    {row.diversificationOffsetCents >= 0 ? '+' : ''}
                                    {formatCentsExact(row.diversificationOffsetCents, currency)}
                                  </span>
                                  <span className="text-[#A3A3A3] font-sans">Incremental ΔVaR</span>
                                  <span className="text-right text-white">
                                    -{formatCentsExact(row.incrementalVarCents, currency)}
                                  </span>
                                </div>
                              </div>
                            );
                          }}
                        />
                        <Bar
                          dataKey="componentVarUnits"
                          name="Component VaR"
                          fill={componentColor}
                          radius={[5, 5, 0, 0]}
                          maxBarSize={26}
                          isAnimationActive={false}
                          className="cursor-pointer"
                        />
                        <Bar
                          dataKey="standaloneVarUnits"
                          name="Standalone VaR"
                          fill={standaloneColor}
                          radius={[5, 5, 0, 0]}
                          maxBarSize={26}
                          isAnimationActive={false}
                          className="cursor-pointer"
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Selected Position Deep-Dive Inspector */}
              {selectedAsset && (
                <div
                  data-testid="var-modal-selected-inspector"
                  className="border-y border-[#E6E6E3] dark:border-[#303030] py-4 space-y-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {selectedAsset.symbol} — {selectedAsset.name}
                      </span>
                      <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-2 font-mono-num">
                        {CATEGORY_LABELS[selectedAsset.category]} · {formatCentsExact(selectedAsset.marketValueCents, currency)} ({selectedAsset.weightPct.toFixed(1)}% weight)
                      </span>
                    </div>
                    <span className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                      {selectedAsset.annualVolPct.toFixed(1)}% σ · β {selectedAsset.beta.toFixed(2)} · {selectedAsset.riskWeightMultiplier.toFixed(2)}× risk-to-weight
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                    <div>
                      <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Component VaR ({selectedAsset.varSharePct.toFixed(1)}%)
                      </span>
                      <span className="font-semibold font-mono-num tabular-nums text-[#B83232] dark:text-[#F07878]">
                        -{formatCentsExact(selectedAsset.componentVarCents, currency)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Standalone {horizonLabel} VaR
                      </span>
                      <span className="font-semibold font-mono-num tabular-nums text-[#B47B2B] dark:text-[#E5A952]">
                        -{formatCentsExact(selectedAsset.standaloneVarCents, currency)} (-{selectedAsset.standaloneVarPct.toFixed(2)}%)
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Diversification Offset
                      </span>
                      <span className="font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A]">
                        {selectedAsset.diversificationOffsetCents >= 0 ? '+' : ''}
                        {formatCentsExact(selectedAsset.diversificationOffsetCents, currency)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Remove {selectedAsset.symbol} Impact (ΔVaR)
                      </span>
                      <span className="font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                        -{formatCentsExact(selectedAsset.incrementalVarCents, currency)}
                      </span>
                      <span className="block text-[10px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                        Marginal: -{selectedAsset.marginalVarPct.toFixed(2)}%
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Search & Sort Controls + Full Position Attribution Table */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="w-3.5 h-3.5 text-[#858585] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      data-testid="var-modal-search-input"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter ticker or asset class..."
                      aria-label="Filter holdings in VaR breakdown"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-8 pr-3 py-1.5 text-xs text-[#171717] dark:text-[#F5F5F5] focus:outline-none focus:border-[#8E744B]"
                    />
                  </div>

                  <div
                    role="group"
                    aria-label="Sort asset contributions by"
                    className="flex flex-wrap items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
                  >
                    {(
                      [
                        { id: 'component_var', label: 'Component VaR' },
                        { id: 'risk_multiplier', label: 'Risk / Wt ×' },
                        { id: 'standalone_var', label: 'Standalone' },
                        { id: 'volatility', label: 'Volatility' },
                        { id: 'weight', label: 'Weight' },
                      ] as const
                    ).map((opt) => {
                      const active = sortBy === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`var-modal-sort-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => setSortBy(opt.id)}
                          className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                              : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {filteredAndSorted.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                    No portfolio positions match &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                ) : (
                  <>
                    {/* Desktop Attribution Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                            <th className="py-2 pr-3 font-medium">Asset</th>
                            <th className="py-2 px-3 font-medium text-right">Weight</th>
                            <th className="py-2 px-3 font-medium text-right">Vol (σ) / β</th>
                            <th className="py-2 px-3 font-medium text-right">Standalone VaR</th>
                            <th className="py-2 px-3 font-medium text-right">Component VaR</th>
                            <th className="py-2 px-3 font-medium text-right">VaR Share</th>
                            <th className="py-2 px-3 font-medium text-right">ΔVaR</th>
                            <th className="py-2 pl-3 font-medium text-right">Risk / Wt</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
                          {filteredAndSorted.map((item) => {
                            const isSelected = selectedAsset?.holdingId === item.holdingId;
                            return (
                              <tr
                                key={item.holdingId}
                                data-testid={`var-modal-row-${item.symbol}`}
                                onClick={() => setSelectedHoldingId(item.holdingId)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-[#F5F5F3] dark:bg-[#222222]'
                                    : 'hover:bg-[#F8F8F6] dark:hover:bg-[#1F1F1F]'
                                }`}
                              >
                                <td className="py-2.5 pr-3">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedHoldingId(item.holdingId)}
                                    className="text-left focus:outline-none focus-visible:underline"
                                  >
                                    <span className="font-semibold text-[#171717] dark:text-[#F5F5F5] block">
                                      {item.symbol}
                                    </span>
                                    <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate max-w-[160px] block">
                                      {item.name}
                                    </span>
                                  </button>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                                  {item.weightPct.toFixed(1)}%
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                                  {item.annualVolPct.toFixed(1)}% · {item.beta.toFixed(2)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-[#B47B2B] dark:text-[#E5A952]">
                                  -{formatCentsExact(item.standaloneVarCents, currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num tabular-nums font-semibold text-[#B83232] dark:text-[#F07878]">
                                  -{formatCentsExact(item.componentVarCents, currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num tabular-nums">
                                  <div className="flex items-center justify-end gap-2">
                                    <div className="w-14 h-1.5 rounded-full bg-[#EDEDEA] dark:bg-[#2A2A2A] overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-[#B83232] dark:bg-[#F07878]"
                                        style={{ width: `${Math.min(100, Math.max(4, item.varSharePct))}%` }}
                                      />
                                    </div>
                                    <span className="w-11 text-right text-[#171717] dark:text-[#F5F5F5]">
                                      {item.varSharePct.toFixed(1)}%
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                                  -{formatCentsExact(item.incrementalVarCents, currency)}
                                </td>
                                <td
                                  className={`py-2.5 pl-3 text-right font-mono-num tabular-nums font-semibold ${
                                    item.riskWeightMultiplier >= 1.25
                                      ? 'text-[#B83232] dark:text-[#F07878]'
                                      : item.riskWeightMultiplier <= 0.75
                                        ? 'text-[#186F50] dark:text-[#54C99A]'
                                        : 'text-[#636363] dark:text-[#A3A3A3]'
                                  }`}
                                >
                                  {item.riskWeightMultiplier.toFixed(2)}×
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Attribution List */}
                    <div className="md:hidden divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
                      {filteredAndSorted.map((item) => {
                        const isSelected = selectedAsset?.holdingId === item.holdingId;
                        return (
                          <button
                            key={item.holdingId}
                            type="button"
                            data-testid={`var-modal-mobile-row-${item.symbol}`}
                            onClick={() => setSelectedHoldingId(item.holdingId)}
                            className={`w-full text-left py-3 px-2.5 rounded-lg transition-colors space-y-2 ${
                              isSelected ? 'bg-[#F5F5F3] dark:bg-[#222222]' : ''
                            }`}
                          >
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                                  {item.symbol}
                                </span>
                                <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-2 font-mono-num">
                                  {item.weightPct.toFixed(1)}% wt · {item.annualVolPct.toFixed(1)}% σ
                                </span>
                              </div>
                              <span className="font-semibold font-mono-num tabular-nums text-[#B83232] dark:text-[#F07878] shrink-0">
                                -{formatCentsExact(item.componentVarCents, currency)} ({item.varSharePct.toFixed(1)}%)
                              </span>
                            </div>

                            <div className="h-1 w-full rounded-full bg-[#EDEDEA] dark:bg-[#2A2A2A] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#B83232] dark:bg-[#F07878]"
                                style={{ width: `${Math.min(100, Math.max(4, item.varSharePct))}%` }}
                              />
                            </div>

                            <div className="flex items-center justify-between text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                              <span>Standalone: -{formatCentsExact(item.standaloneVarCents, currency)}</span>
                              <span>ΔVaR: -{formatCentsExact(item.incrementalVarCents, currency)}</span>
                              <span
                                className={`font-semibold ${
                                  item.riskWeightMultiplier >= 1.25
                                    ? 'text-[#B83232] dark:text-[#F07878]'
                                    : item.riskWeightMultiplier <= 0.75
                                      ? 'text-[#186F50] dark:text-[#54C99A]'
                                      : ''
                                }`}
                              >
                                {item.riskWeightMultiplier.toFixed(2)}×
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
