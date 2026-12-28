import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, RotateCcw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { CashflowForecastResult } from '../utils/cashflowForecast';
import {
  BUDGET_PRESET_ORDER,
  BUDGET_PRESETS,
  build12MonthBudgetForecast,
  deriveDefaultBudgetConfig,
  type BudgetForecastMonth,
  type BudgetPlanConfig,
  type BudgetPresetId,
} from '../utils/budgetForecast';
import { getMarkersForMonth, type AiChartMarker } from '../utils/aiChartMarkers';
import { MotionCard } from './MotionPrimitives';

interface BudgetForecastPanelProps {
  forecast: CashflowForecastResult;
  currency: string;
  safetyThreshold: number;
  isDark: boolean;
  formatMoney: (value: number, compact?: boolean) => string;
  aiMarkers?: AiChartMarker[];
  showAiOverlays?: boolean;
  selectedMarkerId?: string | null;
  onSelectMarker?: (id: string | null) => void;
}

const STORAGE_KEY_PREFIX = 'auvrenta.forecast.budget.v1.';

function readStoredConfig(currency: string): BudgetPlanConfig | null {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${currency}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BudgetPlanConfig>;
    if (
      typeof parsed.monthlyRevenueTarget !== 'number' ||
      typeof parsed.monthlyExpenseBudget !== 'number'
    ) {
      return null;
    }
    return {
      presetId:
        parsed.presetId === 'strict' ||
        parsed.presetId === 'balanced' ||
        parsed.presetId === 'expansion'
          ? parsed.presetId
          : 'custom',
      monthlyRevenueTarget: Math.max(0, parsed.monthlyRevenueTarget),
      monthlyExpenseBudget: Math.max(0, parsed.monthlyExpenseBudget),
      revenueGrowthPct: Number.isFinite(parsed.revenueGrowthPct) ? Number(parsed.revenueGrowthPct) : 1.2,
      expenseGrowthPct: Number.isFinite(parsed.expenseGrowthPct) ? Number(parsed.expenseGrowthPct) : 0.5,
      volatilitySpreadPct: Number.isFinite(parsed.volatilitySpreadPct)
        ? Number(parsed.volatilitySpreadPct)
        : 12,
    };
  } catch {
    return null;
  }
}

