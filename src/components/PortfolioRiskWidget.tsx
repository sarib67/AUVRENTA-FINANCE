import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, ArrowUpRight, ShieldAlert } from 'lucide-react';
import type { InvestmentHolding } from '../types';
import type { PerformancePoint } from '../utils/portfolioMetrics';
import {
  buildPortfolioRiskAnalytics,
  VAR_CONFIDENCE_PRESETS,
  type VarConfidence,
  type VarConfidenceComparisonPoint,
  type VarHorizonDays,
} from '../utils/portfolioRisk';
import { formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import { useTheme } from '../context/ThemeContext';
import { MotionCard } from './MotionPrimitives';
import { VarContributionModal } from './VarContributionModal';

interface PortfolioRiskWidgetProps {
  holdings: InvestmentHolding[];
  historicalSeries?: PerformancePoint[];
  currency: string;
}

type RiskChartMode = 'distribution' | 'attribution';

type CompareUnitMode = 'amount' | 'pct';

const CONFIDENCE_OPTIONS = VAR_CONFIDENCE_PRESETS;

const HORIZON_OPTIONS: ReadonlyArray<{ value: VarHorizonDays; label: string }> = [
  { value: 1, label: '1D' },
  { value: 10, label: '10D' },
  { value: 21, label: '1M' },
];

export function PortfolioRiskWidget({
  holdings,
  historicalSeries = [],
  currency,
}: PortfolioRiskWidgetProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const [confidence, setConfidence] = useState<VarConfidence>(95);
  const [compareConfidences, setCompareConfidences] = useState<VarConfidence[]>([95, 99]);
  const [horizonDays, setHorizonDays] = useState<VarHorizonDays>(1);
  const [chartMode, setChartMode] = useState<RiskChartMode>('distribution');
  const [compareUnit, setCompareUnit] = useState<CompareUnitMode>('amount');
  const [includeCvar, setIncludeCvar] = useState<boolean>(false);
  const [drilldownOpen, setDrilldownOpen] = useState<boolean>(false);
  const [drilldownTargetId, setDrilldownTargetId] = useState<number | null>(null);

  const toggleCompareConfidence = (tier: VarConfidence) => {
    setCompareConfidences((prev) => {
      if (prev.includes(tier)) {
        if (prev.length <= 1) return prev;
        return prev.filter((c) => c !== tier);
      }
      return VAR_CONFIDENCE_PRESETS.map((p) => p.value).filter(
        (c) => c === tier || prev.includes(c)
      );
    });
  };

  const openDrilldown = (holdingId: number | null = null) => {
    setDrilldownTargetId(holdingId);
    setDrilldownOpen(true);
  };

  const analytics = useMemo(
    () =>
      buildPortfolioRiskAnalytics({
        holdings,
        historicalSeries,
        confidence,
        horizonDays,
      }),
    [holdings, historicalSeries, confidence, horizonDays]
  );

  const { summary, contributions, distributionCurve, confidenceComparison, stressScenarios } = analytics;
  const horizonLabel = HORIZON_OPTIONS.find((h) => h.value === horizonDays)?.label ?? `${horizonDays}D`;
  const locale = resolveCurrencyLocale(currency);

  const formatCompact = (units: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: Math.abs(units) >= 1000 ? 1 : 0,
    }).format(units);

  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const coreColor = isDark ? '#54C99A' : '#186F50';
  const tailColor = isDark ? '#F07878' : '#B83232';
  const var90Color = isDark ? '#D5BE97' : '#8E744B';
  const var95Color = isDark ? '#E5A952' : '#B47B2B';
  const var99Color = isDark ? '#F07878' : '#B83232';
  const var999Color = isDark ? '#FB7185' : '#7F1D1D';
  const cvar90Color = isDark ? '#B59B72' : '#6F5A39';
  const cvar95Color = isDark ? '#C9853B' : '#8A5416';
  const cvar99Color = isDark ? '#D95353' : '#8C2121';
  const cvar999Color = isDark ? '#E11D48' : '#5B1212';
  const weightColor = isDark ? '#D5BE97' : '#8E744B';

  const secondaryRefTier: VarConfidence =
    confidence === 90 ? 95 : confidence === 95 ? 99 : confidence === 99 ? 99.9 : 99;
  const secondaryRefPct =
    secondaryRefTier === 95
      ? summary.var95Pct
      : secondaryRefTier === 99
        ? summary.var99Pct
        : summary.var999Pct;

  const tierVisualMeta: Record<
    VarConfidence,
    {
      label: string;
      tailOddsLabel: string;
      varColor: string;
      cvarColor: string;
      textClass: string;
      varUnitsKey: keyof VarConfidenceComparisonPoint;
      varPctKey: keyof VarConfidenceComparisonPoint;
      cvarUnitsKey: keyof VarConfidenceComparisonPoint;
      cvarPctKey: keyof VarConfidenceComparisonPoint;
      getVarCents: (pt: VarConfidenceComparisonPoint) => number;
      getVarPct: (pt: VarConfidenceComparisonPoint) => number;
      getCvarCents: (pt: VarConfidenceComparisonPoint) => number;
      getCvarPct: (pt: VarConfidenceComparisonPoint) => number;
    }
  > = {
    90: {
      label: '90%',
      tailOddsLabel: '1-in-10 tail',
      varColor: var90Color,
      cvarColor: cvar90Color,
      textClass: 'text-[#8E744B] dark:text-[#D5BE97]',
      varUnitsKey: 'var90Units',
      varPctKey: 'var90Pct',
      cvarUnitsKey: 'cvar90Units',
      cvarPctKey: 'cvar90Pct',
      getVarCents: (pt) => pt.var90Cents,
      getVarPct: (pt) => pt.var90Pct,
      getCvarCents: (pt) => pt.cvar90Cents,
      getCvarPct: (pt) => pt.cvar90Pct,
    },
    95: {
      label: '95%',
      tailOddsLabel: '1-in-20 tail',
      varColor: var95Color,
      cvarColor: cvar95Color,
      textClass: 'text-[#B47B2B] dark:text-[#E5A952]',
      varUnitsKey: 'var95Units',
      varPctKey: 'var95Pct',
      cvarUnitsKey: 'cvar95Units',
      cvarPctKey: 'cvar95Pct',
      getVarCents: (pt) => pt.var95Cents,
      getVarPct: (pt) => pt.var95Pct,
      getCvarCents: (pt) => pt.cvar95Cents,
      getCvarPct: (pt) => pt.cvar95Pct,
    },
    99: {
      label: '99%',
      tailOddsLabel: '1-in-100 tail',
      varColor: var99Color,
      cvarColor: cvar99Color,
      textClass: 'text-[#B83232] dark:text-[#F07878]',
      varUnitsKey: 'var99Units',
      varPctKey: 'var99Pct',
      cvarUnitsKey: 'cvar99Units',
      cvarPctKey: 'cvar99Pct',
      getVarCents: (pt) => pt.var99Cents,
      getVarPct: (pt) => pt.var99Pct,
      getCvarCents: (pt) => pt.cvar99Cents,
      getCvarPct: (pt) => pt.cvar99Pct,
    },
    99.9: {
      label: '99.9%',
      tailOddsLabel: '1-in-1000 tail',
      varColor: var999Color,
      cvarColor: cvar999Color,
      textClass: 'text-[#7F1D1D] dark:text-[#FB7185]',
      varUnitsKey: 'var999Units',
      varPctKey: 'var999Pct',
      cvarUnitsKey: 'cvar999Units',
      cvarPctKey: 'cvar999Pct',
      getVarCents: (pt) => pt.var999Cents,
      getVarPct: (pt) => pt.var999Pct,
      getCvarCents: (pt) => pt.cvar999Cents,
      getCvarPct: (pt) => pt.cvar999Pct,
    },
  };

  const activeLowTier = compareConfidences[0] ?? 95;
  const activeHighTier = compareConfidences[compareConfidences.length - 1] ?? 99;
  const comparisonRelativeStepUpPct = (() => {
    const first = confidenceComparison[0];
    if (!first || compareConfidences.length < 2) return 0;
    const low = tierVisualMeta[activeLowTier].getVarCents(first);
    const high = tierVisualMeta[activeHighTier].getVarCents(first);
    return low > 0 ? ((high - low) / low) * 100 : 0;
  })();

  const attributionBars = useMemo(
    () =>
      contributions.slice(0, 6).map((c) => ({
        holdingId: c.holdingId,
        symbol: c.symbol,
        name: c.name,
        varSharePct: c.varSharePct,
        weightPct: c.weightPct,
        annualVolPct: c.annualVolPct,
        componentVarCents: c.componentVarCents,
      })),
    [contributions]
  );

  return (
    <section
      data-testid="portfolio-risk-widget"
      aria-label="Portfolio risk, Value at Risk, and volatility analytics"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      {/* Header & Risk Parameter Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-3.5">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#8E744B] dark:text-[#D5BE97] shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
              Portfolio Risk &amp; Volatility
            </h2>
          </div>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            {summary.holdingsCount === 0
              ? `Parametric Value at Risk and volatility profile · ${currency}`
              : `${summary.holdingsCount} positions · Diversified β ${summary.portfolioBeta.toFixed(2)} · ${summary.riskTier} volatility · ${currency}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Confidence Level */}
          <div
            role="group"
            aria-label="VaR confidence level"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            {CONFIDENCE_OPTIONS.map((opt) => {
              const active = confidence === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`risk-confidence-${opt.value}`}
                  aria-pressed={active}
                  onClick={() => setConfidence(opt.value)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors whitespace-nowrap ${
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

          {/* Risk Horizon */}
          <div
            role="group"
            aria-label="VaR time horizon"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            {HORIZON_OPTIONS.map((opt) => {
              const active = horizonDays === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`risk-horizon-${opt.label}`}
                  aria-pressed={active}
                  onClick={() => setHorizonDays(opt.value)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors whitespace-nowrap ${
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

          {/* Chart Mode */}
          <div
            role="group"
            aria-label="Risk visualization mode"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            <button
              type="button"
              data-testid="risk-chart-mode-distribution"
              aria-pressed={chartMode === 'distribution'}
              onClick={() => setChartMode('distribution')}
              className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                chartMode === 'distribution'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              Loss Tail
            </button>
            <button
              type="button"
              data-testid="risk-chart-mode-attribution"
              aria-pressed={chartMode === 'attribution'}
              onClick={() => setChartMode('attribution')}
              className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                chartMode === 'attribution'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              Risk Share
            </button>
          </div>

          {summary.holdingsCount > 0 && (
            <button
              type="button"
              data-testid="open-var-drilldown-btn"
              onClick={() => openDrilldown(null)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-2 text-[11px] font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <span>Asset Breakdown</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <MotionCard
          index={0}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
              Value at Risk ({confidence}% · {horizonLabel})
            </p>
          </div>
          <p
            data-testid="risk-var-value"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#B83232] dark:text-[#F07878]"
          >
            {summary.holdingsCount > 0 ? `-${formatCentsExact(summary.varCents, currency)}` : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
            {summary.holdingsCount > 0 ? (
              <button
                type="button"
                data-testid="risk-var-kpi-trigger"
                onClick={() => openDrilldown(null)}
                className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-[#F5F5F5] transition-colors underline decoration-[#D6D6D1] dark:decoration-[#404040] underline-offset-2"
              >
                <span>-{summary.varPct.toFixed(2)}% threshold · Inspect assets</span>
              </button>
            ) : (
              'No active holdings'
            )}
          </p>
        </MotionCard>

        <MotionCard
          index={1}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Expected Shortfall (CVaR)
          </p>
          <p
            data-testid="risk-cvar-value"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {summary.holdingsCount > 0 ? `-${formatCentsExact(summary.cvarCents, currency)}` : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
            {summary.holdingsCount > 0 ? `-${summary.cvarPct.toFixed(2)}% avg beyond VaR` : 'Tail severity unavailable'}
          </p>
        </MotionCard>

        <MotionCard
          index={2}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Annualized Volatility (σ)
          </p>
          <p
            data-testid="risk-annual-vol"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {summary.holdingsCount > 0 ? `${summary.annualVolPct.toFixed(2)}%` : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A]">
            {summary.holdingsCount > 0
              ? `±${summary.dailyVolPct.toFixed(2)}%/day · -${summary.diversificationReductionPct.toFixed(1)}% corr. offset`
              : 'Correlation-adjusted'}
          </p>
        </MotionCard>

        <MotionCard
          index={3}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Beta &amp; Realized Risk
          </p>
          <p
            data-testid="risk-beta-value"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {summary.holdingsCount > 0 ? `β ${summary.portfolioBeta.toFixed(2)}` : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] truncate">
            {summary.holdingsCount > 0
              ? `${summary.realizedVolPct !== null ? `${summary.realizedVolPct.toFixed(1)}% hist σ · ` : ''}Max DD ${summary.maxDrawdownPct.toFixed(2)}%`
              : 'Awaiting positions'}
          </p>
        </MotionCard>
      </div>

      {/* Body */}
      {summary.holdingsCount === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] py-12 px-6 text-center space-y-1.5">
          <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
            No positions to analyze risk
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Add equities, ETFs, or fixed-income positions to calculate VaR, CVaR, and volatility exposure.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Chart Panel */}
          <div className="lg:col-span-7 space-y-3" data-testid="portfolio-risk-chart">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {chartMode === 'distribution'
                  ? `${horizonLabel} Return Distribution & ${confidence}% VaR Tail`
                  : 'Component VaR Share vs Capital Weight'}
              </span>
              <span className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                {chartMode === 'distribution'
                  ? `Undiversified σ ${summary.undiversifiedVolPct.toFixed(2)}% → ${summary.annualVolPct.toFixed(2)}%`
                  : summary.topContributor
                    ? `Top risk driver: ${summary.topContributor.symbol} (${summary.topContributor.varSharePct.toFixed(1)}%)`
                    : ''}
              </span>
            </div>

            <div className="h-[240px] w-full">
              {chartMode === 'distribution' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={distributionCurve} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="auvrentaRiskCoreGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={coreColor} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={coreColor} stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="auvrentaRiskTailGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={tailColor} stopOpacity={0.45} />
                        <stop offset="95%" stopColor={tailColor} stopOpacity={0.08} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="returnPct"
                      type="number"
                      domain={['dataMin', 'dataMax']}
                      minTickGap={42}
                      tickCount={5}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) => `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(1)}%`}
                    />
                    <YAxis hide domain={[0, 'dataMax']} />
                    <ReferenceLine
                      x={-summary.varPct}
                      stroke={tailColor}
                      strokeDasharray="4 4"
                      strokeWidth={1.6}
                    />
                    <ReferenceLine
                      x={-secondaryRefPct}
                      stroke={var95Color}
                      strokeDasharray="2 4"
                      strokeOpacity={0.75}
                      strokeWidth={1.2}
                    />
                    <ReferenceLine
                      x={0}
                      stroke={isDark ? 'rgba(255,255,255,0.22)' : 'rgba(23,23,23,0.18)'}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0].payload as (typeof distributionCurve)[number];
                        return (
                          <div className="min-w-[215px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-1.5">
                            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5">
                              <span className="font-semibold text-white">
                                {horizonLabel} Outcome
                              </span>
                              <span
                                className={`font-mono-num font-semibold ${
                                  pt.isBeyondVar ? 'text-[#F07878]' : 'text-[#54C99A]'
                                }`}
                              >
                                {pt.label}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 text-[11px] font-mono-num tabular-nums">
                              <span className="text-[#A3A3A3] font-sans">Est. Portfolio P&amp;L</span>
                              <span className={pt.pnlCents < 0 ? 'text-[#F07878] font-semibold' : 'text-white font-semibold'}>
                                {pt.pnlCents >= 0 ? '+' : '-'}
                                {formatCentsExact(Math.abs(pt.pnlCents), currency)}
                              </span>
                            </div>
                            <p className="text-[10px] text-[#A3A3A3]">
                              {pt.isBeyondVar
                                ? `Falls within ${(100 - confidence).toFixed(confidence === 99.9 ? 1 : 0)}% worst-case tail (beyond -${summary.varPct.toFixed(2)}% VaR)`
                                : `Within ${confidence}% confidence band`}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="coreDensity"
                      stroke={coreColor}
                      strokeWidth={2}
                      fill="url(#auvrentaRiskCoreGrad)"
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="tailDensity"
                      stroke={tailColor}
                      strokeWidth={2}
                      fill="url(#auvrentaRiskTailGrad)"
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={attributionBars}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    onClick={(state) => {
                      const sym = state?.activeLabel;
                      const match = attributionBars.find((b) => b.symbol === sym);
                      if (match) openDrilldown(match.holdingId);
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="symbol"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={44}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) => `${Number(v || 0).toFixed(0)}%`}
                    />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof attributionBars)[number];
                        return (
                          <div className="min-w-[225px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-1.5">
                            <div className="border-b border-white/10 pb-1.5">
                              <p className="font-semibold text-white">{row.symbol}</p>
                              <p className="text-[10px] text-[#A3A3A3] truncate max-w-[210px]">{row.name}</p>
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                              <span className="text-[#A3A3A3] font-sans">VaR Share</span>
                              <span className="text-right font-semibold text-[#F07878]">
                                {row.varSharePct.toFixed(1)}%
                              </span>
                              <span className="text-[#A3A3A3] font-sans">Capital Weight</span>
                              <span className="text-right text-[#D5BE97]">
                                {row.weightPct.toFixed(1)}%
                              </span>
                              <span className="text-[#A3A3A3] font-sans">Asset Vol (σ)</span>
                              <span className="text-right text-white">
                                {row.annualVolPct.toFixed(1)}%
                              </span>
                              <span className="text-[#A3A3A3] font-sans">Component VaR</span>
                              <span className="text-right font-semibold text-[#F07878]">
                                -{formatCentsExact(row.componentVarCents, currency)}
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="varSharePct"
                      name="VaR Share %"
                      fill={tailColor}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={24}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="weightPct"
                      name="Capital Weight %"
                      fill={weightColor}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={24}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              {chartMode === 'distribution' ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: coreColor }} aria-hidden="true" />
                    <span>Expected outcome band ({confidence}%)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: tailColor }} aria-hidden="true" />
                    <span>Active {confidence}% VaR (-{summary.varPct.toFixed(2)}%)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: var95Color }} aria-hidden="true" />
                    <span>
                      {`${secondaryRefTier}% cutoff (-${secondaryRefPct.toFixed(2)}%)`}
                    </span>
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: tailColor }} aria-hidden="true" />
                    <span>Share of Portfolio VaR (%)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: weightColor }} aria-hidden="true" />
                    <span>Capital Weight (%)</span>
                  </span>
                </div>
              )}
              {summary.returnToVolRatio !== null && (
                <span className="font-mono-num tabular-nums">
                  Return / Vol: {summary.returnToVolRatio.toFixed(2)}×
                </span>
              )}
            </div>
          </div>

          {/* Right Column: Top Risk Contributors + Stress Scenarios */}
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#8E744B] dark:text-[#D5BE97]" aria-hidden="true" />
                  <span>Top Tail Risk Drivers</span>
                </h3>
                <button
                  type="button"
                  data-testid="open-var-drivers-drilldown-btn"
                  onClick={() => openDrilldown(null)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8E744B] dark:text-[#D5BE97] hover:underline"
                >
                  <span>Full Breakdown ({contributions.length})</span>
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>

              <div className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
                {contributions.slice(0, 4).map((item) => (
                  <button
                    key={item.holdingId}
                    type="button"
                    data-testid={`risk-driver-row-${item.symbol}`}
                    onClick={() => openDrilldown(item.holdingId)}
                    className="w-full text-left py-2.5 first:pt-1 last:pb-1 px-1.5 -mx-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors space-y-1.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          {item.symbol}
                        </span>
                        <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-2 font-mono-num">
                          {item.weightPct.toFixed(1)}% wt · {item.annualVolPct.toFixed(1)}% σ
                        </span>
                      </div>
                      <div className="text-right font-mono-num tabular-nums shrink-0">
                        <span className="font-semibold text-[#B83232] dark:text-[#F07878]">
                          -{formatCentsExact(item.componentVarCents, currency)}
                        </span>
                        <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-1.5">
                          ({item.varSharePct.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                    <div className="h-1 w-full rounded-full bg-[#F0F0EC] dark:bg-[#262626] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#B83232] dark:bg-[#F07878]"
                        style={{ width: `${Math.min(100, Math.max(3, item.varSharePct))}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Deterministic Stress Impact Strip */}
            <div className="border-t border-[#E6E6E3] dark:border-[#303030] pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                  Modeled Stress Impact
                </h3>
                <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  Sensitivity check
                </span>
              </div>
              <div className="space-y-2">
                {stressScenarios.map((sc) => (
                  <div
                    key={sc.id}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#171717] dark:text-[#F5F5F5] truncate">
                        {sc.label}
                      </p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                        {sc.description}
                      </p>
                    </div>
                    <div className="text-right font-mono-num tabular-nums shrink-0">
                      <span
                        className={`font-semibold ${
                          sc.impactCents < 0
                            ? 'text-[#B83232] dark:text-[#F07878]'
                            : 'text-[#186F50] dark:text-[#54C99A]'
                        }`}
                      >
                        {sc.impactCents >= 0 ? '+' : '-'}
                        {formatCentsExact(Math.abs(sc.impactCents), currency)}
                      </span>
                      <span className="block text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                        {sc.impactPct >= 0 ? '+' : ''}
                        {sc.impactPct.toFixed(2)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Comparative VaR Chart across Confidence Intervals */}
      {summary.holdingsCount > 0 && confidenceComparison.length > 0 && (
        <div
          data-testid="var-confidence-comparison-section"
          className="border-t border-[#E6E6E3] dark:border-[#303030] pt-5 space-y-4"
        >
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-sm font-semibold tracking-[-0.01em] text-[#171717] dark:text-[#F5F5F5]">
                Value at Risk Confidence Comparison ({compareConfidences.map((c) => `${c}%`).join(' vs ')})
              </h3>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                {compareConfidences.length >= 2
                  ? `Side-by-side tail loss thresholds across 1D, 10D, and 1M horizons · ${activeHighTier}% adds +${comparisonRelativeStepUpPct.toFixed(1)}% buffer over ${activeLowTier}%`
                  : `Showing ${activeLowTier}% VaR across 1D, 10D, and 1M horizons · Toggle another tier to compare`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Quick-toggle confidence interval preset buttons */}
              <div
                role="group"
                aria-label="Compare VaR confidence intervals"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
              >
                {VAR_CONFIDENCE_PRESETS.map((opt) => {
                  const active = compareConfidences.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`risk-compare-tier-${opt.value}`}
                      aria-pressed={active}
                      onClick={() => toggleCompareConfidence(opt.value)}
                      className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                          : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-testid="risk-compare-tier-all"
                  aria-pressed={compareConfidences.length === VAR_CONFIDENCE_PRESETS.length}
                  onClick={() => setCompareConfidences([90, 95, 99, 99.9])}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    compareConfidences.length === VAR_CONFIDENCE_PRESETS.length
                      ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  All
                </button>
              </div>

              <div
                role="group"
                aria-label="Confidence comparison metric unit"
                className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
              >
                <button
                  type="button"
                  data-testid="risk-compare-unit-amount"
                  aria-pressed={compareUnit === 'amount'}
                  onClick={() => setCompareUnit('amount')}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    compareUnit === 'amount'
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {currency} Loss
                </button>
                <button
                  type="button"
                  data-testid="risk-compare-unit-pct"
                  aria-pressed={compareUnit === 'pct'}
                  onClick={() => setCompareUnit('pct')}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    compareUnit === 'pct'
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  % Drawdown
                </button>
              </div>

              <button
                type="button"
                data-testid="risk-compare-toggle-cvar"
                aria-pressed={includeCvar}
                onClick={() => setIncludeCvar((v) => !v)}
                className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  includeCvar
                    ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                    : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] border-[#E6E6E3] dark:border-[#303030] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                {includeCvar ? 'Showing VaR + CVaR' : 'Include CVaR'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Recharts Grouped Bar Comparison */}
            <div className="lg:col-span-7 space-y-2.5" data-testid="var-confidence-comparison-chart">
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={confidenceComparison}
                    margin={{ top: 10, right: 12, left: 0, bottom: 2 }}
                    barGap={3}
                    barCategoryGap="20%"
                    onClick={(state) => {
                      const activeLabel = state?.activeLabel;
                      const match = confidenceComparison.find((c) => c.horizonLabel === activeLabel);
                      if (match) setHorizonDays(match.horizonDays);
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="horizonLabel"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor, fontWeight: 600 }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={58}
                      padding={{ top: 14, bottom: 0 }}
                      domain={[0, 'auto']}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) =>
                        compareUnit === 'amount'
                          ? formatCompact(Number(v || 0))
                          : `${Number(v || 0).toFixed(1)}%`
                      }
                    />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0].payload as (typeof confidenceComparison)[number];
                        const lowMeta = tierVisualMeta[activeLowTier];
                        const highMeta = tierVisualMeta[activeHighTier];
                        const spreadCents = Math.max(0, highMeta.getVarCents(pt) - lowMeta.getVarCents(pt));
                        const spreadPct = Math.max(0, highMeta.getVarPct(pt) - lowMeta.getVarPct(pt));
                        return (
                          <div className="min-w-[260px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-2">
                            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5">
                              <span className="font-semibold text-white">{pt.horizonTitle}</span>
                              {compareConfidences.length >= 2 && (
                                <span className="text-[10px] font-mono-num text-[#D5BE97]">
                                  +{comparisonRelativeStepUpPct.toFixed(1)}% tail buffer
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                              {compareConfidences.map((tier) => {
                                const meta = tierVisualMeta[tier];
                                return (
                                  <React.Fragment key={tier}>
                                    <span className="font-sans font-medium" style={{ color: meta.varColor }}>
                                      {meta.label} VaR
                                    </span>
                                    <span className="text-right font-semibold text-white">
                                      -{formatCentsExact(meta.getVarCents(pt), currency)} (-{meta.getVarPct(pt).toFixed(2)}%)
                                    </span>
                                  </React.Fragment>
                                );
                              })}
                              {compareConfidences.length >= 2 && (
                                <>
                                  <span className="text-[#A3A3A3] font-sans">
                                    {activeHighTier}% − {activeLowTier}% Gap
                                  </span>
                                  <span className="text-right text-white">
                                    -{formatCentsExact(spreadCents, currency)} (+{spreadPct.toFixed(2)} pp)
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="border-t border-white/10 pt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                              {compareConfidences.map((tier) => {
                                const meta = tierVisualMeta[tier];
                                return (
                                  <React.Fragment key={`cvar-${tier}`}>
                                    <span className="text-[#A3A3A3] font-sans">{meta.label} CVaR</span>
                                    <span className="text-right" style={{ color: meta.varColor }}>
                                      -{formatCentsExact(meta.getCvarCents(pt), currency)} (-{meta.getCvarPct(pt).toFixed(2)}%)
                                    </span>
                                  </React.Fragment>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }}
                    />
                    {compareConfidences.map((tier) => {
                      const meta = tierVisualMeta[tier];
                      return (
                        <Bar
                          key={`bar-var-${tier}`}
                          dataKey={compareUnit === 'amount' ? meta.varUnitsKey : meta.varPctKey}
                          name={`${meta.label} VaR`}
                          fill={meta.varColor}
                          radius={[5, 5, 0, 0]}
                          maxBarSize={26}
                          isAnimationActive={false}
                          className="cursor-pointer"
                        />
                      );
                    })}
                    {includeCvar &&
                      compareConfidences.map((tier) => {
                        const meta = tierVisualMeta[tier];
                        return (
                          <Bar
                            key={`bar-cvar-${tier}`}
                            dataKey={compareUnit === 'amount' ? meta.cvarUnitsKey : meta.cvarPctKey}
                            name={`${meta.label} CVaR`}
                            fill={meta.cvarColor}
                            radius={[5, 5, 0, 0]}
                            maxBarSize={24}
                            isAnimationActive={false}
                            className="cursor-pointer"
                          />
                        );
                      })}
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                {compareConfidences.map((tier) => {
                  const meta = tierVisualMeta[tier];
                  return (
                    <span key={`legend-var-${tier}`} className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: meta.varColor }} aria-hidden="true" />
                      <span>{meta.label} VaR ({meta.tailOddsLabel})</span>
                    </span>
                  );
                })}
                {includeCvar &&
                  compareConfidences.map((tier) => {
                    const meta = tierVisualMeta[tier];
                    return (
                      <span key={`legend-cvar-${tier}`} className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: meta.cvarColor }} aria-hidden="true" />
                        <span>{meta.label} CVaR</span>
                      </span>
                    );
                  })}
              </div>
            </div>

            {/* Horizon Comparison Breakdown Table */}
            <div className="lg:col-span-5 divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
              {confidenceComparison.map((row) => {
                const isSelected = row.horizonDays === horizonDays;
                const lowCents = tierVisualMeta[activeLowTier].getVarCents(row);
                const highCents = tierVisualMeta[activeHighTier].getVarCents(row);
                const spreadCents = Math.max(0, highCents - lowCents);
                return (
                  <button
                    key={row.horizonLabel}
                    type="button"
                    data-testid={`var-compare-row-${row.horizonLabel}`}
                    aria-pressed={isSelected}
                    onClick={() => setHorizonDays(row.horizonDays)}
                    className={`w-full text-left py-3 first:pt-1 last:pb-1 px-2.5 rounded-lg transition-colors flex flex-col gap-1.5 ${
                      isSelected
                        ? 'bg-[#F5F5F3] dark:bg-[#222222]'
                        : 'hover:bg-[#F8F8F6] dark:hover:bg-[#1F1F1F]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {row.horizonTitle}
                      </span>
                      {compareConfidences.length >= 2 && (
                        <span className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                          Gap -{formatCentsExact(spreadCents, currency)}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] font-mono-num tabular-nums">
                      {compareConfidences.map((tier) => {
                        const meta = tierVisualMeta[tier];
                        const valCents = meta.getVarCents(row);
                        const valPct = meta.getVarPct(row);
                        return (
                          <div key={`row-tier-${tier}`}>
                            <span className="text-[#636363] dark:text-[#A3A3A3] font-sans block text-[10px]">
                              {meta.label} Confidence
                            </span>
                            <span className={`font-semibold ${meta.textClass}`}>
                              -{formatCentsExact(valCents, currency)}
                            </span>
                            <span className="text-[#636363] dark:text-[#A3A3A3] ml-1">
                              (-{valPct.toFixed(2)}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <VarContributionModal
        open={drilldownOpen}
        onClose={() => setDrilldownOpen(false)}
        summary={summary}
        contributions={contributions}
        confidence={confidence}
        onConfidenceChange={setConfidence}
        horizonDays={horizonDays}
        onHorizonDaysChange={setHorizonDays}
        currency={currency}
        initialSelectedHoldingId={drilldownTargetId}
      />
    </section>
  );
}
