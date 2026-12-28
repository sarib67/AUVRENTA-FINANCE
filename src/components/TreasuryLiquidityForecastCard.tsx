import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import { type ForecastScenario } from '../utils/cashflowForecast';
import { buildMultiScenarioLiquidityForecast } from '../utils/treasuryScenarios';

interface TreasuryLiquidityForecastCardProps {
  monthlySeries: Array<{ label?: string; cash_in: number; cash_out: number }>;
  startingLiquidCashCents: number;
  safetyBufferCents?: number;
  currency: string;
  locale: string;
  isDark: boolean;
  manageHref?: string;
}

const SCENARIO_CONFIG: Array<{
  id: ForecastScenario;
  label: string;
  lightStroke: string;
  darkStroke: string;
  dashed?: boolean;
}> = [
  { id: 'growth', label: 'Growth', lightStroke: '#186F50', darkStroke: '#54C99A' },
  { id: 'base', label: 'Base Case', lightStroke: '#171717', darkStroke: '#F5F5F5' },
  { id: 'conservative', label: 'Conservative', lightStroke: '#8E744B', darkStroke: '#B69B70', dashed: true },
  { id: 'stress', label: 'Stress', lightStroke: '#B83232', darkStroke: '#F07878', dashed: true },
];

export function TreasuryLiquidityForecastCard({
  monthlySeries,
  startingLiquidCashCents,
  safetyBufferCents,
  currency,
  locale,
  isDark,
  manageHref,
}: TreasuryLiquidityForecastCardProps) {
  const [cadence, setCadence] = useState<'monthly' | 'quarterly'>('monthly');
  const [activeScenarios, setActiveScenarios] = useState<Set<ForecastScenario>>(
    () => new Set(['growth', 'base', 'conservative', 'stress'])
  );

  const resolvedBufferCents =
    typeof safetyBufferCents === 'number' && safetyBufferCents >= 0
      ? safetyBufferCents
      : Math.max(0, Math.round(startingLiquidCashCents * 0.25));

  const forecast = useMemo(
    () =>
      buildMultiScenarioLiquidityForecast({
        monthlySeries,
        startingLiquidCashCents,
        safetyBufferCents: resolvedBufferCents,
        cadence,
      }),
    [monthlySeries, startingLiquidCashCents, resolvedBufferCents, cadence]
  );

  const formatMoney = (units: number, compact = false) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 0,
    }).format(units);

  const toggleScenario = (id: ForecastScenario) => {
    setActiveScenarios((prev) => {
      const next = new Set(prev);
      if (next.has(id) && next.size > 1) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const bufferUnits = Math.round(resolvedBufferCents / 100);

  return (
    <section
      data-testid="liquidity-scenario-forecast"
      aria-label="Multi-scenario liquidity forecast"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
            Liquidity Forecast Scenarios
          </h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            12-month projected cash balances across growth, baseline, conservative, and downside stress paths.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Liquidity forecast interval"
            className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            {(['monthly', 'quarterly'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={cadence === mode}
                onClick={() => setCadence(mode)}
                className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold capitalize transition-colors whitespace-nowrap ${
                  cadence === mode
                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                    : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          {manageHref && (
            <Link
              to={manageHref}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 whitespace-nowrap px-2"
            >
              <span>Treasury</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {/* Scenario Series Filter Controls + Key Summary Stats */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 pb-4 border-b border-[#E6E6E3] dark:border-[#2A2A2A]">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Toggle forecast scenarios">
          {SCENARIO_CONFIG.map((cfg) => {
            const enabled = activeScenarios.has(cfg.id);
            const swatch = isDark ? cfg.darkStroke : cfg.lightStroke;
            return (
              <button
                key={cfg.id}
                type="button"
                aria-pressed={enabled}
                onClick={() => toggleScenario(cfg.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold border transition-colors ${
                  enabled
                    ? 'bg-[#F5F5F3] dark:bg-[#222222] border-[#D4D4D0] dark:border-[#3A3A3A] text-[#171717] dark:text-[#F5F5F5]'
                    : 'bg-transparent border-[#E6E6E3] dark:border-[#2A2A2A] text-[#858585] dark:text-[#737373] opacity-65 hover:opacity-100'
                }`}
              >
                <span
                  className="w-2.5 h-0.5 rounded-full shrink-0"
                  style={{ backgroundColor: swatch }}
                  aria-hidden="true"
                />
                <span>{cfg.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div>
            <span className="text-[#636363] dark:text-[#A3A3A3] mr-1.5">Base 12M End</span>
            <span className="font-mono-num tabular-nums font-semibold text-[#171717] dark:text-[#F5F5F5]">
              {formatMoney(forecast.endingBalances.base, true)}
            </span>
          </div>
          <div>
            <span className="text-[#636363] dark:text-[#A3A3A3] mr-1.5">Scenario Spread</span>
            <span className="font-mono-num tabular-nums font-semibold text-[#186F50] dark:text-[#54C99A]">
              {forecast.growthSpreadVsConservative >= 0 ? '+' : ''}
              {formatMoney(forecast.growthSpreadVsConservative, true)}
            </span>
          </div>
          <div>
            <span className="text-[#636363] dark:text-[#A3A3A3] mr-1.5">Stress Runway</span>
            <span
              className={`font-mono-num tabular-nums font-semibold ${
                forecast.stressRunwayMonths !== null
                  ? 'text-[#B83232] dark:text-[#F07878]'
                  : 'text-[#186F50] dark:text-[#54C99A]'
              }`}
            >
              {forecast.stressRunwayMonths !== null ? `${forecast.stressRunwayMonths} mo` : '12m+'}
            </span>
          </div>
        </div>
      </div>

      {/* Multi-Scenario Chart */}
      {!forecast.hasHistoricalActivity ? (
        <div className="min-h-[260px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6 py-10">
          <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
            Awaiting cash flow history
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-sm">
            Record income or expense transactions to model multi-scenario liquidity projections.
          </p>
        </div>
      ) : (
        <div className="h-[280px] w-full">
          <ResponsiveContainer width="100%" height="100%" debounce={60}>
            <AreaChart data={forecast.points} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="auvrentaLiquidityBaseFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={isDark ? '#F5F5F5' : '#171717'} stopOpacity={isDark ? 0.14 : 0.1} />
                  <stop offset="95%" stopColor={isDark ? '#F5F5F5' : '#171717'} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
              <XAxis
                dataKey="period"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={62}
                tick={{ fontSize: 11, fill: axisTickColor }}
                tickFormatter={(v) => formatMoney(Number(v || 0), true)}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as {
                    growth: number;
                    base: number;
                    conservative: number;
                    stress: number;
                    baseNetDelta: number;
                  };
                  return (
                    <div className="rounded-xl bg-[#171717] border border-[#303030] px-3.5 py-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] min-w-[210px] space-y-1.5">
                      <p className="font-semibold text-white border-b border-[#2A2A2A] pb-1.5">{label}</p>
                      {SCENARIO_CONFIG.filter((cfg) => activeScenarios.has(cfg.id)).map((cfg) => (
                        <div key={cfg.id} className="flex items-center justify-between gap-4">
                          <span className="inline-flex items-center gap-1.5 text-[#D4D4D4]">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: cfg.darkStroke }}
                              aria-hidden="true"
                            />
                            {cfg.label}
                          </span>
                          <span className="font-mono-num tabular-nums font-semibold text-white">
                            {formatMoney(row[cfg.id])}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-[#2A2A2A] text-[11px]">
                        <span className="text-[#A3A3A3]">Base Net Cash Flow</span>
                        <span
                          className={`font-mono-num tabular-nums font-medium ${
                            row.baseNetDelta >= 0 ? 'text-[#54C99A]' : 'text-[#F07878]'
                          }`}
                        >
                          {row.baseNetDelta >= 0 ? '+' : ''}
                          {formatMoney(row.baseNetDelta)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              {bufferUnits > 0 && (
                <ReferenceLine
                  y={bufferUnits}
                  stroke={isDark ? '#B69B70' : '#8E744B'}
                  strokeDasharray="4 4"
                  strokeOpacity={0.7}
                  label={{
                    value: `Reserve ${formatMoney(bufferUnits, true)}`,
                    position: 'insideTopRight',
                    fill: isDark ? '#B69B70' : '#8E744B',
                    fontSize: 10,
                  }}
                />
              )}
              {activeScenarios.has('growth') && (
                <Area
                  type="monotone"
                  dataKey="growth"
                  name="Growth"
                  stroke={isDark ? '#54C99A' : '#186F50'}
                  strokeWidth={2}
                  fill="none"
                  isAnimationActive={false}
                />
              )}
              {activeScenarios.has('base') && (
                <Area
                  type="monotone"
                  dataKey="base"
                  name="Base Case"
                  stroke={isDark ? '#F5F5F5' : '#171717'}
                  strokeWidth={2.4}
                  fill="url(#auvrentaLiquidityBaseFill)"
                  isAnimationActive={false}
                />
              )}
              {activeScenarios.has('conservative') && (
                <Area
                  type="monotone"
                  dataKey="conservative"
                  name="Conservative"
                  stroke={isDark ? '#B69B70' : '#8E744B'}
                  strokeWidth={1.8}
                  strokeDasharray="4 4"
                  fill="none"
                  isAnimationActive={false}
                />
              )}
              {activeScenarios.has('stress') && (
                <Area
                  type="monotone"
                  dataKey="stress"
                  name="Stress"
                  stroke={isDark ? '#F07878' : '#B83232'}
                  strokeWidth={1.8}
                  strokeDasharray="5 3"
                  fill="none"
                  isAnimationActive={false}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Compact Scenario Comparison Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-[#E6E6E3] dark:border-[#2A2A2A]">
        {SCENARIO_CONFIG.map((cfg) => (
          <div key={cfg.id} className="space-y-0.5">
            <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
              {cfg.label} (12M End)
            </p>
            <p
              className="text-sm font-semibold font-mono-num tabular-nums"
              style={{ color: isDark ? cfg.darkStroke : cfg.lightStroke }}
            >
              {formatMoney(forecast.endingBalances[cfg.id])}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
