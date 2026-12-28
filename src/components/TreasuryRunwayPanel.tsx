import React, { useMemo, useState } from 'react';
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
import { AlertTriangle, CheckCircle2, RotateCcw, SlidersHorizontal, TrendingDown } from 'lucide-react';
import {
  build12MonthCashflowForecast,
  DEFAULT_WHAT_IF,
  FORECAST_SCENARIOS,
  type ForecastScenario,
} from '../utils/cashflowForecast';
import { rollupForecastByQuarter } from '../utils/treasuryMetrics';
import { formatCentsExact } from '../utils/finance';

interface TreasuryRunwayPanelProps {
  monthlySeries: Array<{ label?: string; cash_in: number; cash_out: number }>;
  startingLiquidCashCents: number;
  currency: string;
  locale: string;
  isDark: boolean;
}

const SCENARIOS: ForecastScenario[] = ['conservative', 'base', 'growth', 'stress'];

export function TreasuryRunwayPanel({
  monthlySeries,
  startingLiquidCashCents,
  currency,
  locale,
  isDark,
}: TreasuryRunwayPanelProps) {
  const [scenario, setScenario] = useState<ForecastScenario>('base');
  const [cadence, setCadence] = useState<'monthly' | 'quarterly'>('monthly');
  const [showSliders, setShowSliders] = useState(false);
  const [safetyBufferRatio, setSafetyBufferRatio] = useState<number>(0.25);
  const [revenueDeltaPct, setRevenueDeltaPct] = useState(0);
  const [opexDeltaPct, setOpexDeltaPct] = useState(0);
  const [newHiresCount, setNewHiresCount] = useState(0);

  const startingBalance = Math.round((startingLiquidCashCents / 100) * 100) / 100;
  const safetyBufferUnits = Math.max(0, Math.round(startingBalance * safetyBufferRatio));

  const forecast = useMemo(
    () =>
      build12MonthCashflowForecast({
        monthlySeries,
        startingBalance,
        scenario,
        safetyThreshold: safetyBufferUnits,
        whatIf: {
          ...DEFAULT_WHAT_IF,
          revenueDeltaPct,
          opexDeltaPct,
          newHiresCount,
          avgMonthlySalaryPerHire: Math.max(2500, Math.round((startingBalance * 0.015) / 100) * 100),
        },
      }),
    [monthlySeries, startingBalance, scenario, safetyBufferUnits, revenueDeltaPct, opexDeltaPct, newHiresCount]
  );

  const quarterlyData = useMemo(() => rollupForecastByQuarter(forecast), [forecast]);
  const formatUnits = (val: number, compact = false) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 0,
    }).format(val);

  const hasCustomAssumptions = revenueDeltaPct !== 0 || opexDeltaPct !== 0 || newHiresCount > 0;
  const accentGold = isDark ? '#B69B70' : '#8E744B';
  const lineColor = isDark
    ? scenario === 'growth'
      ? '#54C99A'
      : scenario === 'stress'
        ? '#F07878'
        : scenario === 'conservative'
          ? '#B69B70'
          : '#F5F5F5'
    : scenario === 'conservative'
      ? '#8E744B'
      : FORECAST_SCENARIOS[scenario].stroke;
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const dipCount = forecast.activeDipMonths.length;

  return (
    <section
      data-testid="treasury-runway-panel"
      className="h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-5"
    >
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
            Cash Runway Forecast
          </h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            {FORECAST_SCENARIOS[scenario].description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Monthly / Quarterly Rollup Toggle */}
          <div
            role="group"
            aria-label="Forecast interval"
            className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            {(['monthly', 'quarterly'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`runway-cadence-${mode}`}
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

          <button
            type="button"
            aria-expanded={showSliders}
            onClick={() => setShowSliders((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              showSliders || hasCustomAssumptions
                ? 'border-[#A58A60] bg-[#A58A60]/12 text-[#7A623C] dark:border-[#B69B70] dark:bg-[#B69B70]/14 dark:text-[#D5BE97]'
                : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Stress Test</span>
          </button>
        </div>
      </div>

      {/* Scenario Selector + Runway Status Line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Forecast scenario"
          className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
        >
          {SCENARIOS.map((id) => {
            const active = scenario === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`runway-scenario-${id}`}
                aria-pressed={active}
                onClick={() => setScenario(id)}
                className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] shadow-xs border border-[#E6E6E3] dark:border-[#303030]'
                    : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                {FORECAST_SCENARIOS[id].label}
              </button>
            );
          })}
        </div>

        {/* Explicit Text Runway Status (no hue-only signaling) */}
        <div className="inline-flex items-center gap-2 text-xs font-medium">
          {!forecast.hasHistoricalActivity ? (
            <span className="text-[#636363] dark:text-[#A3A3A3]">Add ledger entries to model runway</span>
          ) : forecast.runwayMonths !== null ? (
            <span className="inline-flex items-center gap-1.5 text-[#B83232] dark:text-[#F07878]">
              <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="font-mono-num tabular-nums">
                Cash depletes in {forecast.runwayMonths} mo
              </span>
            </span>
          ) : dipCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-[#8F610C] dark:text-[#E6BD72]">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="font-mono-num tabular-nums">
                Below reserve target in {dipCount} {dipCount === 1 ? 'month' : 'months'}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#186F50] dark:text-[#54C99A]">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Runway exceeds 12 months</span>
            </span>
          )}
        </div>
      </div>

      {/* Collapsible Stress Test Controls */}
      {showSliders && (
        <div
          data-testid="treasury-stress-controls"
          className="grid grid-cols-1 sm:grid-cols-4 gap-4 py-4 border-y border-[#E6E6E3] dark:border-[#303030]"
        >
          <label className="space-y-1.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <span className="flex items-center justify-between gap-2">
              <span>Revenue Shift</span>
              <span className="font-mono-num tabular-nums font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {revenueDeltaPct > 0 ? `+${revenueDeltaPct}%` : `${revenueDeltaPct}%`}
              </span>
            </span>
            <input
              type="range"
              min={-40}
              max={40}
              step={5}
              value={revenueDeltaPct}
              onChange={(e) => setRevenueDeltaPct(Number(e.target.value))}
              aria-label="Revenue shift percentage"
              className="w-full accent-[#171717] dark:accent-[#B69B70]"
            />
          </label>

          <label className="space-y-1.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <span className="flex items-center justify-between gap-2">
              <span>Expense Shift</span>
              <span className="font-mono-num tabular-nums font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {opexDeltaPct > 0 ? `+${opexDeltaPct}%` : `${opexDeltaPct}%`}
              </span>
            </span>
            <input
              type="range"
              min={-30}
              max={50}
              step={5}
              value={opexDeltaPct}
              onChange={(e) => setOpexDeltaPct(Number(e.target.value))}
              aria-label="Expense shift percentage"
              className="w-full accent-[#171717] dark:accent-[#B69B70]"
            />
          </label>

          <label className="space-y-1.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <span className="flex items-center justify-between gap-2">
              <span>Planned Hires</span>
              <span className="font-mono-num tabular-nums font-semibold text-[#171717] dark:text-[#F5F5F5]">
                +{newHiresCount}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={10}
              step={1}
              value={newHiresCount}
              onChange={(e) => setNewHiresCount(Number(e.target.value))}
              aria-label="Planned new hires"
              className="w-full accent-[#171717] dark:accent-[#B69B70]"
            />
          </label>

          <div className="flex flex-col justify-between gap-1.5">
            <label className="text-xs text-[#636363] dark:text-[#A3A3A3] flex flex-col gap-1">
              <span>Reserve Target ({currency})</span>
              <input
                type="number"
                min={0}
                step={currency === 'JPY' ? 100000 : 1000}
                value={safetyBufferUnits}
                onChange={(e) => {
                  const next = Math.max(0, Number(e.target.value) || 0);
                  setSafetyBufferRatio(startingBalance > 0 ? next / startingBalance : 0);
                }}
                className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]"
              />
            </label>
            {hasCustomAssumptions && (
              <button
                type="button"
                onClick={() => {
                  setRevenueDeltaPct(0);
                  setOpexDeltaPct(0);
                  setNewHiresCount(0);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8E744B] dark:text-[#B69B70] hover:underline self-start"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset levers</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Key Forecast Strip — aligned typography proportions with Treasury Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Starting Liquidity</p>
          <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]">
            {formatCentsExact(startingLiquidCashCents, currency)}
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">12M Projected End</p>
          <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]">
            {formatUnits(forecast.endingBalance)}
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Lowest Point</p>
          <p
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight ${
              forecast.minProjectedBalance < safetyBufferUnits
                ? 'text-[#B83232] dark:text-[#F07878]'
                : 'text-[#171717] dark:text-[#F5F5F5]'
            }`}
          >
            {formatUnits(forecast.minProjectedBalance)}
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Projected 12M Net</p>
          <p
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight ${
              forecast.totalProjectedNet >= 0
                ? 'text-[#186F50] dark:text-[#54C99A]'
                : 'text-[#B83232] dark:text-[#F07878]'
            }`}
          >
            {forecast.totalProjectedNet >= 0 ? '+' : ''}
            {formatUnits(forecast.totalProjectedNet)}
          </p>
        </div>
      </div>

      {/* Main Recharts Runway Visualization */}
      <div className="h-[270px] w-full min-w-0" data-testid="treasury-runway-chart">
        {!forecast.hasHistoricalActivity ? (
          <div className="h-full rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
            <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Insufficient treasury history for forecasting
            </p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-sm">
              Add an account balance or record operating transactions to unlock 12-month cash runway projections.
            </p>
          </div>
        ) : cadence === 'monthly' ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={forecast.points} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="treasuryBalFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={lineColor} stopOpacity={0.18} />
                  <stop offset="95%" stopColor={lineColor} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: axisTickColor }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatUnits(Number(v), true)}
                tick={{ fontSize: 11, fill: axisTickColor }}
                axisLine={false}
                tickLine={false}
                width={66}
              />
              <Tooltip
                content={({ active, label, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload;
                  if (!row) return null;
                  return (
                    <div className="min-w-[205px] rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)] space-y-1.5">
                      <p className="font-semibold border-b border-white/10 pb-1.5">{label}</p>
                      <div className="flex justify-between gap-4 font-mono-num tabular-nums">
                        <span className="text-[#A3A3A3] font-sans">Projected Balance</span>
                        <span className="font-semibold">{formatUnits(row.projectedBalance)}</span>
                      </div>
                      <div className="flex justify-between gap-4 font-mono-num tabular-nums">
                        <span className="text-[#A3A3A3] font-sans">Inflow</span>
                        <span className="text-[#54C99A]">+{formatUnits(row.projectedInflow)}</span>
                      </div>
                      <div className="flex justify-between gap-4 font-mono-num tabular-nums">
                        <span className="text-[#A3A3A3] font-sans">Outflow</span>
                        <span className="text-[#F07878]">-{formatUnits(row.projectedOutflow)}</span>
                      </div>
                      <div className="flex justify-between gap-4 pt-1 border-t border-white/10 font-mono-num tabular-nums">
                        <span className="text-[#A3A3A3] font-sans">Net Change</span>
                        <span>
                          {row.projectedNet >= 0 ? '+' : ''}
                          {formatUnits(row.projectedNet)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              {safetyBufferUnits > 0 && (
                <ReferenceLine
                  y={safetyBufferUnits}
                  stroke={accentGold}
                  strokeDasharray="5 5"
                  label={{
                    value: 'Reserve Target',
                    position: 'insideTopRight',
                    fill: accentGold,
                    fontSize: 10,
                  }}
                />
              )}
              <Area
                type="monotone"
                dataKey="projectedBalance"
                name="Projected Balance"
                stroke={lineColor}
                strokeWidth={2.4}
                fill="url(#treasuryBalFill)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="stressBalance"
                name="Stress Floor"
                stroke={isDark ? '#F07878' : '#B83232'}
                strokeWidth={1.3}
                strokeDasharray="4 4"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={quarterlyData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: axisTickColor }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                yAxisId="flow"
                tickFormatter={(v) => formatUnits(Number(v), true)}
                tick={{ fontSize: 11, fill: axisTickColor }}
                axisLine={false}
                tickLine={false}
                width={62}
              />
              <YAxis
                yAxisId="balance"
                orientation="right"
                domain={['auto', 'auto']}
                tickFormatter={(v) => formatUnits(Number(v), true)}
                tick={{ fontSize: 11, fill: accentGold }}
                axisLine={false}
                tickLine={false}
                width={62}
              />
              <Tooltip
                content={({ active, label, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload;
                  if (!row) return null;
                  return (
                    <div className="min-w-[205px] rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)] space-y-1.5">
                      <p className="font-semibold border-b border-white/10 pb-1.5">{label}</p>
                      <div className="flex justify-between gap-4 font-mono-num tabular-nums">
                        <span className="text-[#A3A3A3] font-sans">Quarter Inflow</span>
                        <span className="text-[#54C99A]">+{formatUnits(row.totalInflow)}</span>
                      </div>
                      <div className="flex justify-between gap-4 font-mono-num tabular-nums">
                        <span className="text-[#A3A3A3] font-sans">Quarter Outflow</span>
                        <span className="text-[#F07878]">-{formatUnits(row.totalOutflow)}</span>
                      </div>
                      <div className="flex justify-between gap-4 pt-1 border-t border-white/10 font-mono-num tabular-nums">
                        <span className="text-[#A3A3A3] font-sans">Ending Balance</span>
                        <span className="font-semibold">{formatUnits(row.endingBalance)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar yAxisId="flow" dataKey="totalInflow" name="Quarterly Inflow" fill={isDark ? '#54C99A' : '#186F50'} radius={[5, 5, 0, 0]} maxBarSize={36} isAnimationActive={false} />
              <Bar yAxisId="flow" dataKey="totalOutflow" name="Quarterly Outflow" fill={isDark ? '#F07878' : '#B83232'} radius={[5, 5, 0, 0]} maxBarSize={36} isAnimationActive={false} />
              <Line
                yAxisId="balance"
                type="monotone"
                dataKey="endingBalance"
                name="Ending Balance"
                stroke={accentGold}
                strokeWidth={2.5}
                dot={{ r: 4, fill: accentGold }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Quarterly Outlook Summary Row */}
      {forecast.hasHistoricalActivity && quarterlyData.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 mt-auto border-t border-[#E6E6E3] dark:border-[#303030]">
          {quarterlyData.map((q) => (
            <div key={q.key} className="space-y-1">
              <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                {q.label} · {q.monthsCount}m
              </p>
              <p className="text-base font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                {formatUnits(q.endingBalance, true)}
              </p>
              <p
                className={`text-[11px] font-mono-num tabular-nums ${
                  q.totalNet >= 0
                    ? 'text-[#186F50] dark:text-[#54C99A]'
                    : 'text-[#B83232] dark:text-[#F07878]'
                }`}
              >
                {q.totalNet >= 0 ? '+' : ''}
                {formatUnits(q.totalNet, true)} net
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

