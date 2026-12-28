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
import { Flame, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { InvestmentHolding } from '../types';
import {
  compareHistoricalCrises,
  DEFAULT_CUSTOM_SHOCKS,
  HISTORICAL_CRISIS_SCENARIOS,
  simulatePortfolioStressTest,
  type CrisisScenarioId,
  type CustomShockParams,
} from '../utils/portfolioStressTest';
import { formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import { useTheme } from '../context/ThemeContext';

interface PortfolioStressTestPanelProps {
  holdings: InvestmentHolding[];
  currency: string;
}

type StressChartView = 'trajectory' | 'comparison';

export function PortfolioStressTestPanel({ holdings, currency }: PortfolioStressTestPanelProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const locale = useMemo(() => resolveCurrencyLocale(currency), [currency]);

  const [scenarioId, setScenarioId] = useState<CrisisScenarioId>('2008_gfc');
  const [chartView, setChartView] = useState<StressChartView>('trajectory');
  const [customShocks, setCustomShocks] = useState<CustomShockParams>(DEFAULT_CUSTOM_SHOCKS);

  const simulation = useMemo(
    () =>
      simulatePortfolioStressTest({
        holdings,
        scenarioId,
        customShocks,
      }),
    [holdings, scenarioId, customShocks]
  );

  const crisisComparisons = useMemo(() => compareHistoricalCrises(holdings), [holdings]);

  const formatCompact = (units: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: Math.abs(units) >= 1000 ? 1 : 0,
    }).format(units);

  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const emeraldColor = isDark ? '#54C99A' : '#186F50';
  const crimsonColor = isDark ? '#F07878' : '#B83232';
  const benchmarkColor = isDark ? '#8C8C8C' : '#737373';

  return (
    <section
      data-testid="portfolio-stress-test-panel"
      aria-label="Portfolio historical crash stress testing"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      {/* Header & Chart View Toggle */}
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-3.5">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#B83232] dark:text-[#F07878] shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
              Historical Crash Stress Testing
            </h2>
          </div>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            {simulation.title} · {simulation.period} · {holdings.length} active positions · {currency}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Stress chart view"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
          >
            <button
              type="button"
              data-testid="stress-view-trajectory"
              aria-pressed={chartView === 'trajectory'}
              onClick={() => setChartView('trajectory')}
              className={`px-3 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                chartView === 'trajectory'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              Drawdown Path
            </button>
            <button
              type="button"
              data-testid="stress-view-comparison"
              aria-pressed={chartView === 'comparison'}
              onClick={() => setChartView('comparison')}
              className={`px-3 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                chartView === 'comparison'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              All Crises
            </button>
          </div>
        </div>
      </div>

      {/* Scenario Selector Grid */}
      <div
        role="tablist"
        aria-label="Historical market crash scenarios"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
      >
        {HISTORICAL_CRISIS_SCENARIOS.map((sc) => {
          const active = scenarioId === sc.id;
          const comp = crisisComparisons.find((c) => c.id === sc.id);
          return (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`stress-scenario-${sc.id}`}
              onClick={() => setScenarioId(sc.id)}
              className={`flex flex-col items-start justify-between gap-0.5 rounded-[8px] px-3 py-2 text-left transition-colors ${
                active
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <span className="text-xs font-semibold leading-tight">{sc.shortLabel}</span>
              <span
                className={`text-[10px] font-mono-num tabular-nums ${
                  active
                    ? 'text-white/75 dark:text-[#171717]/75'
                    : 'text-[#858585] dark:text-[#8E8E8E]'
                }`}
              >
                {holdings.length > 0 && comp
                  ? `${comp.portfolioShockPct >= 0 ? '+' : ''}${comp.portfolioShockPct.toFixed(1)}%`
                  : sc.period}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          role="tab"
          aria-selected={scenarioId === 'custom'}
          data-testid="stress-scenario-custom"
          onClick={() => setScenarioId('custom')}
          className={`flex flex-col items-start justify-between gap-0.5 rounded-[8px] px-3 py-2 text-left transition-colors ${
            scenarioId === 'custom'
              ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
              : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
          }`}
        >
          <span className="text-xs font-semibold leading-tight inline-flex items-center gap-1">
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>Custom Shock</span>
          </span>
          <span
            className={`text-[10px] font-mono-num tabular-nums ${
              scenarioId === 'custom'
                ? 'text-white/75 dark:text-[#171717]/75'
                : 'text-[#858585] dark:text-[#8E8E8E]'
            }`}
          >
            {holdings.length > 0 && scenarioId === 'custom'
              ? `${simulation.netImpactPct >= 0 ? '+' : ''}${simulation.netImpactPct.toFixed(1)}%`
              : 'Interactive'}
          </span>
        </button>
      </div>

      {/* Custom Shock Controls */}
      {scenarioId === 'custom' && (
        <div
          data-testid="stress-custom-controls"
          className="border-y border-[#E6E6E3] dark:border-[#303030] py-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Multi-Asset Shock Parameters
            </span>
            <button
              type="button"
              onClick={() => setCustomShocks(DEFAULT_CUSTOM_SHOCKS)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8E744B] dark:text-[#D5BE97] hover:underline"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset defaults</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(
              [
                { key: 'equityPct', label: 'Equities & ETFs', min: -70, max: 20, step: 1 },
                { key: 'bondPct', label: 'Bonds & Treasuries', min: -35, max: 25, step: 0.5 },
                { key: 'fixedIncomePct', label: 'Fixed Income / Cash', min: -5, max: 10, step: 0.5 },
                { key: 'otherPct', label: 'Alternative / Other', min: -60, max: 20, step: 1 },
              ] as const
            ).map((ctrl) => {
              const val = customShocks[ctrl.key];
              return (
                <label key={ctrl.key} className="space-y-1.5 block text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">{ctrl.label}</span>
                    <span
                      className={`font-mono-num font-semibold ${
                        val < 0 ? 'text-[#B83232] dark:text-[#F07878]' : 'text-[#186F50] dark:text-[#54C99A]'
                      }`}
                    >
                      {val >= 0 ? '+' : ''}
                      {val}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label={`${ctrl.label} shock percentage`}
                    min={ctrl.min}
                    max={ctrl.max}
                    step={ctrl.step}
                    value={val}
                    onChange={(e) =>
                      setCustomShocks((prev) => ({
                        ...prev,
                        [ctrl.key]: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#171717] dark:accent-[#F5F5F5] cursor-pointer"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Simulated Drawdown
          </p>
          <p
            data-testid="stress-net-impact"
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight ${
              simulation.netImpactCents < 0
                ? 'text-[#B83232] dark:text-[#F07878]'
                : 'text-[#186F50] dark:text-[#54C99A]'
            }`}
          >
            {holdings.length > 0
              ? `${simulation.netImpactCents >= 0 ? '+' : '-'}${formatCentsExact(Math.abs(simulation.netImpactCents), currency)}`
              : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
            {holdings.length > 0
              ? `${simulation.netImpactPct >= 0 ? '+' : ''}${simulation.netImpactPct.toFixed(2)}% portfolio shock`
              : 'Add positions to stress test'}
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Post-Crisis Valuation
          </p>
          <p
            data-testid="stress-post-value"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {holdings.length > 0 ? formatCentsExact(simulation.postTotalCents, currency) : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] truncate">
            {holdings.length > 0
              ? `From ${formatCentsExact(simulation.preTotalCents, currency)} pre-shock`
              : 'Baseline valuation'}
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Bond &amp; Cash Offset
          </p>
          <p
            data-testid="stress-defensive-offset"
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight ${
              simulation.defensiveOffsetCents >= 0
                ? 'text-[#186F50] dark:text-[#54C99A]'
                : 'text-[#B83232] dark:text-[#F07878]'
            }`}
          >
            {holdings.length > 0
              ? `${simulation.defensiveOffsetCents >= 0 ? '+' : '-'}${formatCentsExact(Math.abs(simulation.defensiveOffsetCents), currency)}`
              : '—'}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
            {simulation.bestCushion
              ? `Top ballast: ${simulation.bestCushion.symbol} (${simulation.bestCushion.shockPct >= 0 ? '+' : ''}${simulation.bestCushion.shockPct}%)`
              : 'Fixed-income crisis cushion'}
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Est. Recovery Horizon
          </p>
          <p
            data-testid="stress-recovery-months"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {holdings.length > 0
              ? simulation.estimatedRecoveryMonths === 0
                ? 'Immediate'
                : `${simulation.estimatedRecoveryMonths} mos`
              : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] truncate">
            {holdings.length > 0
              ? `vs ${simulation.benchmarkShockPct.toFixed(1)}% S&P (${simulation.relativeOutperformancePct >= 0 ? '+' : ''}${simulation.relativeOutperformancePct.toFixed(1)}% buffer)`
              : 'Relative to equity benchmark'}
          </p>
        </div>
      </div>

      {/* Body */}
      {holdings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] py-12 px-6 text-center space-y-1.5">
          <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
            No portfolio positions to simulate
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Add holdings above to run 2008 financial crisis, 2020 pandemic, and rate-shock stress simulations.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Trajectory or Cross-Crisis Chart */}
          <div className="lg:col-span-7 space-y-3" data-testid="stress-test-chart">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {chartView === 'trajectory'
                  ? 'Crisis Drawdown & Recovery Path vs S&P Benchmark'
                  : 'Portfolio vs S&P Drawdown Across Historical Crises'}
              </span>
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                {chartView === 'trajectory'
                  ? simulation.summary
                  : 'Click any crisis bar to load simulation'}
              </span>
            </div>

            <div className="h-[245px] w-full">
              {chartView === 'trajectory' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={simulation.trajectory} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                    <defs>
                      <linearGradient id="auvrentaStressPortGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor={simulation.netImpactCents < 0 ? crimsonColor : emeraldColor}
                          stopOpacity={0.28}
                        />
                        <stop
                          offset="95%"
                          stopColor={simulation.netImpactCents < 0 ? crimsonColor : emeraldColor}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="step"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={58}
                      padding={{ top: 8, bottom: 10 }}
                      domain={[(dataMin: number) => Math.floor(dataMin * 0.96), (dataMax: number) => Math.ceil(dataMax * 1.02)]}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) => formatCompact(Number(v || 0))}
                    />
                    <ReferenceLine
                      y={Math.round(simulation.preTotalCents / 100)}
                      stroke={isDark ? 'rgba(255,255,255,0.2)' : 'rgba(23,23,23,0.16)'}
                      strokeDasharray="3 3"
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0].payload as (typeof simulation.trajectory)[number];
                        return (
                          <div className="min-w-[235px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-1.5">
                            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5">
                              <span className="font-semibold text-white">
                                {pt.monthIndex === 0 ? 'Pre-Crash Baseline' : `Month ${pt.monthIndex}`}
                              </span>
                              <span className="text-[10px] text-[#A3A3A3]">{simulation.title}</span>
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                              <span className="text-[#A3A3A3] font-sans">Your Portfolio</span>
                              <span className="text-right font-semibold text-white">
                                {formatCentsExact(pt.portfolioCents, currency)} ({pt.portfolioDeltaPct >= 0 ? '+' : ''}
                                {pt.portfolioDeltaPct.toFixed(1)}%)
                              </span>
                              <span className="text-[#A3A3A3] font-sans">S&amp;P Benchmark</span>
                              <span className="text-right text-[#A3A3A3]">
                                {formatCentsExact(pt.benchmarkCents, currency)} ({pt.benchmarkDeltaPct >= 0 ? '+' : ''}
                                {pt.benchmarkDeltaPct.toFixed(1)}%)
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="benchmarkUnits"
                      name="S&P Benchmark"
                      stroke={benchmarkColor}
                      strokeDasharray="4 4"
                      fill="none"
                      strokeWidth={1.8}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="portfolioUnits"
                      name="Your Portfolio"
                      stroke={simulation.netImpactCents < 0 ? crimsonColor : emeraldColor}
                      fill="url(#auvrentaStressPortGrad)"
                      strokeWidth={2.3}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={crisisComparisons}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    onClick={(state) => {
                      const idx = Number((state as { activeTooltipIndex?: number } | null)?.activeTooltipIndex);
                      const clicked = Number.isFinite(idx) ? crisisComparisons[idx] : undefined;
                      if (clicked) {
                        setScenarioId(clicked.id);
                      }
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="shortLabel"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={46}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) => `${Number(v || 0).toFixed(0)}%`}
                    />
                    <ReferenceLine y={0} stroke={isDark ? '#444444' : '#CCCCCC'} />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof crisisComparisons)[number];
                        return (
                          <div className="min-w-[235px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-1.5">
                            <p className="font-semibold text-white border-b border-white/10 pb-1.5">
                              {row.title}
                            </p>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                              <span className="text-[#A3A3A3] font-sans">Portfolio Shock</span>
                              <span className="text-right font-semibold text-[#F07878]">
                                {row.portfolioShockPct.toFixed(1)}%
                              </span>
                              <span className="text-[#A3A3A3] font-sans">S&amp;P Equity Shock</span>
                              <span className="text-right text-[#A3A3A3]">
                                {row.benchmarkShockPct.toFixed(1)}%
                              </span>
                              <span className="text-[#A3A3A3] font-sans">Est. Dollar Impact</span>
                              <span className="text-right font-semibold text-white">
                                {row.impactCents >= 0 ? '+' : '-'}
                                {formatCentsExact(Math.abs(row.impactCents), currency)}
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="portfolioShockPct"
                      name="Your Portfolio %"
                      fill={crimsonColor}
                      radius={[0, 0, 5, 5]}
                      maxBarSize={26}
                      className="cursor-pointer"
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="benchmarkShockPct"
                      name="S&P Benchmark %"
                      fill={benchmarkColor}
                      radius={[0, 0, 5, 5]}
                      maxBarSize={26}
                      className="cursor-pointer"
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ backgroundColor: simulation.netImpactCents < 0 ? crimsonColor : emeraldColor }}
                    aria-hidden="true"
                  />
                  <span>Your Diversified Portfolio</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ backgroundColor: benchmarkColor }}
                    aria-hidden="true"
                  />
                  <span>Unhedged S&amp;P Equity Benchmark</span>
                </span>
              </div>
              {simulation.worstHit && (
                <span className="font-mono-num tabular-nums">
                  Worst hit: {simulation.worstHit.symbol} ({simulation.worstHit.shockPct.toFixed(1)}%)
                </span>
              )}
            </div>
          </div>

          {/* Right: Position-Level Crisis Impact */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Position-Level Crisis Impact
              </h3>
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Shock % &amp; Post Value
              </span>
            </div>

            <div className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
              {simulation.holdingImpacts.slice(0, 6).map((item) => {
                const isLoss = item.impactCents < 0;
                const barWidth = Math.min(100, Math.max(4, Math.abs(item.shockPct) * 1.4));
                return (
                  <div key={item.holdingId} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          {item.symbol}
                        </span>
                        <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-2 font-mono-num">
                          {item.weightPct.toFixed(1)}% wt · {item.shockPct >= 0 ? '+' : ''}
                          {item.shockPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-right font-mono-num tabular-nums shrink-0">
                        <span
                          className={`font-semibold ${
                            isLoss ? 'text-[#B83232] dark:text-[#F07878]' : 'text-[#186F50] dark:text-[#54C99A]'
                          }`}
                        >
                          {item.impactCents >= 0 ? '+' : '-'}
                          {formatCentsExact(Math.abs(item.impactCents), currency)}
                        </span>
                        <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-1.5">
                          → {formatCentsExact(item.postValueCents, currency)}
                        </span>
                      </div>
                    </div>
                    <div className="h-1 w-full rounded-full bg-[#F0F0EC] dark:bg-[#262626] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isLoss ? 'bg-[#B83232] dark:bg-[#F07878]' : 'bg-[#186F50] dark:bg-[#54C99A]'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