function writeStoredConfig(currency: string, config: BudgetPlanConfig): void {
  try {
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${currency}`, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

interface BudgetTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: BudgetForecastMonth }>;
  chartMode: 'flows' | 'balance';
  formatMoney: (val: number, compact?: boolean) => string;
  aiMarkers?: AiChartMarker[];
  showAiOverlays?: boolean;
}

function BudgetTooltip({
  active,
  payload,
  chartMode,
  formatMoney,
  aiMarkers = [],
  showAiOverlays = true,
}: BudgetTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;
  const isFavorableExpense = row.expenseVariance >= 0;
  const isFavorableRevenue = row.revenueVariance >= 0;
  const monthInsights = showAiOverlays
    ? getMarkersForMonth(aiMarkers, row.label, row.monthIndex - 1)
    : [];

  return (
    <div className="rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] min-w-[248px] max-w-[320px] whitespace-normal break-words space-y-2">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-1.5">
        <span className="font-semibold text-white">{row.label}</span>
        <span
          className={`text-[10px] font-semibold uppercase tracking-wide ${
            row.isOverBudget ? 'text-[#F07878]' : 'text-[#54C99A]'
          }`}
        >
          {row.isOverBudget ? 'Over Cap' : 'Within Cap'}
        </span>
      </div>

      {chartMode === 'flows' ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#A3A3A3]">Predicted Inflow</span>
            <span className="font-mono-num tabular-nums font-semibold text-[#54C99A]">
              {formatMoney(row.predictedInflow)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#A3A3A3]">Revenue Target</span>
            <span className="font-mono-num tabular-nums text-[#D4D4D4]">
              {formatMoney(row.budgetRevenueTarget)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 text-[11px] pb-1 border-b border-white/8">
            <span className="text-[#8A8A8A]">Rev Variance</span>
            <span
              className={`font-mono-num tabular-nums font-medium ${
                isFavorableRevenue ? 'text-[#54C99A]' : 'text-[#F07878]'
              }`}
            >
              {row.revenueVariance >= 0 ? '+' : ''}
              {formatMoney(row.revenueVariance)} ({row.revenueVariancePct >= 0 ? '+' : ''}
              {row.revenueVariancePct}%)
            </span>
          </div>

          <div className="flex items-center justify-between gap-4 pt-0.5">
            <span className="text-[#A3A3A3]">Predicted Outflow</span>
            <span
              className={`font-mono-num tabular-nums font-semibold ${
                row.isOverBudget ? 'text-[#F07878]' : 'text-[#F5F5F5]'
              }`}
            >
              {formatMoney(row.predictedOutflow)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#A3A3A3]">Expense Budget Cap</span>
            <span className="font-mono-num tabular-nums text-[#D5BE97]">
              {formatMoney(row.budgetExpenseCap)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 text-[11px] pb-1 border-b border-white/8">
            <span className="text-[#8A8A8A]">Budget Headroom</span>
            <span
              className={`font-mono-num tabular-nums font-medium ${
                isFavorableExpense ? 'text-[#54C99A]' : 'text-[#F07878]'
              }`}
            >
              {row.expenseVariance >= 0 ? '+' : ''}
              {formatMoney(row.expenseVariance)} ({row.expenseVariancePct >= 0 ? '+' : ''}
              {row.expenseVariancePct}%)
            </span>
          </div>

          <div className="flex items-center justify-between gap-4 pt-0.5">
            <span className="text-[#A3A3A3]">Predicted Net Cash</span>
            <span
              className={`font-mono-num tabular-nums font-semibold ${
                row.predictedNet >= 0 ? 'text-[#54C99A]' : 'text-[#F07878]'
              }`}
            >
              {row.predictedNet >= 0 ? '+' : ''}
              {formatMoney(row.predictedNet)}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#A3A3A3]">Predicted Ending Cash</span>
            <span className="font-mono-num tabular-nums font-semibold text-white">
              {formatMoney(row.predictedEndingCash)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#A3A3A3]">Forecast Upper Band</span>
            <span className="font-mono-num tabular-nums text-[#54C99A]">
              {formatMoney(row.confidenceHighCash)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#A3A3A3]">Forecast Lower Band</span>
            <span className="font-mono-num tabular-nums text-[#D5BE97]">
              {formatMoney(row.confidenceLowCash)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-white/10">
            <span className="text-[#A3A3A3]">Monthly Net Cash</span>
            <span
              className={`font-mono-num tabular-nums font-medium ${
                row.predictedNet >= 0 ? 'text-[#54C99A]' : 'text-[#F07878]'
              }`}
            >
              {row.predictedNet >= 0 ? '+' : ''}
              {formatMoney(row.predictedNet)}
            </span>
          </div>
        </div>
      )}

      {monthInsights.length > 0 && (
        <div className="pt-2 border-t border-white/10 space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#54C99A]">
            AI Graph Insights
          </p>
          {monthInsights.slice(0, 3).map((m) => (
            <div key={m.id} className="space-y-0.5 text-[11px] leading-snug">
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`font-mono-num font-bold shrink-0 ${
                    m.kind === 'risk'
                      ? m.severity === 'high'
                        ? 'text-[#F07878]'
                        : 'text-[#E6BD72]'
                      : 'text-[#54C99A]'
                  }`}
                >
                  {m.code}
                </span>
                <span className="font-medium text-white">{m.title}</span>
              </div>
              <p className="text-[#A3A3A3] line-clamp-2">{m.detail}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function BudgetForecastPanel({
  forecast,
  currency,
  safetyThreshold,
  isDark,
  formatMoney,
  aiMarkers = [],
  showAiOverlays = true,
  selectedMarkerId = null,
  onSelectMarker,
}: BudgetForecastPanelProps) {
  const [chartMode, setChartMode] = useState<'flows' | 'balance'>('flows');
  const [showControls, setShowControls] = useState(false);
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [userConfig, setUserConfig] = useState<BudgetPlanConfig | null>(() => readStoredConfig(currency));

  useEffect(() => {
    setUserConfig(readStoredConfig(currency));
  }, [currency]);

  const effectiveConfig = useMemo<BudgetPlanConfig>(() => {
    if (userConfig) return userConfig;
    return deriveDefaultBudgetConfig(forecast, 'balanced');
  }, [userConfig, forecast]);

  const result = useMemo(
    () => build12MonthBudgetForecast(forecast, effectiveConfig),
    [forecast, effectiveConfig]
  );

  const applyPreset = (presetId: Exclude<BudgetPresetId, 'custom'>) => {
    const next = deriveDefaultBudgetConfig(forecast, presetId);
    setUserConfig(next);
    writeStoredConfig(currency, next);
  };

  const updateField = (patch: Partial<BudgetPlanConfig>) => {
    const next: BudgetPlanConfig = {
      ...effectiveConfig,
      ...patch,
      presetId: 'custom',
    };
    setUserConfig(next);
    writeStoredConfig(currency, next);
  };

  const resetToBaseline = () => {
    try {
      window.localStorage.removeItem(`${STORAGE_KEY_PREFIX}${currency}`);
    } catch {
      // ignore
    }
    setUserConfig(null);
  };

  const balanceDomain = useMemo<[number, number]>(() => {
    const vals: number[] = [];
    if (safetyThreshold > 0) vals.push(safetyThreshold);
    for (const p of result.points) {
      vals.push(p.confidenceLowCash, p.confidenceHighCash);
    }
    if (vals.length === 0) return [0, 100];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = Math.max(100, (max - min) * 0.12);
    return [min >= 0 ? Math.max(0, Math.floor(min - pad)) : Math.floor(min - pad), Math.ceil(max + pad)];
  }, [result.points, safetyThreshold]);

  const formatBalanceTick = (value: number) => {
    const spread = Math.abs(balanceDomain[1] - balanceDomain[0]);
    const ref = Math.max(Math.abs(balanceDomain[1]), Math.abs(balanceDomain[0]), 1);
    if (spread / ref < 0.35 && Math.abs(value) >= 1_000_000) {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        notation: 'compact',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
    }
    return formatMoney(value, true);
  };

  const inflowColor = isDark ? '#54C99A' : '#186F50';
  const inflowFill = isDark ? 'rgba(84,201,154,0.82)' : 'rgba(24,111,80,0.82)';
  const outflowFill = isDark ? 'rgba(229,229,229,0.58)' : 'rgba(23,23,23,0.55)';
  const overBudgetFill = isDark ? 'rgba(240,120,120,0.82)' : 'rgba(184,50,50,0.8)';
  const budgetCapColor = isDark ? '#E6BD72' : '#8E744B';
  const revTargetColor = isDark ? '#54C99A' : '#186F50';
  const balanceStroke = isDark ? '#F5F5F5' : '#171717';
  const bandFill = isDark ? 'rgba(84,201,154,0.16)' : 'rgba(24,111,80,0.13)';
  const axisTickFill = isDark ? '#A3A3A3' : '#636363';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const warningStroke = isDark ? '#E6BD72' : '#8F610C';

  const { summary } = result;
  const endPoint = result.points[result.points.length - 1];

  return (
    <div data-testid="budget-forecast-panel" className="space-y-5">
      {/* Preset & Layer Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Budget plan presets"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            {BUDGET_PRESET_ORDER.map((id) => {
              const preset = BUDGET_PRESETS[id];
              const active = effectiveConfig.presetId === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`budget-preset-${id}`}
                  aria-pressed={active}
                  onClick={() => applyPreset(id)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {preset.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="budget-customize-toggle"
            aria-expanded={showControls}
            onClick={() => setShowControls((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              showControls || effectiveConfig.presetId === 'custom'
                ? 'border-[#8E744B] text-[#8E744B] dark:border-[#D5BE97] dark:text-[#D5BE97] bg-[#8E744B]/8 dark:bg-[#D5BE97]/10'
                : 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{effectiveConfig.presetId === 'custom' ? 'Custom Budget' : 'Edit Targets'}</span>
          </button>

          {userConfig && (
            <button
              type="button"
              data-testid="budget-reset-btn"
              onClick={resetToBaseline}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Chart Series Mode */}
        <div
          role="group"
          aria-label="Budget forecast chart mode"
          className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
        >
          <button
            type="button"
            data-testid="budget-chart-mode-flows"
            aria-pressed={chartMode === 'flows'}
            onClick={() => setChartMode('flows')}
            className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
              chartMode === 'flows'
                ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
            }`}
          >
            Cash &amp; Budget Flow
          </button>
          <button
            type="button"
            data-testid="budget-chart-mode-balance"
            aria-pressed={chartMode === 'balance'}
            onClick={() => setChartMode('balance')}
            className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
              chartMode === 'balance'
                ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
            }`}
          >
            Confidence Band
          </button>
        </div>
      </div>

      {/* Editable Budget Target Controls */}
      {showControls && (
        <div
          data-testid="budget-targets-editor"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 rounded-xl bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4"
        >
          <label className="space-y-1 text-xs">
            <span className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
              Monthly Revenue Target ({currency})
            </span>
            <input
              type="number"
              min={0}
              step={500}
              data-testid="budget-revenue-target-input"
              value={Math.round(effectiveConfig.monthlyRevenueTarget)}
              onChange={(e) =>
                updateField({ monthlyRevenueTarget: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
              Monthly Expense Cap ({currency})
            </span>
            <input
              type="number"
              min={0}
              step={500}
              data-testid="budget-expense-cap-input"
              value={Math.round(effectiveConfig.monthlyExpenseBudget)}
              onChange={(e) =>
                updateField({ monthlyExpenseBudget: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#636363] dark:text-[#A3A3A3]">Rev Plan Growth</span>
              <span className="font-mono-num font-semibold text-[#186F50] dark:text-[#54C99A]">
                {effectiveConfig.revenueGrowthPct >= 0 ? '+' : ''}
                {effectiveConfig.revenueGrowthPct.toFixed(1)}%/mo
              </span>
            </div>
            <input
              type="range"
              min={-5}
              max={10}
              step={0.1}
              data-testid="budget-rev-growth-slider"
              value={effectiveConfig.revenueGrowthPct}
              onChange={(e) => updateField({ revenueGrowthPct: Number(e.target.value) })}
              className="w-full accent-[#186F50] dark:accent-[#54C99A]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#636363] dark:text-[#A3A3A3]">OpEx Cap Creep</span>
              <span className="font-mono-num font-semibold text-[#8E744B] dark:text-[#D5BE97]">
                {effectiveConfig.expenseGrowthPct >= 0 ? '+' : ''}
                {effectiveConfig.expenseGrowthPct.toFixed(1)}%/mo
              </span>
            </div>
            <input
              type="range"
              min={-5}
              max={10}
              step={0.1}
              data-testid="budget-exp-growth-slider"
              value={effectiveConfig.expenseGrowthPct}
              onChange={(e) => updateField({ expenseGrowthPct: Number(e.target.value) })}
              className="w-full accent-[#8E744B] dark:accent-[#D5BE97]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#636363] dark:text-[#A3A3A3]">Uncertainty Band</span>
              <span className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]">
                ±{effectiveConfig.volatilitySpreadPct.toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              min={4}
              max={30}
              step={1}
              data-testid="budget-volatility-slider"
              value={effectiveConfig.volatilitySpreadPct}
              onChange={(e) => updateField({ volatilitySpreadPct: Number(e.target.value) })}
              className="w-full accent-[#171717] dark:accent-[#F5F5F5]"
            />
          </label>
        </div>
      )}

      {/* 4 Summary Metric Cards with Stagger & Hover Elevation */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <MotionCard
          index={0}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">12M Predicted Net Cash</p>
          <p
            data-testid="budget-kpi-net-cash"
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight ${
              summary.totalPredictedNet >= 0
                ? 'text-[#186F50] dark:text-[#54C99A]'
                : 'text-[#B83232] dark:text-[#F07878]'
            }`}
          >
            {summary.totalPredictedNet >= 0 ? '+' : ''}
            {formatMoney(summary.totalPredictedNet)}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
            Target {summary.totalBudgetNet >= 0 ? '+' : ''}
            {formatMoney(summary.totalBudgetNet, true)}
          </p>
        </MotionCard>

        <MotionCard
          index={1}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">12M Budget Variance</p>
          <p
            data-testid="budget-kpi-variance"
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight ${
              summary.totalExpenseVariance >= 0
                ? 'text-[#186F50] dark:text-[#54C99A]'
                : 'text-[#B83232] dark:text-[#F07878]'
            }`}
          >
            {summary.totalExpenseVariance >= 0 ? '+' : ''}
            {formatMoney(summary.totalExpenseVariance)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            {summary.totalExpenseVariance >= 0 ? 'Under operating cap' : 'Above operating cap'}
          </p>
        </MotionCard>

        <MotionCard
          index={2}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Budget Adherence</p>
          <p
            data-testid="budget-kpi-adherence"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {summary.monthsWithinBudget} / 12 mo
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
            {summary.burnUtilizationPct.toFixed(1)}% cap utilization
            {summary.overBudgetMonths > 0 ? ` · ${summary.overBudgetMonths} over` : ''}
          </p>
        </MotionCard>

        <MotionCard
          index={3}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Year-End Cash Projection</p>
          <p
            data-testid="budget-kpi-ending-cash"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {formatMoney(summary.endingCash)}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] truncate">
            {endPoint
              ? (() => {
                  const lowCompact = formatMoney(endPoint.confidenceLowCash, true);
                  const highCompact = formatMoney(endPoint.confidenceHighCash, true);
                  if (lowCompact !== highCompact) {
                    return `Range ${lowCompact} – ${highCompact}`;
                  }
                  return `Range ${formatMoney(endPoint.confidenceLowCash)} – ${formatMoney(endPoint.confidenceHighCash)}`;
                })()
              : '—'}
          </p>
        </MotionCard>
      </div>

      {/* First Over-Budget Alert */}
      {summary.firstOverBudgetMonth && (
        <div
          data-testid="budget-overrun-banner"
          className="rounded-xl border border-[#8F610C]/30 dark:border-[#E6BD72]/30 bg-[#8F610C]/8 dark:bg-[#E6BD72]/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="inline-flex items-center gap-2 text-[#8F610C] dark:text-[#E6BD72] font-medium">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              Projected spend exceeds monthly budget cap starting{' '}
              <strong className="font-mono-num">{summary.firstOverBudgetMonth.label}</strong> (
              <span className="font-mono-num">
                +{formatMoney(Math.abs(summary.firstOverBudgetMonth.expenseVariance))}
              </span>{' '}
              over cap across {summary.overBudgetMonths}{' '}
              {summary.overBudgetMonths === 1 ? 'month' : 'months'}).
            </span>
          </span>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#636363] dark:text-[#A3A3A3]">
        <div className="flex flex-wrap items-center gap-4">
          {chartMode === 'flows' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#186F50] dark:bg-[#54C99A] inline-block" />
                Predicted Inflow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#171717]/60 dark:bg-[#E5E5E5]/60 inline-block" />
                Outflow (Within Cap)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#B83232] dark:bg-[#F07878] inline-block" />
                Outflow (Over Cap)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 border-t-2 border-dashed border-[#186F50] dark:border-[#54C99A] inline-block" />
                Revenue Target
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 border-t-2 border-dashed border-[#8E744B] dark:border-[#E6BD72] inline-block" />
                Expense Cap
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 bg-[#171717] dark:bg-[#F5F5F5] inline-block" />
                Predicted Ending Cash
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2.5 rounded-sm bg-[#186F50]/20 dark:bg-[#54C99A]/25 inline-block" />
                ±{effectiveConfig.volatilitySpreadPct}% Uncertainty Envelope
              </span>
              {safetyThreshold > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 border-t-2 border-dashed border-[#8F610C] dark:border-[#E6BD72] inline-block" />
                  Safety Floor ({formatMoney(safetyThreshold, true)})
                </span>
              )}
            </>
          )}
        </div>
        <span className="font-mono-num tabular-nums">
          Preset: {effectiveConfig.presetId === 'custom' ? 'Custom' : BUDGET_PRESETS[effectiveConfig.presetId].label}
        </span>
      </div>

      {/* Main Recharts Forecast Visualization */}
      <div className="relative h-[320px] w-full" data-testid="budget-forecast-recharts-container">
        {showAiOverlays && selectedMarkerId && (() => {
          const activeMarker = aiMarkers.find((m) => m.id === selectedMarkerId);
          if (!activeMarker) return null;
          return (
            <div
              data-testid="chart-ai-callout"
              className="hidden sm:block absolute top-2 right-3 z-10 w-[290px] max-w-[90%] rounded-xl border border-[#303030] bg-[#171717]/95 backdrop-blur-sm text-[#F5F5F5] p-3 shadow-xl text-xs space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3 text-[#54C99A] shrink-0" aria-hidden="true" />
                    <span
                      className={`font-mono-num font-bold ${
                        activeMarker.kind === 'risk'
                          ? activeMarker.severity === 'high'
                            ? 'text-[#F07878]'
                            : 'text-[#E6BD72]'
                          : 'text-[#54C99A]'
                      }`}
                    >
                      {activeMarker.code}
                    </span>
                    <span className="text-[10px] text-[#A3A3A3] truncate">{activeMarker.timeTag}</span>
                  </div>
                  <p className="font-semibold text-white leading-snug mt-0.5 break-words">
                    {activeMarker.title}
                  </p>
                </div>
                {onSelectMarker && (
                  <button
                    type="button"
                    aria-label="Dismiss AI marker callout"
                    onClick={() => onSelectMarker(null)}
                    className="p-0.5 rounded hover:bg-white/10 text-[#A3A3A3] hover:text-white shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#D4D4D4] leading-snug break-words">{activeMarker.detail}</p>
              <p className="text-[11px] text-[#54C99A] leading-snug break-words">
                Action: {activeMarker.action}
              </p>
            </div>
          );
        })()}
        <ResponsiveContainer width="100%" height="100%">
          {chartMode === 'flows' ? (
            <ComposedChart data={result.points} margin={{ top: 20, right: 14, left: -4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: axisTickFill }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: axisTickFill }}
                tickFormatter={(v) => formatMoney(Number(v || 0), true)}
              />
              <Tooltip
                content={
                  <BudgetTooltip
                    chartMode="flows"
                    formatMoney={formatMoney}
                    aiMarkers={aiMarkers}
                    showAiOverlays={showAiOverlays}
                  />
                }
              />
              {showAiOverlays &&
                aiMarkers.map((m) =>
                  m.startLabel !== m.endLabel ? (
                    <ReferenceArea
                      key={`area-${m.id}`}
                      x1={m.startLabel}
                      x2={m.endLabel}
                      fill={
                        m.kind === 'risk'
                          ? isDark
                            ? 'rgba(240,120,120,0.08)'
                            : 'rgba(184,50,50,0.06)'
                          : isDark
                            ? 'rgba(84,201,154,0.06)'
                            : 'rgba(24,111,80,0.04)'
                      }
                      stroke={
                        selectedMarkerId === m.id
                          ? m.kind === 'risk'
                            ? '#F07878'
                            : '#54C99A'
                          : 'transparent'
                      }
                      strokeDasharray="3 3"
                    />
                  ) : null
                )}
              <Bar
                dataKey="predictedInflow"
                name="Predicted Inflow"
                fill={inflowFill}
                radius={[4, 4, 0, 0]}
                barSize={14}
                isAnimationActive={false}
              />
              <Bar
                dataKey="predictedOutflow"
                name="Predicted Outflow"
                radius={[4, 4, 0, 0]}
                barSize={14}
                isAnimationActive={false}
              >
                {result.points.map((pt) => (
                  <Cell
                    key={pt.monthKey}
                    fill={pt.isOverBudget ? overBudgetFill : outflowFill}
                  />
                ))}
              </Bar>
              <Line
                type="monotone"
                dataKey="budgetRevenueTarget"
                name="Revenue Target"
                stroke={revTargetColor}
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="budgetExpenseCap"
                name="Expense Budget Cap"
                stroke={budgetCapColor}
                strokeWidth={2.25}
                strokeDasharray="5 4"
                dot={{ r: 2.5, fill: budgetCapColor, strokeWidth: 0 }}
                isAnimationActive={false}
              />
              {showAiOverlays &&
                aiMarkers.map((m) => {
                  const pt = result.points[m.anchorIndex];
                  if (!pt) return null;
                  const yVal = Math.max(pt.predictedInflow, pt.budgetRevenueTarget);
                  const dotColor =
                    m.kind === 'risk'
                      ? m.severity === 'high'
                        ? isDark ? '#F07878' : '#B83232'
                        : isDark ? '#E6BD72' : '#8F610C'
                      : isDark ? '#54C99A' : '#186F50';
                  return (
                    <ReferenceDot
                      key={`dot-${m.id}`}
                      x={m.anchorLabel}
                      y={yVal}
                      r={selectedMarkerId === m.id ? 7 : 5}
                      fill={dotColor}
                      stroke={isDark ? '#191919' : '#FFFFFF'}
                      strokeWidth={2}
                      ifOverflow="extendDomain"
                      onClick={() => onSelectMarker?.(selectedMarkerId === m.id ? null : m.id)}
                      label={{
                        value: m.code,
                        position: 'top',
                        fill: dotColor,
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                  );
                })}
            </ComposedChart>
          ) : (
            <ComposedChart data={result.points} margin={{ top: 20, right: 14, left: -4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: axisTickFill }}
              />
              <YAxis
                domain={balanceDomain}
                width={66}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: axisTickFill }}
                tickFormatter={(v) => formatBalanceTick(Number(v || 0))}
              />
              <ReferenceLine y={0} stroke="rgba(184,50,50,0.45)" strokeDasharray="3 3" />
              {safetyThreshold > 0 && (
                <ReferenceLine
                  y={safetyThreshold}
                  stroke={warningStroke}
                  strokeDasharray="4 4"
                  strokeWidth={1.75}
                />
              )}
              <Tooltip
                content={
                  <BudgetTooltip
                    chartMode="balance"
                    formatMoney={formatMoney}
                    aiMarkers={aiMarkers}
                    showAiOverlays={showAiOverlays}
                  />
                }
              />
              {showAiOverlays &&
                aiMarkers.map((m) =>
                  m.startLabel !== m.endLabel ? (
                    <ReferenceArea
                      key={`b-area-${m.id}`}
                      x1={m.startLabel}
                      x2={m.endLabel}
                      fill={
                        m.kind === 'risk'
                          ? isDark
                            ? 'rgba(240,120,120,0.08)'
                            : 'rgba(184,50,50,0.06)'
                          : isDark
                            ? 'rgba(84,201,154,0.06)'
                            : 'rgba(24,111,80,0.04)'
                      }
                      stroke={
                        selectedMarkerId === m.id
                          ? m.kind === 'risk'
                            ? '#F07878'
                            : '#54C99A'
                          : 'transparent'
                      }
                      strokeDasharray="3 3"
                    />
                  ) : null
                )}
              <Area
                type="monotone"
                dataKey="confidenceRange"
                name="Uncertainty Range"
                stroke={inflowColor}
                strokeOpacity={0.28}
                strokeWidth={1}
                fill={bandFill}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="predictedEndingCash"
                name="Predicted Ending Cash"
                stroke={balanceStroke}
                strokeWidth={2.5}
                dot={{ r: 3, fill: balanceStroke, strokeWidth: 0 }}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
              {showAiOverlays &&
                aiMarkers.map((m) => {
                  const pt = result.points[m.anchorIndex];
                  if (!pt) return null;
                  const dotColor =
                    m.kind === 'risk'
                      ? m.severity === 'high'
                        ? isDark ? '#F07878' : '#B83232'
                        : isDark ? '#E6BD72' : '#8F610C'
                      : isDark ? '#54C99A' : '#186F50';
                  return (
                    <ReferenceDot
                      key={`b-dot-${m.id}`}
                      x={m.anchorLabel}
                      y={pt.predictedEndingCash}
                      r={selectedMarkerId === m.id ? 7 : 5}
                      fill={dotColor}
                      stroke={isDark ? '#191919' : '#FFFFFF'}
                      strokeWidth={2}
                      ifOverflow="extendDomain"
                      onClick={() => onSelectMarker?.(selectedMarkerId === m.id ? null : m.id)}
                      label={{
                        value: m.code,
                        position: 'top',
                        fill: dotColor,
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                  );
                })}
            </ComposedChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Monthly Cash Flow & Budget Variance Ledger Table */}
      <div className="overflow-x-auto pt-2 border-t border-[#E6E6E3] dark:border-[#303030] space-y-2">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              <th className="py-2 pr-3 font-medium">Month</th>
              <th className="py-2 pr-3 font-medium text-right">Predicted Inflow</th>
              <th className="py-2 pr-3 font-medium text-right">Predicted Outflow</th>
              <th className="py-2 pr-3 font-medium text-right">Expense Cap</th>
              <th className="py-2 pr-3 font-medium text-right">Budget Variance</th>
              <th className="py-2 pr-3 font-medium text-right">Net Cash Flow</th>
              <th className="py-2 font-medium text-right">Ending Cash</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
            {(showAllMonths ? result.points : result.points.slice(0, 6)).map((pt) => (
              <tr
                key={pt.monthKey}
                className="hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/60 transition-colors"
              >
                <td className="py-2 pr-3 font-mono-num whitespace-nowrap">
                  {pt.label}
                  {pt.isOverBudget && (
                    <span className="ml-2 text-[10px] font-sans font-semibold text-[#B83232] dark:text-[#F07878]">
                      Over Cap
                    </span>
                  )}
                </td>
                <td className="py-2 pr-3 text-right font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] whitespace-nowrap">
                  {formatMoney(pt.predictedInflow)}
                </td>
                <td
                  className={`py-2 pr-3 text-right font-mono-num tabular-nums whitespace-nowrap ${
                    pt.isOverBudget ? 'text-[#B83232] dark:text-[#F07878] font-semibold' : ''
                  }`}
                >
                  {formatMoney(pt.predictedOutflow)}
                </td>
                <td className="py-2 pr-3 text-right font-mono-num tabular-nums text-[#8E744B] dark:text-[#D5BE97] whitespace-nowrap">
                  {formatMoney(pt.budgetExpenseCap)}
                </td>
                <td
                  className={`py-2 pr-3 text-right font-mono-num tabular-nums font-medium whitespace-nowrap ${
                    pt.expenseVariance >= 0
                      ? 'text-[#186F50] dark:text-[#54C99A]'
                      : 'text-[#B83232] dark:text-[#F07878]'
                  }`}
                >
                  {pt.expenseVariance >= 0 ? '+' : ''}
                  {formatMoney(pt.expenseVariance)}
                </td>
                <td
                  className={`py-2 pr-3 text-right font-mono-num tabular-nums whitespace-nowrap ${
                    pt.predictedNet >= 0
                      ? 'text-[#186F50] dark:text-[#54C99A]'
                      : 'text-[#B83232] dark:text-[#F07878]'
                  }`}
                >
                  {pt.predictedNet >= 0 ? '+' : ''}
                  {formatMoney(pt.predictedNet)}
                </td>
                <td className="py-2 text-right font-mono-num tabular-nums font-semibold whitespace-nowrap">
                  {formatMoney(pt.predictedEndingCash)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex justify-end">
          <button
            type="button"
            data-testid="budget-toggle-all-months"
            onClick={() => setShowAllMonths((v) => !v)}
            className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
          >
            {showAllMonths ? 'Show first 6 months' : 'Show all 12 months'}
          </button>
        </div>
      </div>
    </div>
  );
}
